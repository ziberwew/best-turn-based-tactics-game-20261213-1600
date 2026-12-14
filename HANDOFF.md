# HANDOFF — EMBERLINE COMMAND (best-turn-based-tactics-game-20261213-1600)

Title: **EMBERLINE COMMAND — 5-map telegraphed-intent tactics, 6 classes, 12 abilities, cover+elevation forecast**

## Gate evidence (14 Dec 2026, builder Freya)
- Internal judge panel: SolAPI `gpt-6.3-astra` (xhigh, temp 0.1, streaming),
  strict make.fun criteria weights. Rounds: **86 → 91 → 93 → 95 → 96/100**.
  Each round's highest-value fix was implemented (live consequence preview →
  execution-accurate committed-plan simulation + differential tests → ability
  consequence preview + two-front caldera crisis → beacon tradeoff).
  Plateau near gate; highest version submitted per council Prinsip 5.
- Kit check offline (`MAKEFUN_OFFLINE=1 node kit/cli/makefun.mjs check
  --kit kit --repo entry --worktree --json`): 5 pass, 17 skip, 5 submission,
  **1 fail = `transcripts_present` only** (pre-bundle, expected).
- Sandbox sim: read-only copy, user `nobody`, `MAKEFUN_OUTPUT_DIR` set,
  exit 0, dossier.json written (~1.0 MB < 1.5 MiB cap), byte-identical
  across runs. `main.ts` never deletes /output.
- Self-test `node tests/selftest.mjs`: **49 assertions green** — autopilot
  wins, idle party loses, intent/forecast/abilities/draft/scars/boss enrage,
  reinforcements, Exposed combo, differential preview==execution
  (per-enemy attacker→target pairs, 12 seed/destination cases), determinism.
  Autopilot across 8 seeds: ~34/40 maps, boss 4/8, battles 5–9 turns.
- Screenshots: 4 JPEG 1280×720, each ≤256 KiB (194/199/189/99 KB), real
  headless-Chrome renders of `?shot=cover|start|boss|victory`, visually
  verified + contact sheet. Cover = shrine map turn 2 with live forecast
  (100%/13/15%) and two LETHAL intent warnings; deepest = S-rank campaign
  results (5,615 pts).
- `vendor/makefun-game.ts` unchanged from kit; LICENSE MIT SPDX; README
  three-badge format linked to the bounty page; entrypoint revised in-session
  after first write (thinking_revised).
