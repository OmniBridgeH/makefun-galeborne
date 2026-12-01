# Galeborne

[![make.fun · best-pirate-game-20261130-1000](https://make.fun/badge/best-pirate-game-20261130-1000.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000?utm_source=github&utm_medium=readme&utm_campaign=best-pirate-game-20261130-1000)
[![rank](https://make.fun/badge/best-pirate-game-20261130-1000/OmniBridgeH/makefun-galeborne/rank.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-pirate-game-20261130-1000)
[![reward](https://make.fun/badge/best-pirate-game-20261130-1000/OmniBridgeH/makefun-galeborne/reward.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000?utm_source=github&utm_medium=readme&utm_campaign=best-pirate-game-20261130-1000)

A 3D pirate game for the desktop browser, built on a vendored Three.js r169 with no build step and no network request.

Sail the brigantine *Galeborne* across the Ironwind Reach. Read the wind's points of sail, set battle or full canvas, staff sails, guns and repairs from a limited crew, and weigh a heavy hold against speed. Trade between three ports, bank doubloons in their vaults, and fight rolling broadsides with round, chain and grape shot against corsairs, merchantmen and the Royal Navy.

## Play

```
node serve.ts        # then open http://localhost:8080
```

| Keys | Action |
| --- | --- |
| A / D | Helm to port / starboard |
| W / S | More / less canvas (Anchored · Battle Sail · Full Sail) |
| Mouse, or Q / E | Aim the port / starboard battery |
| Click or Space | Fire a rolling broadside |
| 1 / 2 / 3 | Round, chain or grape shot |
| M | Tactical chart |
| F | Moor in port / cast off |
| Right-drag | Look around (eases back) |

## Layout

- `game/` — the game: `index.html`, `style.css`, `src/` (one job per file), `vendor/three.module.min.js`
- `screenshots/` — four real renders from the `?shot=` scenes listed in `shots.json`
- `main.ts` — copies `game/` and `screenshots/` to the output directory and writes `dossier.json`
- `vendor/makefun-game.ts` — the make.fun kit library, unchanged

MIT licensed (see `LICENSE`). Three.js is MIT licensed by its authors.
