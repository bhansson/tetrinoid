# Tetrinoid

**Tetris and Arkanoid had a baby. It explodes.**

![Tetrinoid gameplay: a chain of 121 bricks sets off Overdrive and clears the board](media/gameplay-small.webp)

### [Play now at tetrinoid.zn.se](https://tetrinoid.zn.se)

Free, in your browser, on computer and phone. No download, no account.

A wall of glass hangs over you, and it is coming down. Fire pieces up into it while you keep the ball alive. Every hit primes a brick. Every finished row sets them off. Time it right and a single piece takes the whole wall with it.

- **Chain reactions worth chasing.** Primed bricks blow up their neighbours, who blow up theirs. The one above took out 121.
- **Two classics at once.** Stack like a planner, bounce like a maniac. Hit the ball with a rising piece and it tears through the wall, priming everything in its path.
- **Overdrive.** Fill the meter for ten seconds of double points and faster music.
- **Six power-ups.** Triple ball, fireball, magnet, wide paddle, slow ball and bomb pieces.
- **Real 3D glass and neon.** Shards, shockwaves and light, drawn live by your graphics card.
- **An Amiga heart.** Tracker-style music that changes with every level.
- **A global top list.** The server replays every posted game move by move, so made-up scores don't count.

Every point you score counts towards new themes and ball trails. So, one more game?

## How to play

| | Computer | Phone |
|---|---|---|
| Move | Mouse, arrow keys or A and D | Drag |
| Launch | Click or Space | Flick up |
| Rotate | Right click, wheel or W | Tap |
| Hold a piece | C or Shift | Tap Hold |

1. The first hit from the ball primes a brick, the second shatters it.
2. Finish a row to detonate it, along with every primed brick it touches.
3. New rows push down from the ceiling, faster and faster. Drop your last ball and you get one more.
4. The game ends when the wall crosses the red line.

## Run locally

```bash
npm install
npm run api   # score API and local database, port 8787
npm run dev   # the game, in a second terminal
npm test
```

## Publish

```bash
npx wrangler login
npm run deploy
```

The game runs on Cloudflare Workers with a D1 database.

## How scores are checked

Each game starts with a ticket from the server, which picks the random seed. The browser records every input. The server then plays the game back, uses its own result, and refuses games posted faster than they can be played. That is why `src/sim.js` must behave identically everywhere. If you change the rules, raise `RULES` in `src/replay.js`.

## Code

| File | Contents |
|---|---|
| `src/sim.js` | All game rules, no graphics |
| `src/replay.js` | Recording and playback of games |
| `src/render.js`, `src/fx.js` | 3D scene and effects (Three.js, WebGPU with WebGL 2 fallback) |
| `src/audio.js` | Music and sound |
| `src/main.js` | Input, menus and the game loop |
| `worker/index.js` | Score API |
| `music-versions/` | Music sketches, and the Python scripts that generate the current tracks |

## License

Copyright (C) 2026 bhansson. Free software under the [GNU General Public License](LICENSE), version 3 or later. You may use, change and share it, as long as versions you share stay under the same license with their source code available.

The license covers the code and the tracker music (`title`, `space`, `attack` and the Python scripts). The sound effects were made with ElevenLabs and follow its terms instead.
