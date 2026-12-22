// All game rules. Pure state, no rendering. x grows right, y grows DOWN from the ceiling (y = 0).
// A brick in row r, column c fills [c, c + 1] x [r, r + 1].

export const COLS = 12;
export const ROWS = 20;
export const DANGER_ROW = 15;
export const PADDLE_Y = 20.5;
export const FLOOR_Y = 22.5;
export const BALL_RADIUS = 0.32;
export const STEP = 1 / 120;
export const GARBAGE = 7;
export const ROWS_PER_LEVEL = 8;
export const OVERDRIVE_SECONDS = 10;
export const POWER_SECONDS = { wide: 15, fire: 7, magnet: 12, slow: 8 };
export const POWERS = ['multi', 'fire', 'wide', 'magnet', 'slow', 'bomb'];

const PIECE_SPEED = 60;
const CHAIN_DELAY = 0.055;
const SMASH_SECONDS = 1.1;
const SERVE_SECONDS = 0.9;
const MAX_BALLS = 5;
const BALL_HALF = BALL_RADIUS * 0.85;
const MIN_LEAN = 0.27;

const SHAPES = [
  [[0, 0], [0, 1], [0, 2], [0, 3]], // I
  [[0, 0], [0, 1], [1, 0], [1, 1]], // O
  [[0, 1], [1, 0], [1, 1], [1, 2]], // T
  [[0, 1], [0, 2], [1, 0], [1, 1]], // S
  [[0, 0], [0, 1], [1, 1], [1, 2]], // Z
  [[0, 0], [1, 0], [1, 1], [1, 2]], // J
  [[0, 2], [1, 0], [1, 1], [1, 2]], // L
];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// The server replays every posted game, so the rules must give identical numbers in all browsers.
// Math.sin, cos, hypot and ** may differ in the last decimals between engines. Only + - * / and sqrt may not.
const length = (x, y) => Math.sqrt(x * x + y * y);
// Taylor series, accurate for the angles used here (below 1.1 radians).
function sine(x) {
  const q = x * x;
  return x * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110 * (1 - q / 156))))));
}
function cosine(x) {
  const q = x * x;
  return 1 - q / 2 * (1 - q / 12 * (1 - q / 30 * (1 - q / 56 * (1 - q / 90 * (1 - q / 132)))));
}
// base ** exponent, with straight lines between whole exponents.
function decay(base, exponent) {
  let value = 1;
  let rest = exponent;
  for (; rest >= 1; rest--) value *= base;
  return value * (1 - rest * (1 - base));
}

// mulberry32: the generator's whole state is one integer, kept on the game state.
function random(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createGame(seed = 1) {
  const s = {
    rng: seed | 0,
    time: 0,
    steps: 0,
    over: false,
    score: 0,
    rows: 0,
    level: 1,
    combo: 0,
    bestChain: 0,
    grid: Array.from({ length: ROWS }, () => Array(COLS).fill(null)),
    nextId: 1,
    bag: [],
    queue: [],
    piece: null,
    held: null,
    holdUsed: false,
    fuse: 0,
    flight: null,
    blast: null,
    paddle: { x: COLS / 2, width: 3.2, vx: 0 },
    balls: [],
    capsules: [],
    power: { wide: 0, fire: 0, magnet: 0, slow: 0 },
    bombs: 0,
    meter: 0,
    overdrive: 0,
    pushTimer: 0,
    pendingRows: 0,
    gap: Math.floor(COLS / 2) - 1,
    gapRowsLeft: 4,
    input: { x: null, dir: 0, held: 0 },
    events: [],
  };
  while (s.queue.length < 4) s.queue.push(drawType(s));
  takeNextPiece(s);
  for (let i = 0; i < 4; i++) insertRow(s);
  s.pushTimer = pushInterval(s);
  serve(s);
  s.events.length = 0;
  return s;
}

const emit = (s, type, data = {}) => s.events.push({ type, ...data });

// Difficulty follows level, plus slow time creep so no equilibrium lasts forever.
export const pressure = (s) => s.level + s.time / 28;
export const fuseSeconds = (s) => Math.max(3, 12.5 * decay(0.95, pressure(s)));
export const pushInterval = (s) => Math.max(1.3, 16 * decay(0.925, pressure(s)));
const ballSpeed = (s) => Math.min(24, 10.5 + 0.5 * pressure(s));

// ---------- pieces ----------

function drawType(s) {
  if (!s.bag.length) {
    s.bag = [0, 1, 2, 3, 4, 5, 6];
    for (let i = 6; i > 0; i--) {
      const j = Math.floor(random(s) * (i + 1));
      [s.bag[i], s.bag[j]] = [s.bag[j], s.bag[i]];
    }
  }
  return s.bag.pop();
}

export function makePiece(type) {
  return measure(type, SHAPES[type].map((cell) => [...cell]));
}

function measure(type, cells) {
  return {
    type,
    cells,
    height: 1 + Math.max(...cells.map(([r]) => r)),
    width: 1 + Math.max(...cells.map(([, c]) => c)),
  };
}

export function rotated(piece, dir = 1) {
  const turn = dir > 0
    ? ([r, c]) => [c, piece.height - 1 - r]
    : ([r, c]) => [piece.width - 1 - c, r];
  return measure(piece.type, piece.cells.map(turn));
}

function takeNextPiece(s) {
  s.piece = makePiece(s.queue.shift());
  s.queue.push(drawType(s));
  s.holdUsed = false;
  s.fuse = fuseSeconds(s);
}

// The paddle stops at the walls, so its travel is stretched over every column the piece can use.
export function pieceColumn(s, piece = s.piece) {
  const half = s.paddle.width / 2;
  const travel = (s.paddle.x - half) / (COLS - 2 * half);
  return clamp(Math.round(travel * (COLS - piece.width)), 0, COLS - piece.width);
}

export function paddleXForColumn(s, piece, col) {
  const half = s.paddle.width / 2;
  return half + (col / (COLS - piece.width)) * (COLS - 2 * half);
}

// One key press moves the piece exactly one column. Holding the key longer than GLIDE_DELAY makes the paddle glide.
const GLIDE_DELAY = 0.14;
export function nudge(s, dir) {
  s.input.x = paddleXForColumn(s, s.piece, clamp(pieceColumn(s) + dir, 0, COLS - s.piece.width));
  s.input.held = 0;
}

export const startRow = (piece) => 20 - piece.height;

function fits(s, piece, row, col) {
  return piece.cells.every(([r, c]) => {
    if (row + r < 0) return false;
    return row + r >= ROWS || !s.grid[row + r][col + c];
  });
}

export function landingRow(s, piece = s.piece, col = pieceColumn(s, piece)) {
  let row = startRow(piece);
  while (fits(s, piece, row - 1, col)) row--;
  return row;
}

export function rotate(s, dir = 1) {
  if (s.over) return;
  s.piece = rotated(s.piece, dir);
  emit(s, 'rotate');
}

export function hold(s) {
  if (s.over || s.holdUsed) return;
  const previous = s.held;
  s.held = s.piece.type;
  if (previous === null) {
    takeNextPiece(s);
  } else {
    s.piece = makePiece(previous);
    s.fuse = fuseSeconds(s);
  }
  s.holdUsed = true;
  emit(s, 'hold');
}

export function launch(s) {
  if (s.over || s.flight || s.blast) return false;
  const bomb = s.bombs > 0;
  if (bomb) s.bombs--;
  const row = startRow(s.piece);
  s.flight = { piece: s.piece, col: pieceColumn(s), row, y: row, bomb };
  emit(s, 'launch', { x: s.flight.col + s.piece.width / 2, y: row, piece: s.piece.type });
  takeNextPiece(s);
  return true;
}

function stepFlight(s) {
  const flight = s.flight;
  flight.y -= PIECE_SPEED * STEP;
  while (flight.y < flight.row) {
    if (!fits(s, flight.piece, flight.row - 1, flight.col)) {
      lockPiece(s);
      return;
    }
    flight.row--;
  }
  for (const ball of s.balls) {
    if (ball.stuck > 0 || ball.smash > 0) continue;
    const struck = flight.piece.cells.some(([r, c]) =>
      Math.abs(ball.x - (flight.col + c + 0.5)) < 0.5 + BALL_RADIUS &&
      Math.abs(ball.y - (flight.y + r + 0.5)) < 0.8 + BALL_RADIUS);
    if (!struck) continue;
    ball.smash = SMASH_SECONDS;
    ball.vx *= 0.35;
    ball.vy = -Math.abs(ball.vy) - 6;
    addScore(s, 150);
    addMeter(s, 10);
    emit(s, 'smash', { x: ball.x, y: ball.y });
  }
}

function lockPiece(s) {
  const { piece, col, row, bomb } = s.flight;
  s.flight = null;
  const cells = piece.cells.map(([r, c]) => [row + r, col + c]);
  for (const [r, c] of cells) s.grid[r][c] = makeBrick(s, piece.type);
  addScore(s, 10);
  emit(s, 'lock', { cells, piece: piece.type, x: col + piece.width / 2, y: row + piece.height / 2 });

  const fullRows = [];
  for (let r = 0; r < ROWS; r++) if (s.grid[r].every(Boolean)) fullRows.push(r);
  if (fullRows.length || bomb) {
    startBlast(s, fullRows, bomb ? cells : []);
    return;
  }
  // A piece can lock against bricks that hang from nothing only if those were already cut loose.
  dropLooseBricks(s);
  checkOver(s);
}

function makeBrick(s, type) {
  return { id: s.nextId++, type, primed: false, doomed: false };
}

// ---------- detonation ----------

function startBlast(s, fullRows, bombCells) {
  const depths = new Map();
  const queue = [];
  const add = (r, c, depth) => {
    const brick = s.grid[r]?.[c];
    if (!brick || brick.doomed) return;
    brick.doomed = true;
    depths.set(brick, depth);
    queue.push({ r, c, brick, depth });
  };
  const centre = s.paddle.x;
  for (const r of fullRows) {
    for (let c = 0; c < COLS; c++) add(r, c, Math.floor(Math.abs(c + 0.5 - centre) / 2));
  }
  for (const [r, c] of bombCells) {
    if (s.grid[r][c]) s.grid[r][c].primed = true;
    add(r, c, 0);
  }
  const fromRows = queue.length;
  for (let i = 0; i < queue.length; i++) {
    const { r, c, brick, depth } = queue[i];
    if (!brick.primed) continue;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) add(r + dr, c + dc, depth + 1);
    }
  }
  queue.sort((a, b) => a.depth - b.depth);
  const size = queue.length;
  s.blast = { queue, fullRows, time: 0, size, index: 0 };
  s.rows += fullRows.length;
  s.bestChain = Math.max(s.bestChain, size);
  addScore(s, 100 * fullRows.length * fullRows.length * s.level);
  addMeter(s, 8 * fullRows.length + (size - fromRows) * 1.5);
  emit(s, 'detonate', { rows: fullRows, size, chained: size - fromRows, bomb: bombCells.length > 0 });
}

function stepBlast(s) {
  const blast = s.blast;
  blast.time += STEP;
  while (blast.index < blast.queue.length && blast.queue[blast.index].depth * CHAIN_DELAY <= blast.time) {
    const { r, c, brick, depth } = blast.queue[blast.index++];
    s.grid[r][c] = null;
    addScore(s, 10 + 5 * depth);
    emit(s, 'burst', { x: c + 0.5, y: r + 0.5, brick, depth });
  }
  if (blast.index < blast.queue.length) return;

  s.blast = null;
  for (const r of blast.fullRows) {
    s.grid.splice(r, 1);
    s.grid.push(Array(COLS).fill(null));
    // Rows are handled top to bottom, so later rows have already moved up by one.
    blast.fullRows.forEach((other, i) => { if (other > r) blast.fullRows[i]--; });
  }
  if (blast.size >= 20) dropCapsule(s, COLS / 2, 6);
  dropLooseBricks(s);
  levelUp(s);
  checkOver(s);
}

function levelUp(s) {
  const level = 1 + Math.floor(s.rows / ROWS_PER_LEVEL);
  if (level === s.level) return;
  s.level = level;
  emit(s, 'level', { level });
}

// Bricks with no path to the ceiling fall away.
function dropLooseBricks(s) {
  if (s.blast) return;
  const anchored = new Set();
  const stack = [];
  const visit = (r, c) => {
    const brick = s.grid[r]?.[c];
    if (!brick || anchored.has(brick)) return;
    anchored.add(brick);
    stack.push([r, c]);
  };
  for (let c = 0; c < COLS; c++) visit(0, c);
  while (stack.length) {
    const [r, c] = stack.pop();
    visit(r - 1, c);
    visit(r + 1, c);
    visit(r, c - 1);
    visit(r, c + 1);
  }
  const loose = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const brick = s.grid[r][c];
      if (!brick || anchored.has(brick)) continue;
      loose.push({ x: c + 0.5, y: r + 0.5, brick });
      s.grid[r][c] = null;
    }
  }
  if (!loose.length) return;
  addScore(s, 30 * loose.length);
  addMeter(s, loose.length);
  emit(s, 'loose', { bricks: loose });
}

// ---------- stack pressure ----------

export function stackHeight(s) {
  for (let r = ROWS - 1; r >= 0; r--) if (s.grid[r].some(Boolean)) return r + 1;
  return 0;
}

function insertRow(s) {
  if (--s.gapRowsLeft < 0) {
    s.gapRowsLeft = 2 + Math.floor(random(s) * 3);
    s.gap = Math.floor(random(s) * (COLS - 1));
  }
  const row = Array.from({ length: COLS }, (_, c) =>
    (c === s.gap || c === s.gap + 1 ? null : makeBrick(s, GARBAGE)));
  // Sprinkle a few pre-primed bricks so early chains are possible.
  for (const brick of row) if (brick && random(s) < 0.08) brick.primed = true;
  s.grid.unshift(row);
  s.grid.pop();
}

function stepPressure(s) {
  if (s.flight || s.blast) return;
  const nearlyEmpty = stackHeight(s) < 5;
  s.pushTimer -= STEP * (nearlyEmpty ? 6 : 1);
  if (s.pushTimer <= 0) {
    s.pendingRows++;
    s.pushTimer = pushInterval(s);
  }
  if (!s.pendingRows) return;
  const count = s.pendingRows;
  s.pendingRows = 0;
  for (let i = 0; i < count; i++) insertRow(s);
  emit(s, 'push', { count });
  dropLooseBricks(s);
  checkOver(s);
}

function checkOver(s) {
  if (s.over || s.blast || stackHeight(s) <= DANGER_ROW) return;
  s.over = true;
  emit(s, 'over');
}

// ---------- balls ----------

function makeBall(s, x, y, vx, vy, stuck = 0) {
  return { id: s.nextId++, x, y, vx, vy, stuck, smash: 0, ghost: false };
}

function serve(s) {
  const lean = (random(s) - 0.5) * 6;
  s.balls.push(makeBall(s, s.paddle.x, PADDLE_Y - 0.6, lean, -10, SERVE_SECONDS));
  s.combo = 0;
  emit(s, 'serve');
}

function brickAt(s, x, y) {
  const r = Math.floor(y);
  const c = Math.floor(x);
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  const brick = s.grid[r][c];
  return brick && !brick.doomed ? { r, c, brick } : null;
}

function touching(s, x, y) {
  const hits = [];
  for (const dx of [-BALL_HALF, BALL_HALF]) {
    for (const dy of [-BALL_HALF, BALL_HALF]) {
      const hit = brickAt(s, x + dx, y + dy);
      if (hit && !hits.some((other) => other.brick === hit.brick)) hits.push(hit);
    }
  }
  return hits;
}

function stepBall(s, ball) {
  if (ball.stuck > 0) {
    ball.stuck -= STEP;
    ball.x = s.paddle.x;
    ball.y = PADDLE_Y - 0.6;
    if (ball.stuck <= 0) emit(s, 'release', { x: ball.x, y: ball.y });
    return;
  }
  ball.smash = Math.max(0, ball.smash - STEP);
  if (s.power.magnet > 0 && ball.vy > 0 && ball.y > 11) {
    const timeLeft = Math.max(0.15, (PADDLE_Y - ball.y) / ball.vy);
    ball.vx += ((s.paddle.x - ball.x) / timeLeft - ball.vx) * 4 * STEP;
  }
  normaliseSpeed(s, ball);

  const piercing = ball.smash > 0 || s.power.fire > 0;
  // When a brick appears on top of the ball it passes through until it is free, so it can never get stuck.
  const embedded = touching(s, ball.x, ball.y);
  ball.ghost = embedded.length > 0;
  if (piercing) {
    for (const hit of embedded) pierce(s, ball, hit);
  }
  moveAxis(s, ball, 'x', piercing || ball.ghost);
  moveAxis(s, ball, 'y', piercing || ball.ghost);
  bounceOffWalls(s, ball);
  bounceOffPaddle(s, ball);
}

function normaliseSpeed(s, ball) {
  let speed = ballSpeed(s);
  if (s.power.slow > 0) speed *= 0.6;
  if (ball.smash > 0) speed *= 1.7;
  const minVertical = speed * 0.28;
  if (Math.abs(ball.vy) < minVertical) ball.vy = ball.vy < 0 ? -minVertical : minVertical;
  const scale = speed / length(ball.vx, ball.vy);
  ball.vx *= scale;
  ball.vy *= scale;
}

function moveAxis(s, ball, axis, passThrough) {
  const velocity = axis === 'x' ? 'vx' : 'vy';
  const before = ball[axis];
  ball[axis] += ball[velocity] * STEP;
  if (passThrough) return;
  const hits = touching(s, ball.x, ball.y);
  if (!hits.length) return;
  ball[axis] = before;
  ball[velocity] *= -1;
  const centre = axis === 'x' ? 'y' : 'x';
  const distance = ({ r, c }) => Math.abs((axis === 'x' ? r : c) + 0.5 - ball[centre]);
  hits.sort((a, b) => distance(a) - distance(b));
  strike(s, ball, hits[0]);
}

function strike(s, ball, hit) {
  if (hit.brick.primed) shatter(s, ball, hit);
  else prime(s, ball, hit);
}

function pierce(s, ball, hit) {
  // Smash only primes, so a well timed smash sets up a chain instead of wrecking the stack.
  if (ball.smash > 0) {
    if (!hit.brick.primed) prime(s, ball, hit);
    return;
  }
  shatter(s, ball, hit);
}

function prime(s, ball, { r, c, brick }) {
  brick.primed = true;
  s.combo++;
  addScore(s, 5 * s.combo);
  addMeter(s, 0.5);
  emit(s, 'prime', { x: c + 0.5, y: r + 0.5, brick, combo: s.combo, smash: ball.smash > 0 });
}

function shatter(s, ball, { r, c, brick }) {
  s.grid[r][c] = null;
  s.combo++;
  addScore(s, 10 * s.combo);
  addMeter(s, 1);
  emit(s, 'shatter', { x: c + 0.5, y: r + 0.5, brick, combo: s.combo, vx: ball.vx, vy: ball.vy });
  if (s.capsules.length < 2 && random(s) < 0.05) dropCapsule(s, c + 0.5, r + 0.5);
  dropLooseBricks(s);
}

function bounceOffWalls(s, ball) {
  const hitLeft = ball.x < BALL_RADIUS && ball.vx < 0;
  const hitRight = ball.x > COLS - BALL_RADIUS && ball.vx > 0;
  if (hitLeft || hitRight) {
    ball.x = clamp(ball.x, BALL_RADIUS, COLS - BALL_RADIUS);
    ball.vx *= -1;
    emit(s, 'wall', { x: hitLeft ? 0 : COLS, y: ball.y });
  }
  if (ball.y < BALL_RADIUS && ball.vy < 0) {
    ball.y = BALL_RADIUS;
    ball.vy *= -1;
    emit(s, 'wall', { x: ball.x, y: 0 });
  }
}

function bounceOffPaddle(s, ball) {
  const reach = s.paddle.width / 2 + BALL_RADIUS;
  const offset = (ball.x - s.paddle.x) / reach;
  const atPaddle = ball.y > PADDLE_Y - 0.25 - BALL_RADIUS && ball.y < PADDLE_Y + 0.5;
  if (ball.vy <= 0 || !atPaddle || Math.abs(offset) > 1) return;
  let angle = offset * 1.05;
  // A dead centre hit would send the ball up and down the same column forever, so it keeps some sideways motion.
  if (Math.abs(angle) < MIN_LEAN) angle = MIN_LEAN * (Math.sign(ball.vx) || 1);
  const speed = length(ball.vx, ball.vy);
  ball.vx = sine(angle) * speed;
  ball.vy = -cosine(angle) * speed;
  ball.y = PADDLE_Y - 0.25 - BALL_RADIUS;
  emit(s, 'paddle', { x: ball.x, y: ball.y, combo: s.combo });
  s.combo = 0;
}

// ---------- power-ups ----------

function dropCapsule(s, x, y) {
  const power = POWERS[Math.floor(random(s) * POWERS.length)];
  s.capsules.push({ id: s.nextId++, x, y, power });
}

export function applyPower(s, power) {
  if (power === 'multi') {
    const sources = s.balls.filter((ball) => ball.stuck <= 0);
    for (const ball of sources) {
      for (const turn of [-0.45, 0.45]) {
        if (s.balls.length >= MAX_BALLS) break;
        const vx = ball.vx * cosine(turn) - ball.vy * sine(turn);
        const vy = ball.vx * sine(turn) + ball.vy * cosine(turn);
        s.balls.push(makeBall(s, ball.x, ball.y, vx, vy));
      }
    }
  } else if (power === 'bomb') {
    s.bombs++;
  } else {
    s.power[power] = POWER_SECONDS[power];
  }
}

function stepCapsules(s) {
  s.capsules = s.capsules.filter((capsule) => {
    capsule.y += 5.5 * STEP;
    const caught = Math.abs(capsule.y - PADDLE_Y) < 0.5 &&
      Math.abs(capsule.x - s.paddle.x) < s.paddle.width / 2 + 0.4;
    if (caught) {
      applyPower(s, capsule.power);
      addScore(s, 50);
      emit(s, 'power', { power: capsule.power, x: capsule.x, y: capsule.y });
      return false;
    }
    return capsule.y < FLOOR_Y;
  });
}

// ---------- scoring ----------

function addScore(s, points) {
  s.score += Math.round(points) * (s.overdrive > 0 ? 2 : 1);
}

function addMeter(s, amount) {
  if (s.overdrive > 0) return;
  s.meter += amount * 0.5;
  if (s.meter < 100) return;
  s.meter = 0;
  s.overdrive = OVERDRIVE_SECONDS;
  emit(s, 'overdrive');
}

// ---------- main step ----------

function stepPaddle(s) {
  const paddle = s.paddle;
  const targetWidth = s.power.wide > 0 ? 5 : 3.2;
  paddle.width += (targetWidth - paddle.width) * 8 * STEP;
  const half = paddle.width / 2;
  let target = paddle.x;
  s.input.held = s.input.dir ? s.input.held + STEP : 0;
  if (s.input.held > GLIDE_DELAY) {
    s.input.x = null;
    target = paddle.x + s.input.dir * 17 * STEP;
  } else if (s.input.x !== null) {
    target = s.input.x;
  }
  target = clamp(target, half, COLS - half);
  const move = clamp(target - paddle.x, -80 * STEP, 80 * STEP);
  paddle.x += move;
  paddle.vx = move / STEP;
}

export function step(s) {
  if (s.over) return;
  s.time += STEP;
  s.steps++;
  for (const name of Object.keys(s.power)) s.power[name] = Math.max(0, s.power[name] - STEP);
  if (s.overdrive > 0) {
    s.overdrive = Math.max(0, s.overdrive - STEP);
    if (s.overdrive === 0) emit(s, 'overdriveEnd');
  }

  stepPaddle(s);
  if (!s.flight && !s.blast) {
    s.fuse -= STEP;
    if (s.fuse <= 0) launch(s);
  }
  if (s.flight) stepFlight(s);
  if (s.blast) stepBlast(s);
  for (const ball of s.balls) stepBall(s, ball);
  s.balls = s.balls.filter((ball) => ball.y < FLOOR_Y);
  if (!s.balls.length && !s.over) {
    s.pendingRows++;
    emit(s, 'ballLost');
    serve(s);
  }
  stepCapsules(s);
  if (!s.over) stepPressure(s);
}
