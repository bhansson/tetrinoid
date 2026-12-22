// The 3D scene. Reads game state, reacts to events, never changes the rules.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, dot, float, fract, max, mix, mx_fractal_noise_float, mx_noise_float, normalLocal, normalView,
  normalize, positionGeometry, positionLocal, positionViewDirection, positionWorld, pow, reflector, sin, smoothstep,
  step, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLS, DANGER_ROW, GARBAGE, PADDLE_Y, fuseSeconds, landingRow, pieceColumn, pushInterval, stackHeight, startRow } from './sim.js';
import { createFx } from './fx.js';

const MAX_BRICKS = 420;
const MAX_HOLO = 8;
const MAX_BALLS = 5;
const TOP_Y = 11;
const FLOOR_LEVEL = -12.4;
const FOV = 36;
const STARS = 1400;

const worldX = (x) => x - COLS / 2;
const worldY = (y) => TOP_Y - y;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const between = (low, high) => low + Math.random() * (high - low);

const POWER_LOOK = {
  multi: ['Triple', '#5ce9ff'], fire: ['Fire', '#ff6a2b'], wide: ['Wide', '#4dff9a'],
  magnet: ['Magnet', '#ff5cc8'], slow: ['Slow', '#9d8bff'], bomb: ['Bomb', '#ffd23d'],
};

export async function createView(canvas, { reducedMotion, forceWebGL, tier: startTier }) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  await renderer.init();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 400);
  scene.environment = buildEnvironment(renderer);
  scene.environmentIntensity = 0.7;

  const fx = createFx(renderer, scene, camera, { reducedMotion });
  const accent = uniform(new THREE.Color());
  const frenzy = uniform(0);
  const nebula = [0, 1, 2].map(() => uniform(new THREE.Color()));
  const nebulaTarget = [0, 1, 2].map(() => new THREE.Color());
  const brickColors = Array.from({ length: 8 }, () => new THREE.Color());
  const white = new THREE.Color(1, 1, 1);
  const fireColor = new THREE.Color('#ff5a14');
  const scratchColor = new THREE.Color();

  scene.add(buildSky(nebula, fx.time, frenzy), buildStars(fx.time));
  const floor = buildFloor(fx.time, nebula[1]);
  scene.add(floor.mesh);

  const key = new THREE.DirectionalLight('#cfe0ff', 1.4);
  key.position.set(-8, 14, 18);
  const ballLight = new THREE.PointLight('#ffffff', 60, 14, 1.8);
  const blastLight = new THREE.PointLight('#ffffff', 0, 30, 1.5);
  scene.add(key, ballLight, blastLight);

  const bricks = buildBricks(fx.time);
  scene.add(bricks.glass, bricks.core);
  const holo = buildHolo(fx.time);
  scene.add(holo.mesh);
  const frame = buildFrame(accent, fx.time);
  scene.add(frame.group);
  const paddle = buildPaddle(accent, fx.time);
  scene.add(paddle.group);
  const beam = buildBeam(accent);
  scene.add(beam);

  const balls = Array.from({ length: MAX_BALLS }, () => {
    // Drawn last and without depth, so sparks and shards never cover the ball.
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 32, 24), new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false }));
    mesh.renderOrder = 12;
    const color = uniform(new THREE.Color());
    const facing = max(dot(normalView, positionViewDirection), 0);
    mesh.material.colorNode = mix(color.mul(0.75), mix(color, vec3(1), 0.12), pow(facing, 3));
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, color, last: null, id: null };
  });

  const capsuleMaterials = buildCapsuleMaterials();
  const capsules = Array.from({ length: 4 }, () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.79), capsuleMaterials.multi);
    mesh.visible = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
    return mesh;
  });

  const shown = new Map();
  let falling = [];
  let collapsed = false;
  let trail = 'spark';
  let theme = null;
  let tier = startTier;
  let distance = 40;
  let halfWidth = 10;
  let shake = 0;
  let punch = 0;
  let sway = 0;
  let clock = 0;
  let heldX = null;
  const quaternion = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const still = new THREE.Quaternion();

  function applyNebula(level) {
    theme.nebula.forEach((hex, i) => {
      nebulaTarget[i].set(hex).offsetHSL(((level - 1) * 0.085) % 1, -0.2, 0);
    });
  }

  function setTheme(next, level = 1) {
    const first = !theme;
    theme = next;
    accent.value.set(theme.accent);
    theme.bricks.forEach((hex, i) => brickColors[i].set(hex));
    applyNebula(level);
    if (first) nebula.forEach((node, i) => node.value.copy(nebulaTarget[i]));
  }

  function setTier(next) {
    tier = next;
    const limit = [1, 1.35, 2][tier];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, limit) * (tier === 0 ? 0.8 : 1));
    bricks.glass.material = tier === 2 ? bricks.clear : bricks.simple;
    floor.setReflective(tier > 0);
    resize();
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    fx.setAspect(camera.aspect);
    const tangent = Math.tan((FOV * Math.PI) / 360);
    const portrait = camera.aspect < 0.8;
    const wantedHeight = portrait ? 27.5 : 25;
    distance = Math.max(wantedHeight / 2 / tangent, (COLS / 2 + 0.7) / (tangent * camera.aspect));
    halfWidth = distance * tangent * camera.aspect;
    camera.updateProjectionMatrix();
  }

  // ---------- effects for events ----------

  const amount = (count) => Math.ceil(count * [0.35, 0.7, 1][tier]);

  function sparkBurst(x, y, color, count, speed, size = 0.16) {
    for (let i = amount(count); i > 0; i--) {
      const angle = Math.random() * Math.PI * 2;
      const force = speed * between(0.15, 1);
      fx.sparks.spawn(x, y, between(-0.3, 0.6), Math.cos(angle) * force, Math.sin(angle) * force, between(-0.4, 0.9) * force,
        between(0.35, 1.1), color, between(1.2, 3.2), size * between(0.5, 1.4));
    }
  }

  function shatterBrick(x, y, type, force, pushX = 0, pushY = 0) {
    const color = brickColors[type];
    for (let i = amount(11); i > 0; i--) {
      fx.shards.spawn(x + between(-0.4, 0.4), y + between(-0.4, 0.4), between(-0.4, 0.4),
        between(-1, 1) * force + pushX, between(-0.7, 1) * force + pushY, between(-0.3, 1) * force,
        between(0.9, 1.9), color, 1, between(0.09, 0.26));
    }
    sparkBurst(x, y, color, 14, force * 1.5);
  }

  function lightUp(x, y, color, intensity) {
    blastLight.position.set(x, y, 3);
    blastLight.color.copy(color);
    blastLight.intensity = Math.min(110, blastLight.intensity + intensity);
  }

  const handlers = {
    prime(e) {
      const color = brickColors[e.brick.type];
      sparkBurst(worldX(e.x), worldY(e.y), color, 10, 7, 0.12);
      const view = shown.get(e.brick.id);
      if (view) view.flash = 1;
      shake += 0.03;
    },
    shatter(e) {
      shatterBrick(worldX(e.x), worldY(e.y), e.brick.type, 6, e.vx * 0.3, -e.vy * 0.3);
      shake += 0.08;
      fx.kick(0.02);
    },
    burst(e) {
      const x = worldX(e.x);
      const y = worldY(e.y);
      shatterBrick(x, y, e.brick.type, e.brick.primed ? 11 : 7);
      if (e.brick.primed) {
        fx.shock(x, y, 0.012);
        lightUp(x, y, brickColors[e.brick.type], 70);
      }
      shake += 0.05;
    },
    detonate(e) {
      const y = e.rows.length ? worldY(e.rows[0] + 0.5) : 0;
      fx.shock(0, y, 0.02 + Math.min(0.045, e.size * 0.001));
      fx.kick(0.06 + e.size * 0.004);
      fx.flash(theme.accent, 0.04 + e.size * 0.003);
      shake += 0.25 + e.size * 0.012;
      punch += 0.5 + e.size * 0.02;
    },
    lock(e) {
      const color = brickColors[e.piece];
      for (const [r, c] of e.cells) sparkBurst(worldX(c + 0.5), worldY(r + 0.5), color, 7, 6, 0.1);
      fx.shock(worldX(e.x), worldY(e.y), 0.006);
      punch += 0.22;
      shake += 0.06;
    },
    launch(e) {
      for (let i = amount(26); i > 0; i--) {
        fx.sparks.spawn(worldX(e.x) + between(-1.4, 1.4), worldY(20), 0, between(-2, 2), between(4, 22), between(-1, 1),
          between(0.2, 0.55), brickColors[e.piece], 2, between(0.06, 0.16));
      }
    },
    smash(e) {
      sparkBurst(worldX(e.x), worldY(e.y), white, 60, 18, 0.18);
      fx.shock(worldX(e.x), worldY(e.y), 0.02);
      fx.kick(0.08);
      shake += 0.2;
    },
    loose(e) {
      for (const { x, y, brick } of e.bricks) dropBrick(worldX(x), worldY(y), brick);
    },
    paddle(e) {
      sparkBurst(worldX(e.x), worldY(e.y), accent.value, 14, 8, 0.12);
      paddle.dip = 0.28;
    },
    wall(e) { sparkBurst(worldX(e.x), worldY(e.y), accent.value, 6, 5, 0.1); },
    push(e) { shake += 0.18 * e.count; },
    ballLost() {
      shake += 0.7;
      fx.flash('#ff2a4d', 0.16);
      fx.kick(0.15);
    },
    power(e) {
      const color = scratchColor.set(POWER_LOOK[e.power][1]);
      sparkBurst(worldX(e.x), worldY(e.y), color, 70, 13, 0.18);
      fx.shock(worldX(e.x), worldY(e.y), 0.015);
    },
    overdrive() {
      fx.shock(0, -2, 0.05);
      fx.flash(theme.accent, 0.2);
      fx.kick(0.2);
      shake += 0.5;
      punch += 1.4;
    },
    level(e) {
      applyNebula(e.level);
      fx.shock(0, 6, 0.035);
      for (let i = 0; i < 4; i++) sparkBurst(between(-6, 6), between(-6, 8), accent.value, 50, 14, 0.2);
    },
    over() {
      collapsed = true;
      for (const [, view] of shown) dropBrick(view.x, view.y, view.brick, 0.6);
      shown.clear();
      fx.shock(0, 0, 0.06);
      fx.kick(0.3);
      shake += 1.4;
    },
  };

  function dropBrick(x, y, brick, delay = 0) {
    falling.push({
      x, y, z: 0, brick, vx: between(-2.5, 2.5), vy: between(0, 3), vz: between(0, 5), wait: Math.random() * delay,
      axis: new THREE.Vector3(between(-1, 1), between(-1, 1), between(-1, 1)).normalize(), angle: 0, spin: between(2, 7),
    });
  }

  // ---------- per-frame sync ----------

  function writeBrick(index, x, y, z, size, rotation, type, primed, flash, heat, seed) {
    if (index >= MAX_BRICKS) return index;
    matrix.compose(position.set(x, y, z), rotation, scale.setScalar(size));
    bricks.glass.setMatrixAt(index, matrix);
    const color = brickColors[type];
    bricks.color.setXYZ(index, color.r, color.g, color.b);
    bricks.state.setXYZW(index, primed, flash, heat, seed);
    return index + 1;
  }

  function syncBricks(game, dt) {
    let index = 0;
    const settle = damp(16, dt);
    if (!collapsed) {
      const seen = new Set();
      game.grid.forEach((row, r) => row.forEach((brick, c) => {
        if (!brick) return;
        seen.add(brick.id);
        const x = worldX(c + 0.5);
        const y = worldY(r + 0.5);
        let view = shown.get(brick.id);
        if (!view) {
          view = { brick, x, y: brick.type === GARBAGE ? y + 1.4 : y, flash: 1, primed: brick.primed ? 1 : 0 };
          shown.set(brick.id, view);
        }
        view.y += (y - view.y) * settle;
        view.x = x;
        view.flash *= Math.exp(-7 * dt);
        view.primed += ((brick.primed ? 1 : 0) - view.primed) * damp(12, dt);
        const heat = brick.doomed ? 1 : 0;
        const jitter = heat * 0.06;
        index = writeBrick(index, view.x + between(-jitter, jitter), view.y + between(-jitter, jitter), 0,
          1 + view.flash * 0.1, still, brick.type, view.primed, view.flash, heat, (brick.id * 0.618) % 1);
      }));
      for (const id of shown.keys()) if (!seen.has(id)) shown.delete(id);
    }

    falling = falling.filter((item) => {
      if (item.wait > 0) {
        item.wait -= dt;
      } else {
        item.vy -= 30 * dt;
        item.x += item.vx * dt;
        item.y += item.vy * dt;
        item.z += item.vz * dt;
        item.angle += item.spin * dt;
      }
      if (item.y < FLOOR_LEVEL + 0.4) {
        shatterBrick(item.x, FLOOR_LEVEL + 0.5, item.brick.type, 6, 0, 5);
        return false;
      }
      quaternion.setFromAxisAngle(item.axis, item.angle);
      index = writeBrick(index, item.x, item.y, item.z, 1, quaternion, item.brick.type, item.brick.primed ? 1 : 0, 0, 0, 0.3);
      return true;
    });

    if (game.flight) {
      const { piece, col, y } = game.flight;
      for (const [r, c] of piece.cells) {
        index = writeBrick(index, worldX(col + c + 0.5), worldY(y + r + 0.5), 0, 1, still, piece.type, game.flight.bomb ? 1 : 0.5, 0.35, 0, 0);
        fx.sparks.spawn(worldX(col + c + between(0, 1)), worldY(y + r + 1), 0, 0, -3, 0, 0.3, brickColors[piece.type], 1.5, -0.35);
      }
    }
    if (!game.over) index = writeHeldPiece(index, game, dt);

    bricks.glass.count = index;
    bricks.core.count = index;
    bricks.glass.instanceMatrix.needsUpdate = true;
    bricks.color.needsUpdate = true;
    bricks.state.needsUpdate = true;
  }

  function writeHeldPiece(index, game, dt) {
    const { piece } = game;
    const col = pieceColumn(game);
    const target = col + piece.width / 2;
    heldX = heldX === null ? target : heldX + (target - heldX) * damp(38, dt);
    const row = startRow(piece);
    const bomb = game.bombs > 0 ? 1 : 0;
    for (const [r, c] of piece.cells) {
      index = writeBrick(index, worldX(heldX + c + 0.5 - piece.width / 2), worldY(row + r + 0.5) + 0.05, 0, 0.94, still, piece.type, bomb, 0.06, 0, 0);
    }
    return index;
  }

  function syncGhost(game) {
    const visible = !game.over && !game.flight && !game.blast;
    holo.mesh.visible = visible;
    beam.visible = visible;
    if (!visible) return;
    const { piece } = game;
    const col = pieceColumn(game);
    const row = landingRow(game);
    const color = brickColors[piece.type];
    piece.cells.forEach(([r, c], i) => {
      matrix.makeTranslation(worldX(col + c + 0.5), worldY(row + r + 0.5), 0);
      holo.mesh.setMatrixAt(i, matrix);
      holo.color.setXYZ(i, color.r, color.g, color.b);
    });
    holo.mesh.count = piece.cells.length;
    holo.mesh.instanceMatrix.needsUpdate = true;
    holo.color.needsUpdate = true;
    const top = worldY(row + piece.height);
    const bottom = worldY(startRow(piece));
    beam.scale.set(piece.width, Math.max(0.01, top - bottom), 1);
    beam.position.set(worldX(col + piece.width / 2), (top + bottom) / 2, -0.55);
  }

  function ballColor(game, ball, target) {
    if (ball.smash > 0) return target.copy(white);
    if (game.power.fire > 0) return target.copy(fireColor);
    if (trail === 'prism') return target.setHSL((clock * 0.35 + ball.id * 0.21) % 1, 1, 0.55);
    return target.set(theme.ball);
  }

  function syncBalls(game, dt, lead) {
    balls.forEach((view, i) => {
      const ball = game.balls[i];
      view.mesh.visible = Boolean(ball) && !game.over;
      if (!view.mesh.visible) return;
      const moving = ball.stuck > 0 ? 0 : lead;
      const x = worldX(ball.x + ball.vx * moving);
      const y = worldY(ball.y + ball.vy * moving);
      const color = ballColor(game, ball, view.color.value);
      if (view.id !== ball.id) view.last = null;
      if (view.last) leaveTrail(game, ball, view.last, x, y, color, dt);
      view.last = { x, y };
      view.id = ball.id;
      view.mesh.position.set(x, y, 0);
      if (i === 0) {
        ballLight.position.set(x, y, 1.6);
        ballLight.color.copy(color);
      }
    });
    ballLight.visible = !game.over;
  }

  function leaveTrail(game, ball, from, x, y, color) {
    const length = Math.hypot(x - from.x, y - from.y);
    const hot = ball.smash > 0 || game.power.fire > 0;
    const steps = Math.min(24, Math.ceil(length / (tier === 0 ? 0.3 : 0.12)));
    const life = trail === 'comet' ? 0.7 : 0.34;
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const spread = hot ? 0.2 : 0.05;
      fx.sparks.spawn(from.x + (x - from.x) * t + between(-spread, spread), from.y + (y - from.y) * t + between(-spread, spread), -0.1,
        0, hot ? 1.2 : 0, 0, hot ? 0.6 : life, color, hot ? 0.9 : 0.5, hot ? -0.95 : -0.62);
      if (trail === 'comet' && Math.random() < 0.3) {
        fx.sparks.spawn(x, y, 0, between(-2, 2), between(-2, 2), 0, 0.8, white, 1.6, 0.07);
      }
    }
  }

  function syncCapsules(game) {
    capsules.forEach((mesh, i) => {
      const capsule = game.capsules[i];
      mesh.visible = Boolean(capsule) && !game.over;
      if (!mesh.visible) return;
      mesh.material = capsuleMaterials[capsule.power];
      mesh.position.set(worldX(capsule.x), worldY(capsule.y), 0.9);
      mesh.rotation.set(0, Math.sin(clock * 3 + i) * 0.35, Math.sin(clock * 2 + i) * 0.08);
    });
  }

  function syncPaddle(game, dt) {
    paddle.dip = (paddle.dip ?? 0) * Math.exp(-14 * dt);
    paddle.group.visible = !game.over;
    paddle.group.position.set(worldX(game.paddle.x), worldY(PADDLE_Y) - paddle.dip, 0);
    paddle.group.rotation.z += (-game.paddle.vx * 0.0014 - paddle.group.rotation.z) * damp(14, dt);
    paddle.body.scale.x = game.paddle.width / 3.2;
    paddle.strip.scale.x = game.paddle.width / 3.2;
    paddle.fuse.value = Math.max(0, game.fuse / fuseSeconds(game));
  }

  function syncFrame(game, dt) {
    const danger = Math.max(0, (stackHeight(game) - 8) / (DANGER_ROW - 8));
    frame.danger.value += (danger - frame.danger.value) * damp(4, dt);
    const meter = game.overdrive > 0 ? game.overdrive / 10 : game.meter / 100;
    frame.meter.value += (meter - frame.meter.value) * damp(10, dt);
    frame.push.value += (Math.max(0, 1 - game.pushTimer / pushInterval(game)) - frame.push.value) * damp(8, dt);
  }

  function moveCamera(game, dt) {
    const wide = camera.aspect >= 0.8;
    sway += ((wide ? worldX(game.paddle.x) * 0.16 : 0) - sway) * damp(3, dt);
    shake = Math.min(1.4, shake) * Math.exp(-6.5 * dt);
    punch = Math.min(2.4, punch) * Math.exp(-6 * dt);
    const jolt = reducedMotion ? 0 : shake * 0.4;
    const push = reducedMotion ? 0 : punch;
    camera.position.set(
      sway + Math.sin(clock * 0.31) * 0.25 + between(-jolt, jolt),
      -1.6 + Math.sin(clock * 0.23) * 0.2 + between(-jolt, jolt),
      distance - push,
    );
    camera.lookAt(sway * 0.12, camera.aspect < 0.8 ? 1.2 : -0.1, 0);
    camera.rotation.z += between(-jolt, jolt) * 0.012;
  }

  setTier(tier);

  return {
    renderer,
    backend: renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
    get tier() { return tier; },
    setTier,
    setTheme,
    setTrail(next) { trail = next; },
    resize,
    reset() {
      collapsed = false;
      shown.clear();
      falling = [];
      heldX = null;
      applyNebula(1);
    },
    onEvent(event) { handlers[event.type]?.(event); },
    // Horizontal pointer position (0 to 1) to board x.
    boardX: (share) => (share * 2 - 1) * halfWidth + COLS / 2,
    boardUnitsPerPixel: () => (halfWidth * 2) / window.innerWidth,
    toScreen(x, y) {
      position.set(worldX(x), worldY(y), 0).project(camera);
      return { x: (position.x / 2 + 0.5) * window.innerWidth, y: (0.5 - position.y / 2) * window.innerHeight };
    },
    // Board edges in pixels, from the resting camera so the HUD does not shake.
    boardEdges() {
      const half = ((COLS / 2 + 0.6) / halfWidth) * (window.innerWidth / 2);
      return { left: window.innerWidth / 2 - half, right: window.innerWidth / 2 + half };
    },
    async warmUp(game) {
      this.update(game, 0.016, 0);
      await renderer.compileAsync(scene, camera);
    },
    update(game, dt, lead) {
      clock += dt;
      const target = game.overdrive > 0 ? 1 : 0;
      frenzy.value += (target - frenzy.value) * damp(4, dt);
      fx.setFrenzy(frenzy.value);
      nebula.forEach((node, i) => node.value.lerp(nebulaTarget[i], damp(1.2, dt)));
      blastLight.intensity *= Math.exp(-7 * dt);
      syncBricks(game, dt);
      syncGhost(game);
      syncBalls(game, dt, lead);
      syncCapsules(game);
      syncPaddle(game, dt);
      syncFrame(game, dt);
      moveCamera(game, dt);
      fx.update(dt);
      fx.render();
    },
  };
}

// ---------- scene pieces ----------

function buildEnvironment(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color('#05040f');
  const panel = (color, strength, w, h, x, y, z) => {
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    material.color.set(color).multiplyScalar(strength);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel('#dfe9ff', 9, 7, 2.2, 0, 9, 5);
  panel('#58d8ff', 7, 1.6, 10, -9, 1, 4);
  panel('#ff5fd0', 6, 1.6, 10, 9, 0, 4);
  panel('#6a4bff', 4, 12, 3, 0, -8, 3);
  panel('#ffffff', 5, 2, 2, 5, 6, 8);
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.03);
  generator.dispose();
  return target.texture;
}

function buildSky(nebula, time, frenzy) {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  const direction = normalize(positionLocal);
  const drift = time.mul(0.012);
  const p = direction.mul(2.6).add(vec3(drift, drift.mul(0.4), 0));
  const warp = vec3(mx_noise_float(p.mul(1.4)), mx_noise_float(p.mul(1.4).add(7.7)), mx_noise_float(p.mul(1.4).add(3.1)));
  const cloud = mx_fractal_noise_float(p.add(warp.mul(0.9)), 4).mul(0.5).add(0.5);
  const veins = float(1).sub(abs(mx_fractal_noise_float(p.mul(1.8).add(warp.mul(1.3)).add(11), 3)));
  const body = smoothstep(0.35, 0.95, cloud);
  const glow = pow(veins, 7).mul(body);
  material.colorNode = nebula[0].mul(0.16)
    .add(nebula[1].mul(body.mul(0.26)))
    .add(nebula[2].mul(glow.mul(0.5)))
    .mul(frenzy.mul(0.6).add(1));
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(180, 48, 32), material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

function buildStars(time) {
  const plane = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plane.index;
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setAttribute('uv', plane.getAttribute('uv'));
  geometry.instanceCount = STARS;
  const data = new Float32Array(STARS * 4);
  for (let i = 0; i < STARS; i++) {
    const z = -between(45, 150);
    const spread = 32 - z * 0.75;
    data.set([between(-spread, spread), between(-10, spread * 0.7), z, Math.random()], i * 4);
  }
  geometry.setAttribute('aStar', new THREE.InstancedBufferAttribute(data, 4));
  const star = attribute('aStar', 'vec4');
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const size = pow(star.w, 9).mul(0.3).add(0.09).mul(star.z.mul(-0.012).add(0.7));
  material.positionNode = star.xyz.add(positionGeometry.mul(size));
  const falloff = smoothstep(1, 0, uv().mul(2).sub(1).length());
  const twinkle = sin(time.mul(star.w.mul(3).add(0.6)).add(star.w.mul(90))).mul(0.35).add(0.75);
  material.colorNode = mix(vec3(0.6, 0.75, 1), vec3(1, 0.8, 0.65), fract(star.w.mul(17))).mul(pow(falloff, 2)).mul(twinkle).mul(1.7);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function buildFloor(time, tint) {
  const geometry = new THREE.PlaneGeometry(260, 260);
  const reflection = reflector({ resolutionScale: 0.5 });
  const ground = positionWorld.xz;
  const ripple = vec2(
    mx_noise_float(vec3(ground.mul(0.55), time.mul(0.35))),
    mx_noise_float(vec3(ground.mul(0.55).add(40), time.mul(0.35))),
  );
  reflection.uvNode = reflection.uvNode.add(ripple.mul(0.012));
  const fade = smoothstep(75, 5, ground.length());
  const sheen = tint.mul(fade.mul(0.08));
  // Fades out toward the horizon so the water melts into the nebula instead of ending in a line.
  const reflective = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  reflective.opacityNode = fade;
  reflective.colorNode = reflection.rgb.mul(fade.mul(0.5).add(0.12)).add(sheen);
  const plain = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  plain.opacityNode = fade;
  plain.colorNode = sheen;
  const mesh = new THREE.Mesh(geometry, reflective);
  mesh.renderOrder = -5;
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = FLOOR_LEVEL;
  mesh.add(reflection.target);
  return { mesh, setReflective(on) { mesh.material = on ? reflective : plain; } };
}

function buildBricks(time) {
  const glassShape = new RoundedBoxGeometry(0.95, 0.95, 0.95, 3, 0.13);
  const coreShape = new RoundedBoxGeometry(0.4, 0.4, 0.4, 2, 0.09);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BRICKS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const state = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BRICKS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  for (const shape of [glassShape, coreShape]) {
    shape.setAttribute('aColor', color);
    shape.setAttribute('aState', state);
  }
  const tint = attribute('aColor', 'vec3');
  const look = attribute('aState', 'vec4');
  const primed = look.x;
  const flash = look.y;
  const heat = look.z;
  const pulse = sin(time.mul(6).add(look.w.mul(6.28))).mul(0.5).add(0.5);
  const rim = pow(float(1).sub(max(dot(normalView, positionViewDirection), 0)), 2.5);
  const glow = tint.mul(rim.mul(0.55).add(0.05).add(primed.mul(pulse.mul(0.16).add(0.2))))
    .add(mix(tint, vec3(1), 0.25).mul(flash.mul(0.7).add(heat.mul(0.45))));

  const clear = new THREE.MeshPhysicalNodeMaterial({
    roughness: 0.07, metalness: 0, transmission: 1, ior: 1.38, thickness: 1.1, iridescence: 0.7, iridescenceIOR: 1.6,
    clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1,
  });
  clear.colorNode = mix(vec3(1), tint, 0.72);
  clear.emissiveNode = glow;

  const simple = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0.15, transparent: true, envMapIntensity: 1.2 });
  simple.colorNode = tint.mul(0.55);
  simple.opacityNode = rim.mul(0.4).add(0.55);
  simple.emissiveNode = glow;

  const glass = new THREE.InstancedMesh(glassShape, clear, MAX_BRICKS);
  const coreMaterial = new THREE.MeshBasicNodeMaterial();
  coreMaterial.colorNode = mix(tint.mul(0.3), mix(tint, vec3(1), 0.35).mul(pulse.mul(1.6).add(2)), primed).add(tint.mul(heat.mul(1.5)));
  // positionLocal already includes the instance transform here, so scaling is added as an offset.
  coreMaterial.positionNode = positionLocal.add(positionGeometry.mul(primed.mul(pulse.mul(0.25).add(0.35))));
  const core = new THREE.InstancedMesh(coreShape, coreMaterial, MAX_BRICKS);
  core.instanceMatrix = glass.instanceMatrix;
  glass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  glass.frustumCulled = false;
  core.frustumCulled = false;
  return { glass, core, clear, simple, color, state };
}

function buildHolo(time) {
  const shape = new THREE.BoxGeometry(0.94, 0.94, 0.94);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(MAX_HOLO * 3), 3).setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute('aColor', color);
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const edge = max(abs(uv().x.mul(2).sub(1)), abs(uv().y.mul(2).sub(1)));
  const front = step(0.5, normalLocal.z);
  const pulse = sin(time.mul(5)).mul(0.15).add(0.85);
  material.colorNode = attribute('aColor', 'vec3').mul(smoothstep(0.84, 0.95, edge).mul(1.3).add(0.14)).mul(front.mul(0.8).add(0.2)).mul(pulse);
  const mesh = new THREE.InstancedMesh(shape, material, MAX_HOLO);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return { mesh, color };
}

function buildBeam(accent) {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const side = abs(uv().x.mul(2).sub(1));
  material.colorNode = accent.mul(pow(side, 10).mul(0.16).add(0.022)).mul(uv().y.mul(0.8).add(0.2));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.renderOrder = 3;
  return mesh;
}

// The frame doubles as the HUD: left rail is the Overdrive meter, right rail counts down to the next ceiling push.
function buildFrame(accent, time) {
  const group = new THREE.Group();
  const danger = uniform(0);
  const meter = uniform(0);
  const push = uniform(0);
  const height = 22;
  const warning = vec3(1, 0.12, 0.25);

  const rail = (x, fill, color) => {
    const shape = new RoundedBoxGeometry(0.22, height, 0.5, 2, 0.08);
    const material = new THREE.MeshStandardNodeMaterial({ metalness: 0.9, roughness: 0.25 });
    material.colorNode = vec3(0.12, 0.13, 0.22);
    const level = positionGeometry.y.div(height).add(0.5);
    const filled = step(level, fill);
    const head = smoothstep(0.02, 0, abs(level.sub(fill))).mul(step(0.01, fill));
    material.emissiveNode = color.mul(filled.mul(1.1).add(0.07)).add(vec3(head.mul(1.6)));
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, TOP_Y - height / 2, 0);
    group.add(mesh);
  };
  rail(-COLS / 2 - 0.2, meter, accent);
  rail(COLS / 2 + 0.2, push, mix(vec3(0.55, 0.45, 1), warning, push));

  const ceiling = new THREE.MeshStandardNodeMaterial({ metalness: 0.9, roughness: 0.25 });
  ceiling.colorNode = vec3(0.12, 0.13, 0.22);
  ceiling.emissiveNode = accent.mul(0.25);
  const bar = new THREE.Mesh(new RoundedBoxGeometry(COLS + 0.62, 0.3, 0.7, 2, 0.1), ceiling);
  bar.position.y = TOP_Y + 0.18;
  group.add(bar);

  const line = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const across = abs(uv().y.mul(2).sub(1));
  const dash = smoothstep(0.35, 0.45, abs(fract(uv().x.mul(24).add(time.mul(0.4))).sub(0.5)).mul(2).oneMinus());
  const beat = sin(time.mul(9)).mul(0.5).add(0.5).mul(danger).add(0.35);
  line.colorNode = warning.mul(pow(across.oneMinus(), 4)).mul(dash.mul(0.8).add(0.2)).mul(beat).mul(danger.mul(2.4).add(0.5));
  const limit = new THREE.Mesh(new THREE.PlaneGeometry(COLS, 0.5), line);
  limit.position.set(0, TOP_Y - DANGER_ROW, 0.1);
  limit.renderOrder = 3;
  group.add(limit);

  // Dims the sky behind the board, where bright stars look like balls.
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(COLS + 0.4, height),
    new THREE.MeshBasicNodeMaterial({ color: '#03020c', transparent: true, opacity: 0.62, depthWrite: false }));
  shade.position.set(0, TOP_Y - height / 2, -0.8);
  shade.renderOrder = 1;
  group.add(shade);
  return { group, danger, meter, push };
}

function buildPaddle(accent, time) {
  const group = new THREE.Group();
  const fuse = uniform(1);
  const metal = new THREE.MeshPhysicalNodeMaterial({ color: '#aab6ff', metalness: 0.9, roughness: 0.22, clearcoat: 1, envMapIntensity: 2.4 });
  const bodyRim = pow(float(1).sub(max(dot(normalView, positionViewDirection), 0)), 2);
  metal.emissiveNode = accent.mul(bodyRim.mul(0.9).add(0.06));
  const body = new THREE.Mesh(new RoundedBoxGeometry(3.2, 0.5, 1.1, 4, 0.22), metal);
  const light = new THREE.MeshBasicNodeMaterial();
  const reach = abs(positionGeometry.x).div(1.45);
  const burning = step(reach, fuse);
  const urgent = smoothstep(0.35, 0.1, fuse);
  const blink = sin(time.mul(22)).mul(0.5).add(0.5);
  const color = mix(accent, vec3(1, 0.15, 0.2), urgent.mul(blink.mul(0.6).add(0.4)));
  light.colorNode = color.mul(burning.mul(2.6).add(0.08));
  const strip = new THREE.Mesh(new RoundedBoxGeometry(2.9, 0.12, 0.1, 2, 0.04), light);
  strip.position.set(0, 0.02, 0.56);
  group.add(body, strip);
  return { group, body, strip, fuse, dip: 0 };
}

function buildCapsuleMaterials() {
  const materials = {};
  for (const [power, [label, color]] of Object.entries(POWER_LOOK)) {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 120;
    const pen = canvas.getContext('2d');
    pen.beginPath();
    pen.roundRect(8, 8, 304, 104, 52);
    pen.fillStyle = color;
    pen.fill();
    pen.lineWidth = 8;
    pen.strokeStyle = '#ffffff';
    pen.stroke();
    pen.fillStyle = '#0a0620';
    pen.font = '800 62px ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(label, 160, 64);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    materials[power] = new THREE.MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  }
  return materials;
}
