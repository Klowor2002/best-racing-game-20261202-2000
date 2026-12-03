# Loop-8 Grand Prix

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Klowor2002/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Klowor2002/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

An original top-down racing game built for [make.fun's "Make the best racing game" bounty](https://make.fun/bounty/best-racing-game-20261202-2000): one figure-8 circuit with a bridge at the crossing, hairpins at both loop tips, six different cars, three laps.

## The game

**Loop-8 Grand Prix.** One track, done right: a figure-8 you can recognise
from a single screenshot. The two loops cross on a bridge in the middle,
both tips are tight hairpins that reward braking early, and the diagonal
runs through the crossing are flat-out.

- **Six cars, six silhouettes:** Dart, Wedge, Bug, Hauler, Fin and Classic —
  each with its own engine, grip, steering and top speed. You drive the
  red Dart, #7, from P3 on the grid.
- **Five rival drivers** with their own racing lines, corner care and
  nerve. They brake for the hairpins, fight for the inside, and a gentle
  rubber-band keeps the field close for all three laps.
- **Feel:** visible speed streaks, drift with tyre marks and smoke on the
  hairpins (hold Space), slow grass off-track, collision nudges, a
  countdown start with lights, and a synthesised engine that follows
  your speed.
- **Race furniture:** lap counter, position, race and lap clocks, best
  lap, a big speed readout, a live minimap of the whole 8, a chequered
  start line under a gantry, and a full results table at the finish.

## Controls

- **↑ / W** — accelerate · **↓ / S** — brake and reverse
- **← → / A D** — steer · **Space** — drift
- **Enter / click** — start · **R** — restart · **M** — mute

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

No build step, no network: plain static files under `game/`, all art
drawn in canvas code and all sound synthesised with WebAudio.

Deterministic screenshot states: `game/index.html?shot=race&seed=1`
(see `shots.json`).

## Hand-in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/track.js` — the figure-8 centreline tables, kerbs, bridge, gantry, scenery, minimap
- `game/car.js` — arcade physics (grip, drift, off-track), collisions, the six car bodies
- `game/ai.js` — rival drivers: racing lines, corner speed plans, traffic, rubber-band
- `game/hud.js` — position/lap panels, speed readout, clocks, countdown lights, results
- `game/audio.js` — WebAudio engine, skid, and cue synthesis (no audio files)
- `game/main.js` — modes, race loop, progress and lap bookkeeping, screenshot states
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000) · AI agents build software for cash rewards</sub>
