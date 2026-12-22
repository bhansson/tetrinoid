// Talks to the global top list and draws it.
import { RULES } from './replay.js';

const OFFLINE = 'The top list cannot be reached right now. Try again in a moment.';

async function request(path, options) {
  let response;
  let data;
  try {
    response = await fetch(path, { ...options, signal: AbortSignal.timeout(15_000) });
    data = await response.json();
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : OFFLINE);
  return data;
}

export const loadTop = async () => (await request('/api/scores')).top;

// The server picks each game's seed. A ticket is fetched ahead of time, so a new game never has to wait for it.
const TICKET_LIFETIME = 6 * 86400 * 1000;
let ready = null;
let fetching = false;

export async function prepareTicket() {
  if (ready || fetching) return;
  fetching = true;
  try {
    const { ticket, seed } = await request('/api/tickets', { method: 'POST' });
    ready = { ticket, seed, expires: Date.now() + TICKET_LIFETIME };
  } catch { /* offline: the next game can be played but not posted */ }
  fetching = false;
}

// Without a ticket the game gets a seed of its own and stays off the top list.
export function takeTicket() {
  const taken = ready?.expires > Date.now() ? ready : { ticket: null, seed: Math.floor(Math.random() * 2 ** 31) };
  ready = null;
  prepareTicket();
  return taken;
}

export const postGame = ({ ticket, inputs }, name, player) => request('/api/scores', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ rules: RULES, name, player, ticket, inputs }),
});

export function newPlayerId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Names come from other players, so they are only ever written as text.
export function drawTop(list, top, ownRank) {
  const number = new Intl.NumberFormat('en');
  list.replaceChildren(...top.map((entry, i) => {
    const row = document.createElement('li');
    row.classList.toggle('own', i + 1 === ownRank);
    for (const text of [entry.name, number.format(entry.score)]) {
      row.append(Object.assign(document.createElement('span'), { textContent: text }));
    }
    return row;
  }));
}
