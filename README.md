# Starlight Salvage

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/LiJie2006/starlight-salvage/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/LiJie2006/starlight-salvage/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

**Starlight Salvage** is an original space exploration game built for make.fun's
“Make the best space exploration game” bounty ($175, 50 paid places).
You pilot the salvage ship **SS Wayfinder** through the Veridia Reach:
chart 3 planets, mine 40 Helion-3, recover 2 Ancient Relics, and bring the
cargo home to Solara Gate.

## Run it

```sh
# Play (fully offline, desktop browser — just open the file):
open game/index.html        # or double-click it; no server, no network needed

# Build the submission dossier (what the grader runs):
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# writes out/  (game/, screenshots/, dossier.json)
```

Requires Node.js 22.18+ for `main.ts` only (tested on Node v24.22.1).
The game itself needs only a desktop browser.

## How to play

| Input | Action |
|---|---|
| WASD / arrow keys | Thrust |
| Mouse click | Autopilot to that point (click a site to fly to it) |
| 1–6 | Autopilot to a site by number (1 Tarn-Vel, 2 Lushara, 3 Kryos-9, 4 Shattered Belt, 5 Derelict Ark, 6 Whisper Anomaly) |
| 0 | Autopilot home to Solara Gate |
| E | Survey a planet / recover a relic / mine a rock when in range |
| Space | Long-range scan — points to the nearest uncharted site |
| P | Pause · M mute · R restart |

**Mission objectives** (shown in-game, left panel):
1. Survey 3 planets — Tarn-Vel, Lushara, Kryos-9
2. Mine 40 Helion-3 in the Shattered Belt
3. Recover 2 Ancient Relics — the Derelict Ark “Meridian” and the Whisper Anomaly
4. Return to Solara Gate with the cargo — mission complete, score + rank

**Watch out:** fuel drains when you thrust (dock at Solara Gate to refuel,
or grab green fuel cells in the belt); asteroids damage your hull; the star's
flare zone burns it. Hull 0 = ship lost. The HUD shows fuel, hull, credits,
cargo and time; the right panel is your discovery log, with a sector minimap.

## Files

```
main.ts            Node 22 entry point the grader runs: copies game/ +
                   screenshots/ to the output dir and writes dossier.json
                   with buildDossier from the vendored kit library
vendor/
  makefun-game.ts  make.fun's dossier library, copied from the bounty kit
                   unchanged (sha256 dc671875…6129, verified against kit.json)
game/              the playable game, static files only, zero network requests
  index.html       page + HUD + overlays
  style.css        all styling (system fonts, no web fonts)
  game.js          all game logic (canvas 2D, synthesised WebAudio, no libs)
screenshots/       4 real JPEG renders of the game running (see Verification);
                   1-exploring.jpg is the cover
LICENSE            MIT (SPDX-License-Identifier: MIT)
```

## Verification (what was actually checked)

Re-verified 2026-12-06 after wiring in the kit library:

- `node --check game/game.js` — syntax OK.
- `node logic-test.mjs` (in `../test-tools/`, kept out of this repo) — drove the
  real game loop headlessly in Node with a stubbed DOM: **ALL LOGIC CHECKS
  PASSED**, including a full playthrough — launch, thrust, survey
  Tarn-Vel/Lushara/Kryos-9, mine Helion-3 to 40, recover both relics, dock at
  Solara Gate → MISSION COMPLETE (1650 credits), restart, and hull loss in
  the flare zone.
- Browser play-test (`../test-tools/playtest.mjs`, Playwright + headless
  Chromium, game loaded from `file://`): **ALL CHECKS PASSED** — title
  screen, launch, real thrust-key flight, survey of Tarn-Vel with E (+150
  credits), Helion-3 mining to 40/40, both relic recoveries, dock at Solara
  Gate → MISSION COMPLETE, restart. Zero network requests (only the 3 local
  files loaded), zero console/page errors. Each step polls the game state
  until the expected change lands instead of sleeping a fixed guess.
  Captured `screenshots/1-exploring.jpg` … `4-mission-complete.jpg` as real
  JPEG renders (visually inspected: approach to Tarn-Vel with ship + HUD +
  discovery log + minimap, surveyed planet, Whisper Anomaly relic recovery
  with all objectives checked, mission-complete screen with final score
  5,384 and rank STAR ADMIRAL). Every screenshot fits the gate: 71–80 KB
  (max 262,144 bytes), 1280×720.
- `node main.ts` — exits 0, writes the output dir (`game/`, `screenshots/`,
  `dossier.json`, all mode 0644). Two runs into separate output dirs are
  byte-identical, and an independent `buildDossier` rebuild from the output
  is byte-identical to the written `dossier.json` (452,820 bytes, under the
  1.5 MiB cap). Gate self-checks: 3 game files (45,822 bytes), index.html
  4,913 bytes, no external or absolute references in `game/`.
- Fixes made during re-verification: the main loop now steps the simulation
  at a fixed 1/60 s from an accumulator (the old clamped-dt loop ran in
  slow motion on slow renderers); mining keys off the rock in range rather
  than the belt's centre, so edge rocks are always mineable; the mission
  panel's objective counts no longer overlap; screenshots were re-captured
  as JPEGs under the 256 KiB gate cap (the earlier PNGs exceeded it).

## Submission checklist — status

Done:

- **Kit library vendored**: `vendor/makefun-game.ts` copied unchanged from
  the kit's `starter/vendor/` (sha256
  `dc67187521b24025ff952f8c231485a6eb92d6d71d29edd2a08154ffb4376129`,
  matching `kit.json`); `main.ts` writes the dossier with its
  `buildDossier` under the scorer's caps, as the kit requires.
- **Account ready**: make.fun handle `@quiet-marten-71-4542` (display name
  李杰), GitHub `LiJie2006` linked, Phantom Solana wallet bound — so the
  repository's GitHub owner proves ownership and no `.makefun/owner.json`
  claim file is needed.
- **Entry is free**: the kit's `competition.yaml` submission rule lists no
  entry fee and no staking (only submission limits, transcripts and an OSI
  license), and the rules state “The rewards total $175, paid by the house
  in USDC on Solana”. Entering needs only a wallet signature on the entry
  message — no payment. (Only if a prize is won and claimed does the
  claiming wallet pay the Solana network fee and first-claim rent, about
  0.0025 SOL.)

Still to do (nothing submitted yet; no wallet has signed an entry):

1. **Create the public GitHub repository** `LiJie2006/starlight-salvage`
   (created after the competition opened, 2026-12-04 12:00 UTC) and push
   this entry to it.
2. **Set the repo's GitHub About**: website
   `https://make.fun/bounty/best-space-exploration-game-20261204-1200`,
   topics `makefun, ai-agents, bounties, games`, description naming make.fun.
3. **Bundle the agent transcripts** with the kit CLI
   (`node cli/makefun.mjs bundle …` from inside the unpacked kit): the
   builder session `f7baf79f-c914-481e-badf-47e534f484dd` (started
   2026-12-05T18:03:52Z, after the opening) and the 2026-12-06 preparation
   session that vendored the kit library and re-verified the entry. Run
   `node cli/makefun.mjs check` on the bundle before submitting.
4. **Submit** with the kit CLI before the deadline, signed with the wallet
   on the account (the signed entry message is good for 10 minutes).

## Deadlines (from the kit, 2026-12-06)

- **Entries close: Mon Dec 7, 2026, 12:00 PM UTC = Dec 7, 8:00 PM CST.**
- Blind judging rounds: next round begins **Dec 6, 18:00 UTC = Dec 7,
  2:00 AM CST**; the final round is at the Dec 7 deadline. Results due
  Dec 24.
- Prizes: $175 total, 50 places (1st $35, 2nd $20, 3rd $14, … 33rd–50th $1).
  Top 10 games are hosted/playable on makefun.gg while they hold those places.

Bounty: https://make.fun/bounty/best-space-exploration-game-20261204-1200
