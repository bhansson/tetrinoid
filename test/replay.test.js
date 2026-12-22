import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP, step } from '../src/sim.js';
import { createBot, stepBot } from '../src/bot.js';
import { act, cleanName, replay, startRecording } from '../src/replay.js';

// The bot decides on a copy of the controls, so everything it does goes through the recorder like a player's input.
function recordGame(seed) {
  const recording = startRecording(seed);
  const { game } = recording;
  const bot = createBot({ error: 0.4, reaction: 0.8 });
  while (!game.over) {
    const shadow = structuredClone(game);
    shadow.piece = game.piece;
    const pieceBefore = shadow.piece;
    stepBot(bot, shadow, STEP);
    const turns = shadow.events.filter((e) => e.type === 'rotate').length;
    const launched = shadow.events.some((e) => e.type === 'launch');
    for (let i = 0; i < turns; i++) act(recording, 'rotate', 1);
    if (turns || bot.planFor === pieceBefore) bot.planFor = launched ? null : game.piece;
    if (shadow.input.x !== null) act(recording, 'aim', shadow.input.x);
    if (game.steps % 1000 === 500) act(recording, 'hold');
    if (game.steps % 700 === 300) act(recording, 'nudge', 1);
    if (game.steps % 900 === 100) act(recording, 'turn', -1);
    if (game.steps % 900 === 130) act(recording, 'turn', 0);
    if (launched) act(recording, 'launch');
    step(game);
    game.events.length = 0;
  }
  return recording;
}

test('a recorded game replays to exactly the same result', () => {
  for (const seed of [1, 2, 3]) {
    const { game, inputs } = recordGame(seed);
    const again = replay(seed, JSON.parse(JSON.stringify(inputs)));
    assert.deepEqual([again.score, again.steps, again.rows, again.balls], [game.score, game.steps, game.rows, game.balls]);
    assert.notEqual(replay(seed + 100, inputs)?.score, game.score);
  }
});

test('malformed recordings are refused', () => {
  const bad = [null, 'x', {}, [1], [0, 9, 0], [-1, 0, 0], [0, 0, 1.5], [0, 0, 1e9], [0, 2, 5], [0, 0, null], [0, 0, '1'], [0, -1, 0]];
  for (const inputs of bad) assert.equal(replay(1, inputs), null, JSON.stringify(inputs));
  for (const seed of [-1, 1.5, '1', null, 2 ** 31]) assert.equal(replay(seed, []), null);
});

test('names keep letters from any language and refuse markup', () => {
  assert.equal(cleanName('  Björn   H '), 'Björn H');
  assert.equal(cleanName('玩家_1'), '玩家_1');
  for (const name of ['', '   ', '<b>x</b>', 'a'.repeat(17), 'a\u202Eb', null, 5]) assert.equal(cleanName(name), '');
});
