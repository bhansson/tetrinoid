// Music and effects are recorded files. The bell is tuned to A5 and replayed at other pitches,
// so a chain of hits plays a melody in the key of the music.
const FILES = import.meta.glob('./sounds/*.mp3', { eager: true, query: '?url', import: 'default' });

// start: where playback begins. loop: start and end of the loop. Both in seconds.
// key: semitones from A minor, so the bell notes follow the track.
const TRACKS = {
  title: { start: 0.1, loop: [0.1, 76.9], key: 0 },
  space: { start: 0.1, loop: [0.1, 85.8143], key: 0 },
  attack: { start: 0.1, loop: [0.1, 75.5286], key: -5 },
};
const FULL_SPEED = 20; // Pressure where the music reaches its top speed.
const MUSIC_VOLUME = 0.7;
const SCALE = [0, 3, 5, 7, 10];

const scaleNote = (index) => SCALE[index % SCALE.length] + 12 * Math.floor(index / SCALE.length);
const vary = () => 0.95 + Math.random() * 0.1;

export function createAudio() {
  const names = Object.keys(FILES).map((path) => path.slice('./sounds/'.length, -'.mp3'.length));
  const downloads = names.map((name) => fetch(FILES[`./sounds/${name}.mp3`]).then((response) => {
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return response.arrayBuffer();
  }));
  // Failures are reported in load(); this only stops them from counting as unhandled before that.
  for (const download of downloads) download.catch(() => {});

  const clips = {};
  let ctx = null;
  let master;
  let effects;
  let muted = false;
  let current = null;
  let mood = { playing: false, over: false, overdrive: false, pressure: 1, level: 1 };

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(limiter).connect(ctx.destination);
    effects = ctx.createGain();
    effects.gain.value = 0.8;
    effects.connect(master);
    names.forEach(load);
  }

  async function load(name, index) {
    try {
      const buffer = await ctx.decodeAudioData(await downloads[index]);
      // Some browsers keep the silence MP3 encoders add in front, which would delay every hit.
      const first = buffer.getChannelData(0).findIndex((sample) => Math.abs(sample) > 0.01);
      clips[name] = { buffer, offset: Math.max(0, first) / buffer.sampleRate };
      updateMusic();
    } catch (error) {
      console.warn('Sound not loaded', error);
    }
  }

  // ---------- music ----------

  function wantedTrack() {
    if (mood.over) return null;
    if (!mood.playing) return 'title';
    return mood.level % 2 ? 'space' : 'attack';
  }

  // The music speeds up by at most a semitone during a game, and Overdrive adds another one.
  function musicRate() {
    if (!mood.playing) return 1;
    const progress = (mood.pressure - 1) / (FULL_SPEED - 1);
    const semitones = Math.round(Math.min(1, progress) * 10) / 10 + (mood.overdrive ? 1 : 0);
    return 2 ** (semitones / 12);
  }

  function stopMusic(seconds) {
    const { source, volume } = current;
    const now = ctx.currentTime;
    volume.gain.setTargetAtTime(0, now, seconds / 4);
    // The run ends like a tape being stopped.
    if (mood.over) source.playbackRate.setTargetAtTime(0.3, now, seconds / 3);
    source.stop(now + seconds * 1.5);
    current = null;
  }

  function updateMusic() {
    if (!ctx) return;
    const name = wantedTrack();
    if (current && current.name !== name) stopMusic(mood.over ? 1.4 : 0.5);
    if (!name || !clips[name]) return;
    const rate = musicRate();
    if (!current) {
      const source = ctx.createBufferSource();
      source.buffer = clips[name].buffer;
      source.loop = true;
      [source.loopStart, source.loopEnd] = TRACKS[name].loop;
      source.playbackRate.value = rate;
      const volume = ctx.createGain();
      volume.gain.value = 0;
      volume.gain.setTargetAtTime(MUSIC_VOLUME, ctx.currentTime, 0.12);
      source.connect(volume).connect(master);
      source.start(0, TRACKS[name].start);
      current = { name, source, volume, rate };
    } else if (current.rate !== rate) {
      current.rate = rate;
      current.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.15);
    }
  }

  // ---------- effects ----------

  function play(name, { gain = 1, rate = 1, pan = 0 } = {}) {
    const clip = clips[name];
    if (!clip) return;
    const source = ctx.createBufferSource();
    source.buffer = clip.buffer;
    source.playbackRate.value = rate;
    const volume = ctx.createGain();
    volume.gain.value = gain;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    source.connect(volume).connect(panner).connect(effects);
    source.start(0, clip.offset);
  }

  function bell(index, options) {
    const key = current ? TRACKS[current.name].key : 0;
    const semitones = scaleNote(Math.min(index, 15)) - 12 + key;
    play('bell', { ...options, rate: 2 ** (semitones / 12) * (current?.rate ?? 1) });
  }

  const side = (x) => (x - 6) / 8;
  let burstCount = 0;
  let lastBurst = 0;

  const sounds = {
    prime(e) { bell(e.combo, { gain: 0.55, pan: side(e.x) }); },
    shatter(e) {
      play('shatter', { gain: 0.6, rate: vary(), pan: side(e.x) });
      bell(e.combo, { gain: 0.35, pan: side(e.x) });
    },
    burst(e) {
      // A long chain can burst many bricks in one frame; one note per 25 ms keeps it musical.
      if (ctx.currentTime - lastBurst < 0.025) return;
      lastBurst = ctx.currentTime;
      bell(burstCount++, { gain: 0.4, pan: side(e.x) });
      if (burstCount % 3 === 1) play('shatter', { gain: 0.3, rate: vary(), pan: side(e.x) });
    },
    detonate(e) {
      burstCount = 0;
      if (e.size >= 24) play('mega', { gain: 1.1 });
      else play('detonate', { gain: Math.min(1, 0.6 + e.size / 50), rate: vary() });
    },
    lock(e) { play('lock', { gain: 0.6, rate: vary(), pan: side(e.x) }); },
    launch(e) { play('launch', { gain: 0.4, rate: vary(), pan: side(e.x) }); },
    rotate() { play('rotate', { gain: 0.25, rate: vary() }); },
    hold() { play('hold', { gain: 0.35 }); },
    paddle(e) { play('paddle', { gain: 0.55, rate: vary(), pan: side(e.x) }); },
    wall(e) { play('wall', { gain: 0.25, rate: vary(), pan: side(e.x) }); },
    smash(e) { play('smash', { gain: 0.9, pan: side(e.x) }); },
    loose(e) { play('loose', { gain: Math.min(0.8, 0.4 + e.bricks.length * 0.05) }); },
    push() { play('push', { gain: 0.5 }); },
    ballLost() { play('ballLost', { gain: 0.8 }); },
    release(e) { play('paddle', { gain: 0.4, rate: 1.4, pan: side(e.x) }); },
    power(e) { play('power', { gain: 0.7, pan: side(e.x) }); },
    danger() { play('danger', { gain: 0.5 }); },
    level() { play('level', { gain: 0.8 }); },
    overdrive() { play('overdrive', { gain: 0.9 }); },
    over() { play('over'); },
  };

  return {
    start,
    onEvent(event) { if (ctx?.state === 'running') sounds[event.type]?.(event); },
    setMood(next) {
      mood = { ...mood, ...next };
      updateMusic();
    },
    setMuted(next) {
      muted = next;
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.03);
    },
    suspend() { ctx?.suspend(); },
    resume() { ctx?.resume(); },
  };
}
