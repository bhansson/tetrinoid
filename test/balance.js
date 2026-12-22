// Headless balance report, one skill per process so they can run side by side:
// node test/balance.js weak|average|strong [games]
import { createGame, step, STEP } from '../src/sim.js';
import { createBot, stepBot } from '../src/bot.js';

const skillName = process.argv[2] ?? 'average';
const games = Number(process.argv[3] ?? 40);
const LIMIT_SECONDS = 1200;

function play(seed, skill) {
  const game = createGame(seed);
  const bot = createBot(skill);
  const count = { ballLost: 0, detonate: 0, overdrive: 0, smash: 0, shatter: 0, prime: 0, power: 0, loose: 0 };
  let chained = 0;
  while (!game.over && game.time < LIMIT_SECONDS) {
    stepBot(bot, game, STEP);
    step(game);
    for (const event of game.events) {
      if (event.type in count) count[event.type]++;
      if (event.type === 'detonate') chained += event.chained;
    }
    game.events.length = 0;
  }
  return { time: game.time, ended: game.over, score: game.score, level: game.level, rows: game.rows, best: game.bestChain, chained, ...count };
}

const skills = {
  weak: { error: 0.85, reaction: 2.6 },
  average: { error: 0.55, reaction: 1.6 },
  strong: { error: 0.4, reaction: 0.8 },
};
const results = Array.from({ length: games }, (_, i) => play(i + 1, skills[skillName]));
const sorted = (key) => results.map((r) => r[key]).sort((a, b) => a - b);
const at = (share) => Math.round(sorted('time')[Math.floor(games * share)]);
const median = (key) => sorted(key)[Math.floor(games / 2)];
const keys = Object.keys(results[0]).filter((key) => key !== 'time' && key !== 'ended');
console.log(`${skillName}: ended ${results.filter((r) => r.ended).length}/${games}, seconds p10 ${at(0.1)} p50 ${at(0.5)} p90 ${at(0.9)}`);
console.log('  medians', keys.map((key) => `${key} ${median(key)}`).join(', '));
