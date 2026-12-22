import { OVERDRIVE_SECONDS, POWER_SECONDS, STEP, createGame, makePiece, pressure, stackHeight, step } from './sim.js';
import { act, cleanName, startRecording } from './replay.js';
import { drawTop, loadTop, newPlayerId, postGame, prepareTicket, takeTicket } from './leaderboard.js';
import { createBot, stepBot } from './bot.js';
import { THEMES, TRAILS } from './themes.js';
import { createView } from './render.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(pointer: coarse)').matches;
const number = new Intl.NumberFormat('en');
const SVG = 'http://www.w3.org/2000/svg';

// ---------- saved data ----------

const SAVE_KEY = 'tetrinoid';

// Anything in storage may be missing, old or edited by hand, so every field is checked.
function loadSave() {
  let raw = {};
  try {
    raw = JSON.parse(localStorage.getItem(SAVE_KEY)) ?? {};
  } catch { /* unreadable or blocked storage: start fresh */ }
  const count = (value) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  const saved = {
    best: count(raw.best), bestChain: count(raw.bestChain), lifetime: count(raw.lifetime), games: count(raw.games),
    muted: raw.muted === true,
    name: cleanName(raw.name),
    player: /^[0-9a-f]{32}$/.test(raw.player) ? raw.player : newPlayerId(),
  };
  const pick = (list, id) => (list.find((item) => item.id === id && item.unlock <= saved.lifetime) ?? list[0]).id;
  saved.theme = pick(THEMES, raw.theme);
  saved.trail = pick(TRAILS, raw.trail);
  return saved;
}

function storeSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch { /* private mode: progress lasts for this visit only */ }
}

const save = loadSave();
const audio = createAudio();
let view = null;
let game = createGame(Date.now());
let recording = null; // The player's own game, kept until the next one so it can be posted.
// The autoplayer's game runs behind the menus, silently.
const isDemo = () => game !== recording?.game;
let bot = createBot({ error: 0.4, reaction: 0.7 });
let screen = 'loading';
let accumulator = 0;
let lastFrame = 0;
let freeze = 0;
let slowMotion = 0;
let overTimer = 0;
let keysDown = new Set();

const currentTheme = () => THEMES.find((theme) => theme.id === save.theme);

function show(next) {
  screen = next;
  document.body.dataset.screen = next;
}

// ---------- drawing pieces and logo as SVG ----------

function rect(x, y, fill, className = '') {
  const node = document.createElementNS(SVG, 'rect');
  const attributes = { x: x + 0.05, y: y + 0.05, width: 0.9, height: 0.9, rx: 0.2, fill, class: className };
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function drawPiece(svg, type) {
  svg.replaceChildren();
  if (type === null) return;
  const piece = makePiece(type);
  svg.setAttribute('viewBox', `0 0 ${piece.width} ${piece.height}`);
  svg.style.height = piece.height === 1 ? '1.3rem' : '';
  for (const [r, c] of piece.cells) svg.append(rect(c, r, currentTheme().bricks[type]));
}

const LETTERS = {
  T: ['###', '.#.', '.#.', '.#.', '.#.'], E: ['###', '#..', '##.', '#..', '###'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'], I: ['#', '#', '#', '#', '#'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'], O: ['###', '#.#', '#.#', '#.#', '###'], D: ['##.', '#.#', '#.#', '#.#', '##.'],
};

function drawLogo() {
  const svg = document.createElementNS(SVG, 'svg');
  const order = [0, 4, 1, 3, 2, 6, 0, 4, 5];
  let x = 0;
  [...'TETRINOID'].forEach((letter, i) => {
    const color = currentTheme().bricks[order[i]];
    LETTERS[letter].forEach((line, y) => [...line].forEach((cell, dx) => {
      if (cell !== '#') return;
      svg.append(rect(x + dx, y, color));
      if ((x + dx) * 7 % 5 === y) {
        const core = rect(x + dx, y, '#ffffff', 'lit');
        core.style.animationDelay = `${-(x + y) * 0.23}s`;
        svg.append(core);
      }
    }));
    x += LETTERS[letter][0].length + 1;
  });
  svg.setAttribute('viewBox', `0 0 ${x - 1} 5`);
  $('logo').replaceChildren(svg);
}

// ---------- menus ----------

function choiceList(container, name, items, onPick) {
  container.querySelectorAll('label').forEach((label) => label.remove());
  for (const item of items) {
    const locked = item.unlock > save.lifetime;
    const label = document.createElement('label');
    label.className = 'choice';
    const input = Object.assign(document.createElement('input'), {
      type: 'radio', name, value: item.id, checked: save[name] === item.id, disabled: locked,
    });
    const text = document.createElement('span');
    text.textContent = item.name;
    if (locked) {
      const need = document.createElement('small');
      need.textContent = `${number.format(item.unlock - save.lifetime)} to go`;
      text.append(need);
    }
    input.addEventListener('change', () => {
      save[name] = item.id;
      storeSave();
      onPick();
    });
    label.append(input, text);
    container.append(label);
  }
}

function applyLook() {
  view.setTheme(currentTheme(), game.level);
  view.setTrail(save.trail);
  document.documentElement.style.setProperty('--accent', currentTheme().accent);
  drawLogo();
  hudCache = {};
}

function fillList(container, entries) {
  container.replaceChildren(...entries.map(([term, detail]) => {
    const group = document.createElement('div');
    group.append(
      Object.assign(document.createElement('dt'), { textContent: term }),
      Object.assign(document.createElement('dd'), { textContent: detail }),
    );
    return group;
  }));
}

function openTitle() {
  prepareTicket();
  game = createGame(Date.now());
  bot = createBot({ error: 0.4, reaction: 0.7 });
  applyLook();
  view.reset();
  choiceList($('themes'), 'theme', THEMES, applyLook);
  choiceList($('trails'), 'trail', TRAILS, applyLook);
  $('record').textContent = save.best
    ? `Best score ${number.format(save.best)}, longest chain ${save.bestChain} bricks`
    : 'Unlock themes and trails by adding up points across games.';
  fillList($('keys'), touch
    ? [['Drag', 'move'], ['Tap', 'rotate'], ['Flick up', 'launch'], ['Tap Hold', 'swap piece']]
    : [['Mouse or A D', 'move'], ['Click or Space', 'launch'], ['Right click or W', 'rotate'], ['C', 'hold'], ['P', 'pause'], ['M', 'mute']]);
  audio.setMood({ playing: false, over: false, overdrive: false });
  $('tip').classList.remove('on');
  show('title');
}

function startGame() {
  audio.start();
  const { ticket, seed } = takeTicket();
  recording = { ...startRecording(seed), ticket };
  game = recording.game;
  applyLook();
  view.reset();
  accumulator = 0;
  freeze = 0;
  slowMotion = 0;
  lessons.clear();
  $('callouts').replaceChildren();
  audio.setMood({ playing: true, over: false, overdrive: false, pressure: 1, level: 1 });
  show('play');
  document.activeElement?.blur();
  if (save.games < 3) {
    teach('launch', touch ? 'Drag to aim, tap to rotate, flick up to launch.' : 'Aim with the mouse, right click to rotate, click to launch.');
  }
}

function pause() {
  if (screen !== 'play') return;
  show('paused');
  audio.suspend();
  $('resume').focus();
}

function resume() {
  if (screen !== 'paused') return;
  updateDirection();
  audio.resume();
  show('play');
  document.activeElement?.blur();
}

function finishGame() {
  const unlocks = [...THEMES, ...TRAILS].sort((a, b) => a.unlock - b.unlock);
  const before = save.lifetime;
  const record = game.score > save.best;
  save.games++;
  save.lifetime += game.score;
  save.best = Math.max(save.best, game.score);
  save.bestChain = Math.max(save.bestChain, game.bestChain);
  storeSave();

  $('final').textContent = number.format(game.score);
  $('verdict').textContent = record && save.games > 1
    ? 'New best score.'
    : `${number.format(save.best - game.score)} short of your best.`;
  $('verdict').hidden = save.games === 1;
  fillList($('stats'), [['level', game.level], ['rows', game.rows], ['longest chain', game.bestChain]]);
  const gained = unlocks.filter((item) => item.unlock > before && item.unlock <= save.lifetime);
  const next = unlocks.find((item) => item.unlock > save.lifetime);
  const news = gained.length ? `Unlocked ${gained.map((item) => item.name).join(' and ')}. ` : '';
  $('unlock').hidden = !news && !next;
  $('unlock-text').textContent = news + (next ? `${number.format(next.unlock - save.lifetime)} points until ${next.name}.` : '');
  $('unlock-bar').hidden = !next;
  if (next) $('unlock-bar').value = save.lifetime / next.unlock;
  audio.setMood({ playing: false, over: false, overdrive: false });
  $('tip').classList.remove('on');
  $('post').hidden = !recording.ticket;
  $('unranked').hidden = Boolean(recording.ticket);
  $('name').value = save.name;
  $('post-note').textContent = 'Your nickname and score will be public.';
  show('over');
  // A last frantic click or Space must not skip the result.
  $('again').disabled = true;
  setTimeout(() => {
    $('again').disabled = false;
    if (screen === 'over' && document.activeElement !== $('name')) $('again').focus();
  }, 500);
}

// ---------- global top list ----------

async function openTop() {
  $('top-note').textContent = 'Loading';
  $('top-list').replaceChildren();
  show('top');
  try {
    const top = await loadTop();
    drawTop($('top-list'), top);
    $('top-note').textContent = top.length ? '' : 'No scores yet. The first place is free.';
  } catch (error) {
    $('top-note').textContent = error.message;
  }
}

async function postScore(e) {
  e.preventDefault();
  const name = cleanName($('name').value);
  if (!name) {
    $('post-note').textContent = 'Use 1 to 16 letters, digits or spaces.';
    return;
  }
  save.name = name;
  storeSave();
  const button = $('post').querySelector('button');
  const posted = recording;
  button.disabled = true;
  $('post-note').textContent = 'Checking your game';
  try {
    const result = await postGame(posted, name, save.player);
    // The player may have started a new game while waiting.
    if (screen !== 'over' || recording !== posted) return;
    drawTop($('top-list'), result.top, result.rank);
    $('top-note').textContent = result.score > result.posted
      ? `Your best, ${number.format(result.score)}, is still number ${result.rank} in the world.`
      : `You are number ${result.rank} in the world.`;
    $('post').hidden = true;
    show('top');
    $('top-play').focus();
  } catch (error) {
    if (recording === posted) $('post-note').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

// ---------- HUD ----------

let hudCache = {};
function setOnce(key, value, apply) {
  if (hudCache[key] === value) return;
  hudCache[key] = value;
  apply(value);
}

const DANGER_FROM = 11; // Rows of stack that trigger the warning, about 10 seconds before a typical loss.
let danger = false;
let alarmIn = 0;
function updateDanger(dt) {
  const height = stackHeight(game);
  if (height >= DANGER_FROM) danger = true;
  else if (height < DANGER_FROM - 1) danger = false;
  if (game.over) danger = false;
  setOnce('danger', danger, (on) => {
    document.body.classList.toggle('danger', on);
    alarmIn = 0;
  });
  if (!danger) return;
  alarmIn -= dt;
  if (alarmIn > 0) return;
  audio.onEvent({ type: 'danger' });
  alarmIn = height >= DANGER_FROM + 2 ? 1.5 : 3;
}

let shownScore = 0;
function updateHud(dt) {
  shownScore = game.score < shownScore ? game.score : shownScore + (game.score - shownScore) * (1 - Math.exp(-14 * dt));
  setOnce('score', number.format(Math.round(shownScore)), (text) => { $('score').textContent = text; });
  setOnce('best', save.best, (best) => { $('best').textContent = best ? `Best ${number.format(best)}` : ''; });
  setOnce('level', game.level, (level) => {
    $('level').textContent = level;
    audio.setMood({ level });
  });
  setOnce('rows', game.rows, (rows) => { $('rows').textContent = `${rows} ${rows === 1 ? 'row' : 'rows'}`; });
  setOnce('pressure', Math.floor(pressure(game)), (value) => audio.setMood({ pressure: value }));
  setOnce('held', game.held, (type) => drawPiece($('held'), type));
  setOnce('holdUsed', game.holdUsed, (used) => $('hold').classList.toggle('used', used));
  setOnce('overdrive', game.overdrive > 0, (on) => document.body.classList.toggle('overdrive', on));
  setOnce('next', game.queue.slice(0, 3).join(), () => {
    $('next').replaceChildren(...game.queue.slice(0, 3).map((type) => {
      const svg = document.createElementNS(SVG, 'svg');
      drawPiece(svg, type);
      return svg;
    }));
  });
  updatePowers();
  updateDanger(dt);
}

const POWER_NAMES = { wide: 'Wide paddle', fire: 'Fireball', magnet: 'Magnet', slow: 'Slow ball' };
function updatePowers() {
  const active = Object.keys(POWER_NAMES).filter((name) => game.power[name] > 0);
  const names = active.map((name) => POWER_NAMES[name]);
  if (game.overdrive > 0) names.unshift('Overdrive');
  if (game.bombs) names.push(game.bombs > 1 ? `Bomb piece x${game.bombs}` : 'Bomb piece');
  setOnce('powers', names.join(), () => {
    $('powers').replaceChildren(...names.map((name) => {
      const item = document.createElement('li');
      item.textContent = name;
      if (!name.startsWith('Bomb')) item.append(document.createElement('i'));
      return item;
    }));
  });
  const shares = active.map((name) => game.power[name] / POWER_SECONDS[name]);
  if (game.overdrive > 0) shares.unshift(game.overdrive / OVERDRIVE_SECONDS);
  $('powers').querySelectorAll('i').forEach((bar, i) => { bar.style.transform = `scaleX(${shares[i].toFixed(3)})`; });
}

function callout(text, x, y, size = 1.6) {
  const at = view.toScreen(x, y);
  const node = document.createElement('span');
  node.textContent = text;
  node.style.cssText = `left:${at.x}px;top:${at.y}px;font-size:${size}rem`;
  node.addEventListener('animationend', () => node.remove());
  $('callouts').append(node);
}

const lessons = new Set();
let tipTimer = 0;
function teach(id, text) {
  if (save.games >= 3 || lessons.has(id) || screen !== 'play') return;
  lessons.add(id);
  $('tip').textContent = text;
  $('tip').classList.add('on');
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => $('tip').classList.remove('on'), 5200);
}

// ---------- reactions to game events ----------

const POWER_CALLS = {
  multi: 'Triple ball', fire: 'Fireball', wide: 'Wide paddle', magnet: 'Magnet', slow: 'Slow ball', bomb: 'Bomb piece loaded',
};

let lastSmashCall = 0;
const reactions = {
  detonate(e) {
    if (e.size >= 20) callout(`Chain ${e.size}`, 6, 0.6, Math.min(4.6, 1.8 + e.size * 0.035));
    else if (e.rows.length > 1) callout(`${e.rows.length} rows`, 6, 0.6, 2.4);
    if (reducedMotion) return;
    freeze = 0.045;
    if (e.size >= 24) slowMotion = Math.min(0.9, 0.35 + e.size * 0.008);
  },
  smash(e) {
    if (performance.now() - lastSmashCall > 4000) callout('Smash', e.x, e.y, 1.3);
    lastSmashCall = performance.now();
    if (!reducedMotion) freeze = 0.05;
  },
  loose(e) { if (e.bricks.length >= 3) callout(`Cut loose ${e.bricks.length}`, e.bricks[0].x, e.bricks[0].y, 1.7); },
  power(e) { callout(POWER_CALLS[e.power], e.x, e.y - 2, 1.5); },
  overdrive() {
    callout('Overdrive', 6, 11, 4);
    audio.setMood({ overdrive: true });
  },
  overdriveEnd() { audio.setMood({ overdrive: false }); },
  level(e) { callout(`Level ${e.level}`, 6, 13, 3); },
  prime() { teach('prime', 'First hit primes a brick. A second hit shatters it.'); },
  lock() { if (lessons.has('prime')) teach('row', 'Finish a row to detonate it. Primed bricks blow up their neighbours too.'); },
  ballLost() { teach('lost', 'Dropping the ball brings the ceiling down.'); },
  over() {
    overTimer = 1.7;
    audio.setMood({ over: true });
  },
};

function drainEvents() {
  for (const event of game.events.splice(0)) {
    view.onEvent(event);
    if (isDemo()) continue;
    audio.onEvent(event);
    reactions[event.type]?.(event);
  }
}

// ---------- input ----------

// Title music plays at once where the browser allows it. Most wait for the first click or key press.
function wakeAudio() {
  if (screen !== 'paused') audio.start();
}
wakeAudio();
addEventListener('click', wakeAudio);
addEventListener('keydown', wakeAudio);

const playing = () => screen === 'play' && !game.over;
const actions = {
  launch: () => playing() && act(recording, 'launch'),
  right: () => playing() && act(recording, 'rotate', 1),
  left: () => playing() && act(recording, 'rotate', -1),
  hold: () => playing() && act(recording, 'hold'),
};
const KEYS = {
  Space: 'launch', ArrowUp: 'right', KeyW: 'right', KeyX: 'right', KeyZ: 'left', KeyC: 'hold', ShiftLeft: 'hold', ShiftRight: 'hold',
};

const MOVES = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 };

function updateDirection() {
  const left = keysDown.has('ArrowLeft') || keysDown.has('KeyA');
  const right = keysDown.has('ArrowRight') || keysDown.has('KeyD');
  const dir = Number(right) - Number(left);
  if (dir !== game.input.dir) act(recording, 'turn', dir);
}

function toggleMute() {
  save.muted = !save.muted;
  audio.setMuted(save.muted);
  $('mute').textContent = save.muted ? 'Unmute' : 'Mute';
  storeSave();
}

addEventListener('keydown', (e) => {
  if (e.target === $('name')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
  if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
    if (screen === 'paused') resume();
    else pause();
  }
  if (e.code === 'KeyR' && screen === 'over' && !$('again').disabled) startGame();
  if (screen !== 'play') return;
  keysDown.add(e.code);
  updateDirection();
  if (KEYS[e.code] || e.code.startsWith('Arrow')) e.preventDefault();
  if (!e.repeat && KEYS[e.code]) actions[KEYS[e.code]]();
  if (!e.repeat && MOVES[e.code] && playing()) act(recording, 'nudge', MOVES[e.code]);
});
addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  if (screen === 'play') updateDirection();
});

const canvas = $('view');
let gesture = null;

canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'play') return;
  if (e.pointerType === 'touch') {
    if (gesture) return;
    canvas.setPointerCapture(e.pointerId);
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, time: e.timeStamp, launched: false };
    return;
  }
  if (e.button === 0) actions.launch();
  if (e.button === 1) { e.preventDefault(); actions.hold(); }
  if (e.button === 2) actions.right();
});

addEventListener('pointermove', (e) => {
  if (screen !== 'play') return;
  if (e.pointerType !== 'touch') {
    if (!game.input.dir) act(recording, 'aim', view.boardX(e.clientX / innerWidth));
    return;
  }
  if (gesture?.id !== e.pointerId) return;
  // Relative dragging, a little faster than the finger, so the hand never has to cover the paddle.
  const from = game.input.x ?? game.paddle.x;
  const half = game.paddle.width / 2;
  const wanted = from + (e.clientX - gesture.x) * view.boardUnitsPerPixel() * 1.35;
  act(recording, 'aim', Math.min(12 - half, Math.max(half, wanted)));
  gesture.x = e.clientX;
  const rise = gesture.startY - e.clientY;
  const elapsed = Math.max(1, e.timeStamp - gesture.time);
  if (!gesture.launched && rise > 45 && rise / elapsed > 0.45 && rise > Math.abs(e.clientX - gesture.startX) * 1.3) {
    gesture.launched = true;
    actions.launch();
  }
  // A finger that rests restarts the flick measurement, so you can drag, stop and then flick.
  if (elapsed > 160) Object.assign(gesture, { startX: e.clientX, startY: e.clientY, time: e.timeStamp, dragged: true, launched: false });
});

function endGesture(e) {
  if (gesture?.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);
  if (e.type === 'pointerup' && !gesture.launched && !gesture.dragged && moved < 12) actions.right();
  gesture = null;
}
addEventListener('pointerup', endGesture);
addEventListener('pointercancel', endGesture);
addEventListener('contextmenu', (e) => e.preventDefault());
let wheelRest = 0;
addEventListener('wheel', (e) => {
  if (screen !== 'play' || e.timeStamp < wheelRest || Math.abs(e.deltaY) < 4) return;
  // Trackpads send dozens of wheel events per swipe; count them as one turn.
  wheelRest = e.timeStamp + 170;
  if (e.deltaY > 0) actions.right();
  else actions.left();
}, { passive: true });

$('play').addEventListener('click', startGame);
$('again').addEventListener('click', startGame);
$('home').addEventListener('click', openTitle);
$('post').addEventListener('submit', postScore);
$('open-top').addEventListener('click', openTop);
$('top-play').addEventListener('click', startGame);
$('top-home').addEventListener('click', openTitle);
$('quit').addEventListener('click', () => { audio.resume(); openTitle(); });
$('resume').addEventListener('click', resume);
$('pause').addEventListener('click', pause);
$('mute').addEventListener('click', (e) => { toggleMute(); e.currentTarget.blur(); });
$('hold').addEventListener('click', (e) => { actions.hold(); e.currentTarget.blur(); });
addEventListener('blur', () => { keysDown.clear(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- loop ----------

function layout() {
  view.resize();
  const { left, right } = view.boardEdges();
  document.documentElement.style.setProperty('--left', `${left}px`);
  document.documentElement.style.setProperty('--right', `${right}px`);
}

// Steps quality down when frames are consistently slow. It never steps up, so it cannot flicker between tiers.
const frameTimes = [];
function watchPerformance(milliseconds) {
  if (params.has('q') || milliseconds > 120) return;
  frameTimes.push(milliseconds);
  if (frameTimes.length < 100) return;
  const typical = frameTimes.sort((a, b) => a - b)[60];
  frameTimes.length = 0;
  if (typical > 20 && view.tier > 0) view.setTier(view.tier - 1);
}

function timeScale(dt) {
  if (freeze > 0) {
    freeze -= dt;
    return 0.02;
  }
  if (game.over) return 0.6;
  if (slowMotion > 0) {
    slowMotion -= dt;
    return 0.35;
  }
  return 1;
}

function frame(now) {
  const elapsed = now - lastFrame;
  lastFrame = now;
  if (screen === 'paused') {
    frameTimes.length = 0;
    return;
  }
  watchPerformance(elapsed);
  const dt = Math.min(0.05, elapsed / 1000);
  const scaled = dt * timeScale(dt);
  accumulator += scaled;
  while (accumulator >= STEP) {
    accumulator -= STEP;
    if (isDemo()) stepBot(bot, game, STEP);
    step(game);
  }
  drainEvents();
  if (game.over && isDemo()) {
    game = createGame(Date.now());
    view.reset();
  }
  if (game.over && screen === 'play') {
    overTimer -= dt;
    if (overTimer <= 0) finishGame();
  }
  view.update(game, scaled, accumulator);
  if (screen === 'play') updateHud(dt);
}

async function boot() {
  prepareTicket();
  const requested = Number.parseInt(params.get('q'), 10);
  const tier = requested >= 0 && requested <= 2 ? requested : (touch ? 1 : 2);
  view = await createView(canvas, { reducedMotion, forceWebGL: params.has('webgl'), tier });
  audio.setMuted(save.muted);
  $('mute').textContent = save.muted ? 'Unmute' : 'Mute';
  addEventListener('resize', layout);
  layout();
  openTitle();
  await view.warmUp(game);
  view.renderer.setAnimationLoop(frame);
  if (import.meta.env.DEV) window.tetrinoid = { get game() { return game; }, get recording() { return recording; }, act, view, stepBot, createBot };
}

boot().catch((error) => {
  console.error(error);
  $('failure').hidden = false;
  $('failure').textContent = 'Tetrinoid needs WebGPU or WebGL 2. Update your browser or turn on hardware acceleration, then reload.';
});
