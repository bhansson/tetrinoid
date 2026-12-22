// Records a game as its seed plus every input, and plays it back. The browser records, the server plays back.
import { STEP, createGame, hold, launch, nudge, rotate, step } from './sim.js';

// Raise this whenever a change in sim.js makes a recorded game play out differently.
export const RULES = 2;

const MAX_STEPS = 30 * 60 / STEP;
const MAX_INPUTS = 200_000;
const AIM_UNITS = 1000; // Aim is stored as whole thousandths of a column.
const AIM_LIMIT = 20 * AIM_UNITS;

const ACTIONS = {
  aim: (game, value) => { game.input.x = value / AIM_UNITS; },
  turn: (game, dir) => { game.input.dir = dir; },
  nudge,
  rotate,
  hold,
  launch,
};
const NAMES = Object.keys(ACTIONS);
const AIM = NAMES.indexOf('aim');

export function startRecording(seed) {
  return { seed, game: createGame(seed), inputs: [], lastStep: 0 };
}

// inputs is a flat list of (steps since the previous input, action, value).
export function act(recording, name, value = 0) {
  const { game, inputs } = recording;
  if (game.over) return;
  const code = NAMES.indexOf(name);
  const stored = code === AIM ? Math.max(-AIM_LIMIT, Math.min(AIM_LIMIT, Math.round(value * AIM_UNITS))) : value;
  const gap = game.steps - recording.lastStep;
  if (code === AIM && gap === 0 && inputs.at(-2) === AIM) inputs[inputs.length - 1] = stored;
  else inputs.push(gap, code, stored);
  recording.lastStep = game.steps;
  ACTIONS[name](game, stored);
}

function validInputs(inputs) {
  if (!Array.isArray(inputs) || inputs.length % 3 || inputs.length > MAX_INPUTS * 3) return false;
  for (let i = 0; i < inputs.length; i += 3) {
    const [gap, code, value] = [inputs[i], inputs[i + 1], inputs[i + 2]];
    if (![gap, code, value].every(Number.isInteger)) return false;
    if (gap < 0 || code < 0 || code >= NAMES.length) return false;
    if (Math.abs(value) > (code === AIM ? AIM_LIMIT : 1)) return false;
  }
  return true;
}

// Returns the finished game, or null when the recording is malformed or never ends.
export function replay(seed, inputs) {
  if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 31 || !validInputs(inputs)) return null;
  const game = createGame(seed);
  const advance = (until) => {
    while (!game.over && game.steps < until && game.steps < MAX_STEPS) {
      step(game);
      game.events.length = 0;
    }
  };
  let at = 0;
  for (let i = 0; i < inputs.length; i += 3) {
    at += inputs[i];
    advance(at);
    if (game.over || game.steps < at) break;
    ACTIONS[NAMES[inputs[i + 1]]](game, inputs[i + 2]);
  }
  advance(MAX_STEPS);
  return game.over ? game : null;
}

// Letters, digits and a little punctuation, 1 to 16 characters. Returns '' when the name is not allowed.
export function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  return /^[\p{L}\p{N} ._!?-]{1,16}$/u.test(name) ? name : '';
}
