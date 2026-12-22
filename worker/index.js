// The global top list. A posted score is never trusted: the game is played back here and the result is what counts.
import { STEP } from '../src/sim.js';
import { RULES, cleanName, replay } from '../src/replay.js';
import { networkOf } from './network.js';

const MAX_BODY = 4_000_000;
const TOP = 'SELECT name, score, chain, level FROM scores ORDER BY score DESC, created_at LIMIT 10';

// One row per player, who keeps their best game. The same game cannot be posted by two players.
const SAVE = `
  INSERT INTO scores (player, name, score, chain, level, seed) VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (player) DO UPDATE SET
    name = excluded.name, score = excluded.score, chain = excluded.chain, level = excluded.level,
    seed = excluded.seed, created_at = unixepoch()
  WHERE excluded.score >= scores.score
  ON CONFLICT (seed) DO NOTHING`;
const PLACE = `
  SELECT score, (SELECT COUNT(*) FROM scores AS other WHERE other.score > mine.score) + 1 AS rank
  FROM scores AS mine WHERE player = ?`;

// A ticket holds the seed of one game. The first player to post with it owns it, and may post the same game again.
const TICKET_DAYS = 7;
const ISSUE = 'INSERT INTO tickets (id, seed) VALUES (?, ?)';
const EXPIRE = `DELETE FROM tickets WHERE issued_at < unixepoch() - ${TICKET_DAYS * 86400}`;
const CLAIM = `
  UPDATE tickets SET player = ?1 WHERE id = ?2 AND (player IS NULL OR player = ?1)
  RETURNING seed, unixepoch() - issued_at AS age`;
const CLOCK_SLACK = 2; // Seconds. Ages are counted in whole seconds.

const refuse = (status, error) => Response.json({ error }, { status });
const isId = (value) => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);

async function withinLimit(limiter, request) {
  const { success } = await limiter.limit({ key: networkOf(request.headers.get('cf-connecting-ip') ?? 'local') });
  return success;
}

async function issueTicket(request, env) {
  if (!await withinLimit(env.TICKET_LIMIT, request)) return refuse(429, 'Too many games started. Wait a minute and try again.');
  const ticket = crypto.randomUUID().replaceAll('-', '');
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
  await env.DB.batch([env.DB.prepare(EXPIRE), env.DB.prepare(ISSUE).bind(ticket, seed)]);
  return Response.json({ ticket, seed });
}

async function submit(request, env) {
  if (!await withinLimit(env.LIMIT, request)) return refuse(429, 'Too many games posted. Wait a minute and try again.');
  if (!(Number(request.headers.get('content-length') ?? NaN) <= MAX_BODY)) return refuse(413, 'The recording is too long.');

  let body;
  try {
    body = await request.json();
  } catch {
    return refuse(400, 'The game could not be read.');
  }
  if (body?.rules !== RULES) return refuse(409, 'The game has been updated. Reload the page and play again.');
  const name = cleanName(body.name);
  if (!name) return refuse(400, 'Use 1 to 16 letters, digits or spaces.');
  if (!isId(body.player)) return refuse(400, 'The game could not be read.');
  if (!isId(body.ticket)) return refuse(409, 'This game cannot be posted. Reload the page and play again.');
  const claimed = await env.DB.prepare(CLAIM).bind(body.player, body.ticket).first();
  if (!claimed) return refuse(409, 'This game has expired or has already been posted.');
  const game = replay(claimed.seed, body.inputs);
  if (!game) return refuse(422, 'The game could not be verified.');
  // Pauses and slow motion only make a real game take longer than its simulated time.
  if (game.steps * STEP > claimed.age + CLOCK_SLACK) return refuse(422, 'The game was posted faster than it can be played.');

  await env.DB.prepare(SAVE).bind(body.player, name, game.score, game.bestChain, game.level, claimed.seed).run();
  const [place, top] = await env.DB.batch([env.DB.prepare(PLACE).bind(body.player), env.DB.prepare(TOP)]);
  if (!place.results.length) return refuse(409, 'This game has already been posted.');
  return Response.json({ ...place.results[0], posted: game.score, top: top.results });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/tickets' && request.method === 'POST') return issueTicket(request, env);
    if (pathname !== '/api/scores') return refuse(404, 'Not found');
    if (request.method === 'POST') return submit(request, env);
    if (request.method !== 'GET') return refuse(405, 'Method not allowed');
    const { results } = await env.DB.prepare(TOP).all();
    return Response.json({ top: results });
  },
};
