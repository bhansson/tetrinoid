import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BALL_RADIUS, COLS, DANGER_ROW, FLOOR_Y, ROWS, STEP, applyPower, createGame, hold, landingRow, launch, makePiece, nudge,
  paddleXForColumn, pieceColumn, rotate, rotated, stackHeight, step,
} from '../src/sim.js';
import { createBot, stepBot } from '../src/bot.js';

const brick = (id, primed = false) => ({ id, type: 0, primed, doomed: false });

// An empty board with a parked ball and no pressure, so each test controls what happens.
function emptyGame() {
  const game = createGame(1);
  game.grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  game.pushTimer = 1e9;
  game.fuse = 1e9;
  game.balls[0].stuck = 1e9;
  return game;
}

function fillRow(game, row, { except = [], primed = [] } = {}) {
  for (let c = 0; c < COLS; c++) {
    if (!except.includes(c)) game.grid[row][c] = brick(1000 + row * COLS + c, primed.includes(c));
  }
}

function run(game, seconds) {
  const events = [];
  for (let i = 0; i < seconds / STEP; i++) {
    step(game);
    events.push(...game.events.splice(0));
  }
  return events;
}

function aim(game, col) {
  game.paddle.x = paddleXForColumn(game, game.piece, col);
  game.input.x = game.paddle.x;
}

test('every column is reachable for every piece and rotation', () => {
  const game = emptyGame();
  for (let type = 0; type < 7; type++) {
    let piece = makePiece(type);
    for (let turn = 0; turn < 4; turn++) {
      game.piece = piece;
      for (let col = 0; col <= COLS - piece.width; col++) {
        aim(game, col);
        assert.equal(pieceColumn(game), col);
      }
      piece = rotated(piece);
    }
    assert.deepEqual(piece.cells, makePiece(type).cells);
    assert.deepEqual(rotated(rotated(piece, 1), -1).cells, piece.cells);
  }
});

test('a launched piece rises and locks where the ghost says', () => {
  const game = emptyGame();
  fillRow(game, 0, { except: [0] });
  game.piece = makePiece(1);
  aim(game, 4);
  assert.equal(landingRow(game), 1);
  launch(game);
  const lock = run(game, 1).find((e) => e.type === 'lock');
  assert.deepEqual(lock.cells, [[1, 4], [1, 5], [2, 4], [2, 5]]);
});

test('the ball primes a brick first and shatters it second', () => {
  const game = emptyGame();
  game.grid[0][5] = brick(1);
  const ball = game.balls[0];
  Object.assign(ball, { stuck: 0, x: 5.5, y: 3, vx: 0, vy: -10 });
  assert.equal(run(game, 0.5).filter((e) => e.type === 'prime').length, 1);
  assert.ok(game.grid[0][5].primed);
  Object.assign(ball, { x: 5.5, y: 3, vx: 0, vy: -10 });
  assert.equal(run(game, 0.5).filter((e) => e.type === 'shatter').length, 1);
  assert.equal(game.grid[0][5], null);
});

test('a full row detonates, primed bricks chain, and rows move up', () => {
  const game = emptyGame();
  fillRow(game, 0, { except: [0], primed: [11] });
  game.grid[1][11] = brick(1, true);
  game.grid[2][11] = brick(2);
  game.grid[1][4] = brick(3);
  game.piece = rotated(makePiece(0));
  aim(game, 0);
  launch(game);
  const events = run(game, 2);
  const blast = events.find((e) => e.type === 'detonate');
  assert.deepEqual([blast.rows.length, blast.size, blast.chained], [1, 14, 2]);
  assert.equal(game.rows, 1);
  assert.equal(game.grid[0][4].id, 3, 'the unprimed neighbour survives and moves up');
  assert.equal(game.grid[0].filter(Boolean).length, 2);
  assert.equal(stackHeight(game), 3, 'the rest of the I piece stays');
});

test('two rows cleared at once both collapse', () => {
  const game = emptyGame();
  fillRow(game, 0, { except: [3, 4] });
  fillRow(game, 1, { except: [3, 4] });
  game.grid[2][8] = brick(7);
  game.piece = makePiece(1);
  aim(game, 3);
  launch(game);
  run(game, 2);
  assert.equal(game.rows, 2);
  assert.equal(game.grid[0][8].id, 7);
  assert.equal(stackHeight(game), 1);
});

test('bricks cut off from the ceiling fall', () => {
  const game = emptyGame();
  game.grid[0][5] = brick(1, true);
  game.grid[1][5] = brick(2);
  game.grid[1][6] = brick(3);
  Object.assign(game.balls[0], { stuck: 0, x: 4.2, y: 1.6, vx: 6, vy: -9 });
  const loose = run(game, 0.5).find((e) => e.type === 'loose');
  assert.equal(loose.bricks.length, 2);
  assert.equal(stackHeight(game), 0);
});

test('smash primes bricks without destroying them', () => {
  const game = emptyGame();
  for (let r = 0; r < 4; r++) fillRow(game, r);
  Object.assign(game.balls[0], { stuck: 0, smash: 0.5, x: 5.5, y: 6, vx: 0, vy: -12 });
  const events = run(game, 0.45);
  assert.ok(events.filter((e) => e.type === 'prime').length >= 4);
  assert.equal(events.filter((e) => e.type === 'shatter').length, 0);
});

test('a bomb piece blasts what it touches', () => {
  const game = emptyGame();
  fillRow(game, 0, { except: [0] });
  applyPower(game, 'bomb');
  game.piece = makePiece(1);
  aim(game, 5);
  launch(game);
  const blast = run(game, 2).find((e) => e.type === 'detonate');
  assert.equal(blast.size, 8, 'four bomb cells and the four bricks above them');
  assert.equal(game.bombs, 0);
});

test('losing the last ball adds one row on every level and serves again', () => {
  for (const level of [1, 3, 9]) {
    const game = emptyGame();
    game.level = level;
    fillRow(game, 0, { except: [0] });
    Object.assign(game.balls[0], { stuck: 0, x: 1, y: FLOOR_Y - 0.2, vx: 0, vy: 12 });
    run(game, 0.2);
    assert.equal(stackHeight(game), 2);
    assert.equal(game.balls.length, 1);
  }
});

test('crossing the danger line ends the game', () => {
  const game = emptyGame();
  for (let r = 0; r < DANGER_ROW; r++) game.grid[r][5] = brick(r + 1);
  game.pushTimer = 0;
  game.gap = 0;
  const events = run(game, 0.1);
  assert.ok(game.over);
  assert.equal(events.at(-1).type, 'over');
  assert.equal(launch(game), false);
});

test('hold swaps once per piece', () => {
  const game = emptyGame();
  const first = game.piece.type;
  hold(game);
  const second = game.piece.type;
  hold(game);
  assert.deepEqual([game.held, game.piece.type], [first, second]);
  launch(game);
  run(game, 0.5);
  hold(game);
  assert.equal(game.piece.type, first);
});

function playBot(seed, check) {
  const game = createGame(seed);
  const bot = createBot({ error: 0.8, reaction: 1 });
  while (!game.over && game.time < 240) {
    stepBot(bot, game, STEP);
    step(game);
    check?.(game);
    game.events.length = 0;
  }
  return game;
}

test('ball stays in bounds and never gets stuck in bricks during full games', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const ghostTime = new Map();
    playBot(seed, (game) => {
      for (const ball of game.balls) {
        assert.ok(Number.isFinite(ball.x + ball.y + ball.vx + ball.vy));
        assert.ok(ball.x >= BALL_RADIUS - 0.2 && ball.x <= COLS - BALL_RADIUS + 0.2);
        assert.ok(ball.y >= 0);
        const time = ball.ghost && !ball.smash ? (ghostTime.get(ball.id) ?? 0) + STEP : 0;
        ghostTime.set(ball.id, time);
        assert.ok(time < 4, `ball ghosting for ${time}s`);
      }
    });
  }
});

test('the same seed gives the same game', () => {
  const [a, b, c] = [playBot(5), playBot(5), playBot(6)];
  assert.deepEqual([a.score, a.time], [b.score, b.time]);
  assert.notEqual(a.score, c.score);
});

test('a key press moves one column however long the tap, and holding glides', () => {
  for (let type = 0; type < 7; type++) {
    for (const seconds of [0, 0.03, 0.08, 0.13]) {
      const game = emptyGame();
      game.piece = makePiece(type);
      aim(game, 4);
      for (const [dir, col] of [[1, 5], [1, 6], [-1, 5], [-1, 4]]) {
        nudge(game, dir);
        game.input.dir = dir;
        run(game, seconds);
        game.input.dir = 0;
        run(game, 0.1);
        assert.equal(pieceColumn(game), col);
      }
    }
  }
  const game = emptyGame();
  aim(game, 0);
  nudge(game, 1);
  game.input.dir = 1;
  run(game, 1.5);
  assert.equal(pieceColumn(game), COLS - game.piece.width);
});

test('a centre hit never leaves the ball bouncing in one column', () => {
  const game = emptyGame();
  Object.assign(game.balls[0], { stuck: 0, x: 6, y: 18, vx: 0, vy: 10 });
  const columns = new Set();
  for (let i = 0; i < 20 / STEP; i++) {
    game.input.x = game.balls[0].x;
    step(game);
    columns.add(Math.floor(game.balls[0].x));
  }
  assert.ok(columns.size > 6, `visited ${columns.size} columns`);
});
