import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
import { networkOf } from '../worker/network.js';
import { RULES, replay } from '../src/replay.js';
import { STEP } from '../src/sim.js';

// Just enough of Cloudflare's D1 interface on top of SQLite.
function createEnv() {
  const db = new DatabaseSync(':memory:');
  for (const file of ['0001_scores', '0002_tickets']) db.exec(readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), 'utf8'));
  const prepare = (sql) => {
    let values = [];
    const statement = {
      bind: (...next) => { values = next; return statement; },
      all: async () => ({ results: db.prepare(sql).all(...values) }),
      run: async () => db.prepare(sql).run(...values),
      first: async () => db.prepare(sql).get(...values) ?? null,
    };
    return statement;
  };
  const DB = { prepare, batch: async (list) => { const out = []; for (const statement of list) out.push(await statement.all()); return out; } };
  const open = { limit: async () => ({ success: true }) };
  return { db, DB, LIMIT: open, TICKET_LIMIT: open };
}

async function call(env, method, path, body) {
  const text = body && JSON.stringify(body);
  const headers = text ? { 'content-length': String(text.length) } : {};
  const response = await worker.fetch(new Request(`https://game.test${path}`, { method, body: text, headers }), env);
  return { status: response.status, ...await response.json() };
}

const ANNA = 'a'.repeat(32);
const BO = 'b'.repeat(32);
const post = (env, ticket, player = ANNA, more = {}) => call(env, 'POST', '/api/scores', { rules: RULES, name: 'Test', player, ticket, inputs: [], ...more });
const getTicket = (env) => call(env, 'POST', '/api/tickets');
const letTimePass = (env, seconds) => env.db.exec(`UPDATE tickets SET issued_at = issued_at - ${Math.ceil(seconds)}`);

test('a game counts only with its own ticket, after the time it takes to play', async () => {
  const env = createEnv();
  const { ticket, seed } = await getTicket(env);
  const game = replay(seed, []);

  assert.equal((await post(env, ticket)).status, 422, 'posted at once');
  letTimePass(env, game.steps * STEP);
  const accepted = await post(env, ticket, ANNA, { seed: seed + 1, score: 1e9 });
  assert.deepEqual([accepted.status, accepted.score, accepted.rank], [200, game.score, 1]);

  assert.equal((await post(env, ticket, ANNA, { name: 'Anna' })).top[0].name, 'Anna', 'the owner may post again');
  assert.equal((await post(env, ticket, BO)).status, 409, 'someone else may not');
  assert.equal((await post(env, 'c'.repeat(32))).status, 409, 'made-up ticket');
  for (const bad of [undefined, null, 5, "' OR 1=1"]) assert.equal((await post(env, bad)).status, 409);
  assert.equal((await call(env, 'GET', '/api/scores')).top.length, 1);
});

test('old tickets are thrown away', async () => {
  const env = createEnv();
  const { ticket } = await getTicket(env);
  letTimePass(env, 8 * 86400);
  await getTicket(env);
  assert.equal((await post(env, ticket)).status, 409);
});

test('addresses in one IPv6 network count as one sender', () => {
  assert.equal(networkOf('192.0.2.7'), '192.0.2.7');
  assert.equal(networkOf('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2');
  assert.equal(networkOf('2001:db8:1:2::9'), '2001:db8:1:2');
  assert.equal(networkOf('2001:0DB8:0001:0002::1'), '2001:db8:1:2');
  assert.equal(networkOf('2001:db8::1'), '2001:db8:0:0');
  assert.equal(networkOf('::1'), '0:0:0:0');
  assert.notEqual(networkOf('2001:db8:1:3::9'), networkOf('2001:db8:1:2::9'));
});
