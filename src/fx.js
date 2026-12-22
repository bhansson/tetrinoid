// Particles, glass shards and post-processing.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, clamp, cos, cross, dot, exp, float, fract, instanceIndex, length, max, mix, normalLocal,
  normalize, pass, positionGeometry, screenUV, sin, smoothstep, step, transformNormalToView, uniform, uniformArray,
  uv, vec2, vec3, vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

const SPARKS = 24000;
const SHARDS = 4000;
const SHOCKS = 4;
const DEAD = -1e6;

// Motion is a closed formula of spawn data and time, evaluated in the vertex shader. The CPU only writes
// spawn data into a ring buffer, so tens of thousands of particles cost one small upload per frame.
class SpawnBuffer {
  constructor(geometry, capacity, time) {
    this.capacity = capacity;
    this.time = time;
    this.next = 0;
    this.written = 0;
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.index = geometry.index;
    for (const name of ['position', 'normal', 'uv']) this.geometry.setAttribute(name, geometry.getAttribute(name));
    this.geometry.instanceCount = capacity;
    this.attributes = ['aStart', 'aVelocity', 'aLook'].map((name) => {
      const data = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      data.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute(name, data);
      return data;
    });
    for (let i = 0; i < capacity; i++) this.attributes[0].array[i * 4 + 3] = DEAD;
  }

  // Negative size means weightless.
  spawn(x, y, z, vx, vy, vz, life, color, brightness, size) {
    const at = this.next * 4;
    const [start, velocity, look] = this.attributes.map((data) => data.array);
    start[at] = x; start[at + 1] = y; start[at + 2] = z; start[at + 3] = this.time.value;
    velocity[at] = vx; velocity[at + 1] = vy; velocity[at + 2] = vz; velocity[at + 3] = life;
    look[at] = color.r * brightness; look[at + 1] = color.g * brightness; look[at + 2] = color.b * brightness;
    look[at + 3] = size;
    this.next = (this.next + 1) % this.capacity;
    this.written = Math.min(this.written + 1, this.capacity);
  }

  flush() {
    if (!this.written) return;
    const first = (this.next - this.written + this.capacity) % this.capacity;
    const headCount = Math.min(this.written, this.capacity - first);
    for (const data of this.attributes) {
      data.clearUpdateRanges();
      data.addUpdateRange(first * 4, headCount * 4);
      if (headCount < this.written) data.addUpdateRange(0, (this.written - headCount) * 4);
      data.needsUpdate = true;
    }
    this.written = 0;
  }
}

function motion(time, drag, gravity) {
  const start = attribute('aStart', 'vec4');
  const velocity = attribute('aVelocity', 'vec4');
  const look = attribute('aLook', 'vec4');
  const age = time.sub(start.w);
  const progress = clamp(age.div(velocity.w), 0, 1);
  const alive = step(age, velocity.w);
  const pull = step(0, look.w).mul(gravity);
  const decay = exp(age.mul(-drag));
  const position = start.xyz
    .add(velocity.xyz.mul(float(1).sub(decay).div(drag)))
    .sub(vec3(0, pull.mul(age).mul(age).mul(0.5), 0));
  const current = velocity.xyz.mul(decay).sub(vec3(0, pull.mul(age), 0));
  return { age, progress, alive, position, current, look };
}

function createSparks(time) {
  const buffer = new SpawnBuffer(new THREE.PlaneGeometry(1, 1), SPARKS, time);
  const { progress, alive, position, current, look } = motion(time, 2.4, 9);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  material.positionNode = Fn(() => {
    const speed = length(current.xy);
    const along = current.xy.add(vec2(0, 0.0001)).div(speed.add(0.0001));
    const across = vec2(along.y, along.x.negate());
    const size = abs(look.w).mul(float(1).sub(progress)).mul(alive);
    const stretch = size.mul(clamp(speed.mul(0.22), 1, 7));
    const corner = across.mul(positionGeometry.x.mul(size)).add(along.mul(positionGeometry.y.mul(stretch)));
    return position.mul(alive).add(vec3(corner, 0));
  })();
  const falloff = smoothstep(1, 0, length(uv().mul(2).sub(1)));
  material.colorNode = look.xyz.mul(falloff.mul(falloff)).mul(float(1).sub(progress));
  const mesh = new THREE.Mesh(buffer.geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return { buffer, mesh };
}

function createShards(time) {
  const shape = new THREE.TetrahedronGeometry(1);
  shape.scale(1, 0.75, 0.4);
  shape.computeVertexNormals();
  const buffer = new SpawnBuffer(shape, SHARDS, time);
  const { age, progress, alive, position, look } = motion(time, 0.9, 20);
  const seed = float(instanceIndex);
  const noise = (k) => fract(sin(seed.mul(k)).mul(43758.5453));
  const axis = normalize(vec3(noise(12.99), noise(78.23), noise(39.43)).sub(0.5));
  const angle = age.mul(noise(27.17).mul(14).add(4));
  const spin = (v) => v.mul(cos(angle))
    .add(cross(axis, v).mul(sin(angle)))
    .add(axis.mul(dot(axis, v)).mul(float(1).sub(cos(angle))));
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0.35, roughness: 0.12, envMapIntensity: 1.6 });
  material.positionNode = position.mul(alive)
    .add(spin(positionGeometry).mul(look.w).mul(alive).mul(smoothstep(1, 0.6, progress)));
  material.normalNode = transformNormalToView(spin(normalLocal));
  material.colorNode = look.xyz;
  const heat = float(1).sub(progress);
  material.emissiveNode = look.xyz.mul(heat.mul(heat).mul(heat).mul(1.6).add(0.12));
  const mesh = new THREE.Mesh(buffer.geometry, material);
  mesh.frustumCulled = false;
  return { buffer, mesh };
}

export function createFx(renderer, scene, camera, { reducedMotion }) {
  const time = uniform(0);
  const sparks = createSparks(time);
  const shards = createShards(time);
  scene.add(sparks.mesh, shards.mesh);

  const shockData = Array.from({ length: SHOCKS }, () => new THREE.Vector4(0, 0, 10, 0));
  const shocks = Array.from({ length: SHOCKS }, () => ({ x: 0, y: 0, age: 10, strength: 0 }));
  const shockUniform = uniformArray(shockData, 'vec4');
  const aberration = uniform(0);
  const flash = uniform(new THREE.Color(0, 0, 0));
  const aspect = uniform(1);
  const frenzy = uniform(0);
  const grainSeed = uniform(0);

  const scenePass = pass(scene, camera);
  const sceneColor = scenePass.getTextureNode();
  const bloomPass = bloom(sceneColor, 0.55, 0.55, 0.85);
  const bloomColor = bloomPass.getTextureNode();

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputNode = Fn(() => {
    let offset = vec2(0);
    for (let i = 0; i < SHOCKS; i++) {
      const shock = shockUniform.element(i);
      const delta = screenUV.sub(shock.xy).mul(vec2(aspect, 1));
      const distance = length(delta);
      const ring = smoothstep(0.075, 0, abs(distance.sub(shock.z)));
      const push = delta.div(max(distance, 0.001)).mul(ring).mul(shock.w);
      offset = offset.sub(push.div(vec2(aspect, 1)));
    }
    const at = screenUV.add(offset);
    const centred = at.sub(0.5);
    const split = centred.mul(dot(centred, centred)).mul(aberration.add(0.006)).add(offset.mul(0.35));
    const sharp = vec3(sceneColor.sample(at.add(split)).r, sceneColor.sample(at).g, sceneColor.sample(at.sub(split)).b);
    const rawGlow = bloomColor.sample(at).rgb.mul(frenzy.mul(0.35).add(1));
    // Big chains stack up a lot of glow. Compressing it keeps the ball and the bricks readable.
    const glow = rawGlow.div(max(rawGlow.r, max(rawGlow.g, rawGlow.b)).mul(1.2).add(1));
    const vignette = smoothstep(1.05, 0.3, length(centred.mul(vec2(1.05, 1))));
    const grain = fract(sin(dot(screenUV.add(grainSeed), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5).mul(0.018);
    return vec4(sharp.add(glow).mul(mix(0.45, 1, vignette)).add(flash).add(grain), 1);
  })();

  const projected = new THREE.Vector3();
  let nextShock = 0;
  let aberrationLevel = 0;
  let flashLevel = 0;
  const flashColor = new THREE.Color();

  return {
    time,
    sparks: sparks.buffer,
    shards: shards.buffer,
    shock(x, y, strength) {
      if (reducedMotion) return;
      shocks[nextShock] = { x, y, age: 0, strength };
      nextShock = (nextShock + 1) % SHOCKS;
    },
    kick(amount) {
      if (!reducedMotion) aberrationLevel = Math.min(0.085, aberrationLevel + amount * 0.35);
    },
    flash(color, amount) {
      if (reducedMotion) return;
      flashColor.set(color);
      flashLevel = Math.min(0.05, Math.max(flashLevel, amount * 0.3));
    },
    setFrenzy(value) { frenzy.value = value; },
    setAspect(value) { aspect.value = value; },
    update(dt) {
      time.value += dt;
      grainSeed.value = (time.value * 7.13) % 1;
      sparks.buffer.flush();
      shards.buffer.flush();
      shocks.forEach((shock, i) => {
        shock.age += dt;
        projected.set(shock.x, shock.y, 0).project(camera);
        // Eases in, because a tiny ring folds the image over itself.
        const fade = Math.max(0, 1 - shock.age / 0.75) * Math.min(1, shock.age / 0.12);
        shockData[i].set(projected.x / 2 + 0.5, 0.5 - projected.y / 2, shock.age * 0.95, shock.strength * fade * fade);
      });
      aberrationLevel *= Math.exp(-5 * dt);
      aberration.value = aberrationLevel + frenzy.value * 0.012;
      flashLevel *= Math.exp(-9 * dt);
      flash.value.copy(flashColor).multiplyScalar(flashLevel);
    },
    render() { pipeline.render(); },
  };
}
