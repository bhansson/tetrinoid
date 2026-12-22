// Talks to the global top list and draws it.
import { RULES } from './replay.js';

const OFFLINE = 'The top list cannot be reached right now. Try again in a moment.';

async function request(options) {
  let response;
  let data;
  try {
    response = await fetch('/api/scores', { ...options, signal: AbortSignal.timeout(15_000) });
    data = await response.json();
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : OFFLINE);
  return data;
}

export const loadTop = async () => (await request()).top;

export const postGame = ({ seed, inputs }, name, player) => request({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ rules: RULES, name, player, seed, inputs }),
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
