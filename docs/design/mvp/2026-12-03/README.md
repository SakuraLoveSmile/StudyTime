# 时习 (Shixi) MVP: design and execution package

This package defines the whole MVP UI of 时习, a personal study app that turns web pages and PDFs into lesson pages and spaced-repetition cards, and the plans that build it. It is written for executors that may be any model in any harness: everything visual is pinned down in `SPEC.md` and the frames, everything procedural in `HANDOFF.md` and `plans/`, and every human checkpoint in `acceptance/`.

## Read in this order

1. `HANDOFF.md` (Chinese): where things are, the rules, the work packages and their order. It stays outside the repository.
2. `SPEC.md`: the contract. Read all of it.
3. `frames/target/`: look closely at one frame per family, skim the rest.
4. `canvas/reference.html`: open the states through the deep links in SPEC §0; append `#<SPEC-ID>` to outline an element.
5. `plans/00-执行规约.md`, then the plan of the work package you execute.
6. `acceptance/gates.md`: the human gates your work package ends in.

## Contents

| Path | What it is | In the repo copy (C0) |
|---|---|---|
| `SPEC.md` | Fidelity contract: tokens, checklist, derivation rules, copy, DOM contract, decisions, definition of done | yes |
| `README.md` | This file | yes |
| `HANDOFF.md` | Chinese master hand-off (process only, local paths) | no |
| `canvas/reference.html` | Anchored canvas, 20 states, light and dark, 1280 and 390, font scale 1.25 | yes |
| `fixtures/canvas-data.json` | Sample data; identical to the canvas `#canvas-data` block | yes |
| `frames/manifest.js` | Frame matrix | yes |
| `frames/target/` | 90 target PNGs at DPR 2 | yes |
| `frames/annotated/` | 4 overviews with numbered notes, for people | no |
| `inventory/inventory.json` | Element inventory (position, size, font, text) of every frame | yes |
| `tools/render-targets.mjs` | Re-renders and checks the frames (needs Chrome) | yes |
| `compare/compare.html` | Side-by-side review page | yes |
| `plans/` | Execution conventions, P0 work packages, P1 and P2 plans | yes |
| `acceptance/` | Human gates G0–G6, the test corpus (filled in by the user, private), the sign-off record template | yes, except `corpus.md` |
| `impl/`, `frames/rerender/` | Implementation frames and re-rendered targets, created during review | no (git-ignored) |

## Rules in one paragraph

SPEC.md wins over the frames, the frames over the canvas, the canvas over anything else; a conflict means stop and report. Nothing that is in no frame and no SPEC row gets built, and everything a frame shows does. A case nothing covers becomes a numbered question and stays unbuilt. Structural tests come only from SPEC §4 and §7.2, behavior tests from §7.3. Done means: checklist ticked with frame pairs, implementation frames captured under the target names, assertions and gates green, a verdict for every frame in the comparison page, and the user's sign-off at the gate. Commits, pushes and merges happen only on the user's explicit word.

## Review steps

1. Capture the implementation frames (`npm run capture -- --copy-to <repo copy>/impl`, SPEC §11).
2. If the targets were rendered on another machine, run `node tools/render-targets.mjs` on the capture machine and use `compare/compare.html?targets=rerender`.
3. Open `compare/compare.html` in Chrome, review every frame in difference mode (black means identical), give each frame a verdict and paste the summary into the report.
4. Hand the summary and the key frame pairs to the user for the gate in `acceptance/gates.md`.

## Stand-ins

Sample sources, numbers and dates are stand-ins for live data; the fixture feeds the capture route, so captured frames must match the targets exactly. Pre-aggregated fixture fields pass through unchanged; the four draft rows stand for every draft; the canvas boxes stand for real inputs. SPEC §0 has the full list.
