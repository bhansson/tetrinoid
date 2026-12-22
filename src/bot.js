// A simple autoplayer: plays behind the title screen and drives the balance test.
import {
  BALL_RADIUS, COLS, DANGER_ROW, PADDLE_Y, ROWS, landingRow, launch, paddleXForColumn, pieceColumn, rotated, rotate,
} from './sim.js';

export function createBot({ error = 0.5, reaction = 0.35 } = {}) {
  return { error, reaction, plan: null, planFor: null, planAge: 0, wait: 0, aim: 0, aimFor: null };
}

// Classic Tetris heuristic, measured from the ceiling: low stack, few holes, flat surface, full rows.
function placementCost(s, piece, col) {
  const row = landingRow(s, piece, col);
  const filled = new Set(piece.cells.map(([r, c]) => (row + r) * COLS + col + c));
  const isFilled = (r, c) => Boolean(s.grid[r]?.[c]) || filled.has(r * COLS + c);
  let fullRows = 0;
  for (let r = row; r < row + piece.height; r++) {
    let full = true;
    for (let c = 0; c < COLS; c++) full &&= isFilled(r, c);
    if (full) fullRows++;
  }
  let total = 0;
  let holes = 0;
  let bumps = 0;
  let previous = null;
  for (let c = 0; c < COLS; c++) {
    let height = ROWS;
    while (height > 0 && !isFilled(height - 1, c)) height--;
    for (let r = 0; r < height; r++) if (!isFilled(r, c)) holes++;
    if (previous !== null) bumps += Math.abs(height - previous);
    previous = height;
    total += height;
  }
  const danger = row + piece.height > DANGER_ROW && !fullRows ? 500 : 0;
  return 0.51 * total + 0.6 * holes + 0.18 * bumps - 3 * fullRows + danger;
}

function choosePlan(s) {
  let best = null;
  let piece = s.piece;
  for (let turns = 0; turns < 4; turns++) {
    for (let col = 0; col <= COLS - piece.width; col++) {
      const cost = placementCost(s, piece, col);
      if (!best || cost < best.cost) best = { cost, col, turns };
    }
    piece = rotated(piece);
  }
  return best;
}

function arrival(ball) {
  if (ball.vy <= 0 || ball.stuck > 0) return null;
  const time = (PADDLE_Y - ball.y) / ball.vy;
  const span = COLS - 2 * BALL_RADIUS;
  const travel = ball.x - BALL_RADIUS + ball.vx * time;
  const folded = ((travel % (2 * span)) + 2 * span) % (2 * span);
  return { time, ball, x: BALL_RADIUS + (folded > span ? 2 * span - folded : folded) };
}

export function stepBot(bot, s, dt) {
  if (s.over) return;
  bot.wait -= dt;
  bot.planAge += dt;
  if (bot.planFor !== s.piece) bot.plan = null;
  // Plan only on a settled stack, and look again now and then because the ball keeps changing it.
  const settled = !s.flight && !s.blast;
  if (settled && (!bot.plan || bot.planAge > 0.5)) {
    if (!bot.plan) bot.wait = bot.reaction;
    bot.plan = choosePlan(s);
    for (let i = 0; i < bot.plan.turns; i++) rotate(s);
    bot.planFor = s.piece;
    bot.planAge = 0;
  }

  const threat = s.balls.map(arrival).filter((a) => a && a.time > 0).sort((a, b) => a.time - b.time)[0];
  if (threat && threat.time < 0.55) {
    if (bot.aimFor !== threat.ball.id) {
      bot.aimFor = threat.ball.id;
      // Deterministic wobble keeps bot games reproducible for a given seed.
      bot.aim = Math.sin(s.time * 91.7) * bot.error * s.paddle.width * (Math.abs(threat.ball.vy) / 13);
    }
    s.input.x = threat.x + bot.aim;
    return;
  }
  bot.aimFor = null;
  if (!bot.plan) return;
  s.input.x = paddleXForColumn(s, s.piece, bot.plan.col);
  if (bot.wait <= 0 && pieceColumn(s) === bot.plan.col) launch(s);
}
