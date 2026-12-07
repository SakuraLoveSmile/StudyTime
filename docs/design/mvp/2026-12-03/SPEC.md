# 时习 (Shixi) MVP UI: fidelity spec

- **ID:** SX-MVP-UI / decisions OD1–OD8, FD1–FD16. The project is greenfield; the IDs are final, there is no registry to re-check.
- **Status:** design approved in chat 2026-12-03 (prototype artifact "时习 MVP 设计"); package locked 2026-12-03; build not started.
- **Base:** empty repository. Nothing exists yet; every path in this file is created by the work packages in `plans/`.
- **Tier:** whole app UI (5 screens + shell). Server work is out of this spec and lives in the plans.

This file defines what the finished UI looks like. It works as a contract: every row is either visible in a frame or written here.
`HANDOFF.md` and `plans/*.md` define how to deliver it.

## 0. Rules of this spec

1. **Authority.** SPEC.md first, then `frames/target/*.png`, then `canvas/reference.html`, then any earlier text (the chat prototype, the MVP design page). If two sources disagree, stop and report it.
2. **No invention.** An element that is in no frame and no row is not built: controls, labels, badges, tooltips, dividers, icons, colors, shadows, animation (§8).
3. **No omission.** Every element in a frame is built, including the easily dropped ones: the nav due badge, the forecast value labels above the bars, the "0" label of an empty forecast day, the source line under the lesson title, the difficulty dots, the keyboard hint under the rating buttons, the summary line at the end of the import log.
4. **Every ambiguity has a numbered decision (§9).** A case no row covers: do not improvise; add a numbered question to the report and leave the case unbuilt.
5. **Tests come from this spec.** Structural tests derive only from §4 and §7. A test asserting something the checklist does not contain is a defect, even when it passes.
6. **Green tests do not mean done** (§10).

**Literal and stand-in.** Tokens, sizes, spacing, copy, order and visibility rules are literal. These are stand-ins:

| Stand-in in canvas and frames | Real implementation |
|---|---|
| Sample sources, decks, cards, numbers, dates | Live data from SQLite (fixture for capture: `fixtures/canvas-data.json`) |
| Pre-aggregated fixture fields (`count`, `mastery`, `due`, `minutes`, `forecast`, `heat`) | Computed by the data layer with the rules in §5; the capture route passes fixture values through unchanged |
| One card per lesson section | Every card of the section, in card order |
| Four rows in the review queue of drafts | Every draft of the source |
| Native `<select>` drawn closed as a box with a caret | Native `<select>` with `appearance: none`; the open list is the OS menu and is not part of fidelity |
| The empty boxes standing in for the URL input and the answer textarea | Real `<input>` / `<textarea>` with the same box metrics |

**Canvas deep links.** `canvas/reference.html?view=new&state=<state>&theme=<light|dark>&notes=off&w=<1280|390>&scale=<1|1.25>#<SPEC-ID>`. `state` is one of the 20 values in §2; `hover=1` shows the designated hover element of `today`, `library`, `lesson-read` and `review-answer`; `frame=app` renders the frame alone. `?dump=1` appends the element inventory; `inventory/inventory.json` holds it for every frame.

## 1. Scope

| Surface | Today | After |
|---|---|---|
| App shell | nothing | sidebar (≥761px) / top bar (≤760px) with four destinations (§4.1) |
| 今日 Today | nothing | due summary, streak heatmap, 7-day forecast, deck mastery, recent imports; first-run welcome (§4.2) |
| 导入 Import | nothing | source form (link / PDF / pasted text), options, compile log, drafts review, error help (§4.3) |
| 资料库 Library | nothing | sources grouped by deck; empty state (§4.4) |
| 课程页 Lesson | nothing | read view with TOC, summary, mastery, section cards with three-tier answers and source quote; cheat view (§4.5, §4.6) |
| 复习 Review | nothing | one card at a time, optional typed answer, reveal, four ratings with intervals; done and empty states (§4.7) |

**States drawn (20):** `today`, `first-run`, `today-edge`, `import-link`, `import-pdf`, `import-text`, `import-running`, `import-review`, `import-error`, `library`, `library-empty`, `lesson-read`, `lesson-open`, `lesson-deep`, `lesson-source`, `lesson-cheat`, `review-question`, `review-answer`, `review-done`, `review-empty`. The edge state `today-edge` combines 4-digit numbers, a 999+ badge, a long deck name, a long PDF title, a failed import, a pending-review import, a zero streak and a zero forecast day. Hover is drawn for a nav item, a library row, a lesson card header and a rating button. Widths 1280 and 390, light and dark, and font scale 1.25 at 390.
**Not in scope:** settings, search, card editing dialog (the 编辑 button opens a dialog that is a P1 design; see OD3), deck management, the PDF viewer page, theme toggle, any server UI not listed above.

## 2. State matrix

✓ = shown, — = absent. Undrawn cases name the decision that covers them.

| Block | today | first-run | today-edge | import-link / -pdf / -text | import-running | import-review | import-error | Undrawn cases |
|---|---|---|---|---|---|---|---|---|
| SH-NAV-BADGE | ✓ 23 | — | ✓ 999+ | ✓ 23 | ✓ 23 | ✓ 23 | ✓ 23 | loading: FD9 |
| TD-HEAD + TD-START | ✓ | — | ✓ | — | — | — | — | due = 0 with decks: FD10 |
| TD-STREAK / TD-FC | ✓ | — | ✓ | — | — | — | — | — |
| TD-DECKS / TD-RECENT | ✓ (4) / ✓ (3) | — | ✓ (4) / ✓ (3) | — | — | — | — | more than 3 recent: §5.6 |
| TD-EMPTY | — | ✓ | — | — | — | — | — | — |
| IM-FORM | — | — | — | ✓ mode per state | ✓ run busy | ✓ 重新萃取 | ✓ 重新萃取 | file chosen: FD11 |
| IM-LOG | — | — | — | ✓ placeholder | ✓ 3 ok + 1 run | ✓ 6 lines + sum | ✓ 1 err + sum | other errors: §5.9 |
| IM-DRAFTS | — | — | — | — | — | ✓ (4) | — | 0 drafts: FD12 |
| IM-ERR | — | — | — | — | — | — | ✓ | — |

| Block | library | library-empty | lesson-read | lesson-open | lesson-deep | lesson-source | lesson-cheat | Undrawn cases |
|---|---|---|---|---|---|---|---|---|
| LB-SUB + LB-IMPORT | ✓ | — | — | — | — | — | — | — |
| LB-GROUP | ✓ (4) | — | — | — | — | — | — | deck with no sources: FD13 |
| LB-EMPTY | — | ✓ | — | — | — | — | — | — |
| LS-SUM + LS-MAST | — | — | ✓ | ✓ | ✓ | ✓ | — | — |
| LS-CARD open (first card) | — | — | — | ✓ 一句话 | ✓ 深挖 | ✓ 要点 | — | several open cards: FD14 |
| LS-ORIG | — | — | — | — | — | ✓ | — | PDF source: §5.13 |
| LS-CHEAT | — | — | — | — | — | — | ✓ (5) | — |

| Block | review-question | review-answer | review-done | review-empty | Undrawn cases |
|---|---|---|---|---|---|
| SH-NAV-BADGE | ✓ 23 | ✓ 23 | — | — | — |
| RV-PROG | ✓ | ✓ | — | — | — |
| RV-INPUT + RV-REVEAL | ✓ | — | — | — | — |
| RV-MINE | — | ✓ | — | — | empty typed answer: RV-MINE absent (§4.7) |
| AN-* + RV-SRC + RV-RATES | — | ✓ | — | — | new card intervals: §5.16 |
| RV-KEYS | ✓ (1280 only) | ✓ (1280 only) | — | — | — |
| RV-DONE | — | — | ✓ | — | — |
| RV-EMPTY | — | — | — | ✓ | — |

## 3. Tokens and metrics

Sizes in CSS px at `--font-scale: 1`. Colors are tokens from `src/styles/tokens.css`; never paste a hex value anywhere else. Only font sizes scale with `--font-scale`; paddings, gaps, radii, control heights, the logo mark and the heatmap cell cap do not (FD5). Tints are written with `color-mix(in srgb, …)` exactly as below; the percentages are literal.

### 3.1 Tokens (copy verbatim into `src/styles/tokens.css`)

Light values apply by default; dark values apply under `@media (prefers-color-scheme: dark)` (FD16). The canvas switches them with `html[data-theme]` only to draw both themes.

| Token | Light | Dark |
|---|---|---|
| `--sx-bg` | `#fbfbfd` | `#0e1020` |
| `--sx-panel` | `#ffffff` | `#151a2e` |
| `--sx-soft` | `#f1f2f8` | `#1c2139` |
| `--sx-ink` | `#151826` | `#e8eaf6` |
| `--sx-mute` | `#5b6180` | `#9ca2c2` |
| `--sx-line` | `#e2e4ee` | `#2a2f4b` |
| `--sx-accent` | `#3341c2` | `#909aff` |
| `--sx-accent-soft` | `#e9ebfb` | `#232a52` |
| `--sx-on-accent` | `#ffffff` | `#151a2e` |
| `--sx-hl` | `#ffe24d` | `#8a7414` |
| `--sx-good` | `#1b7f53` | `#55d39b` |
| `--sx-warn` | `#a8530a` | `#f2a65e` |
| `--sx-bad` | `#b93a12` | `#ff8e6b` |
| `--sx-log-bg` | `#141729` | `#0a0c18` |
| `--sx-log-ink` | `#d9dcf2` | `#d9dcf2` |
| `--sx-log-key` | `#8f9bff` | `#8f9bff` |
| `--sx-log-ok` | `#62d6a0` | `#62d6a0` |
| `--sx-log-run` | `#ffd95a` | `#ffd95a` |
| `--sx-log-err` | `#ff8e6b` | `#ff8e6b` |
| `--sx-log-dim` | `#7d84a8` | `#7d84a8` |
| `--sx-shadow-nav` | `0 1px 2px rgba(21,24,38,.08)` | `0 1px 2px rgba(0,0,0,.4)` |
| `--sx-shadow-card` | `0 18px 36px -30px rgba(31,42,107,.55)` | `0 18px 36px -30px rgba(0,0,0,.9)` |
| `color-scheme` | `light` | `dark` |

Theme-independent tokens:

| Token | Value |
|---|---|
| `--font-scale` | `1` (the capture route sets `1.25` for the `scale125` family; no app UI changes it in P0) |
| `--sx-font-sans` | `"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif` |
| `--sx-font-serif` | `"Songti SC","STSong","Noto Serif SC",serif` |
| `--sx-font-mono` | `"SF Mono",Menlo,Consolas,monospace` |
| `--sx-text-xs` / `-sm` / `-md` / `-base` / `-lg` / `-xl` / `-num` | `calc(Npx * var(--font-scale))` with N = 12 / 13 / 14 / 15 / 16 / 22 / 34 |
| `--sx-radius-sm` / `-md` / `-lg` / `-xl` / `-pill` | 7px / 10px / 12px / 16px / 999px |

System fonts only: no web font is bundled. The target frames were rendered on macOS (PingFang SC, Songti SC, SF Mono); capture the implementation on macOS too, or re-render the targets on the capture machine first (§11).

### 3.2 Shared

| Item | Value |
|---|---|
| Page | `--sx-bg`; `--sx-font-sans` `--sx-text-base`, line-height 1.6, `--sx-ink`; `-webkit-font-smoothing: antialiased`; `box-sizing: border-box` everywhere |
| Screen title (TD-TITLE, IM-TITLE, LB-TITLE, LS-TITLE) | `--sx-font-serif` 700 `--sx-text-xl`, line-height 1.3, margin 0 |
| Small text | `--sx-text-sm`, `--sx-mute`, margin 0 |
| Header row (TD-HEAD, library and lesson headers) | flex, wrap, `space-between`, `align-items: flex-end`, gap 14px |
| Key-value row | flex, `space-between`, `align-items: baseline`, gap 12px |
| Two-column row | grid `repeat(2, minmax(0,1fr))`, gap 14px |
| Box | grid gap 12px, `align-content: start`, padding 14px 16px, 1px `--sx-line`, `--sx-radius-lg`, `--sx-panel` |
| Long text (FD6) | every one-column grid uses `grid-template-columns: minmax(0,1fr)`; every flex or grid child on the path to truncating text has `min-width: 0` |
| Truncation | one line, `overflow: hidden`, `text-overflow: ellipsis`, `white-space: nowrap` |
| Primary button | inline-flex, centered, gap 8px, min-height 44px, padding 0 18px, 1px transparent border, `--sx-radius-md`, `--sx-accent` fill, `--sx-on-accent`, 600 `--sx-text-base`, nowrap; hover `filter: brightness(1.08)`; disabled = `aria-disabled="true"`, opacity .55, default cursor |
| Ghost button | primary box with transparent fill, 1px `--sx-line` border, `--sx-ink` text |
| Button row | flex, wrap, gap 10px |
| Chip | inline-flex, `--sx-text-sm`, line-height 1.5, padding 4px 10px, pill, 1px `--sx-line`, `--sx-panel`, `--sx-ink`, nowrap |
| Progress bar | 8px high, pill, track `--sx-soft`, clipped; fill `--sx-accent`, pill ends, width = value % |
| Big number | `--sx-font-serif` 700 `--sx-text-num`, line-height 1, tabular numbers |
| List row | flex, `space-between`, `align-items: center`, gap 12px, padding 10px 12px, `--sx-radius-md`, `--sx-soft`; main part is a grid (title over meta) that takes the free width; hover `--sx-accent-soft` (clickable rows only) |
| Status text | 600 `--sx-text-xs`, nowrap; `data-state` ready `--sx-good`, running `--sx-warn`, failed `--sx-bad`, review `--sx-accent` |
| Empty block | grid gap 10px, `justify-items: start`, padding 32px 24px, 1px dashed `--sx-line`, `--sx-radius-lg`, `--sx-panel`; title `--sx-font-serif` 700 `calc(20px * var(--font-scale))`, line-height 1.3, margin 0; body `--sx-mute`, max-width 34em |
| Key cap | `--sx-font-mono` 600 11px, line-height 1.4, 1px currentColor border with a 2px bottom border, radius 5px, padding 0 5px, opacity .8 |
| Focus (not in frames) | `:focus-visible` outline 2px `--sx-accent`, offset 2px, on every focusable element |
| Motion (FD7) | none: no transitions, animations, spinners, skeletons or smooth scrolling |

### 3.3 Shell

| Element | Metrics |
|---|---|
| App grid (≥761px) | grid, columns 184px + `minmax(0,1fr)`, min-height 100vh (frames: 800px) |
| Sidebar (SH-SIDE) | flex column, gap 4px, padding 16px 10px, `--sx-soft`, right border 1px `--sx-line` |
| Logo (SH-LOGO) | flex, center, gap 10px, padding 4px 8px 14px; mark (SH-LOGO-MARK) 26×26, `--sx-radius-sm`, `--sx-accent`, glyph `--sx-font-serif` 700 12px, line-height 26px, centered, `--sx-on-accent`; name (SH-LOGO-NAME) `--sx-font-serif` 700 `calc(17px * var(--font-scale))`, line-height 1.2 |
| Nav item (SH-NAV-ITEM) | flex, `space-between`, center, gap 8px, padding 10px 12px, radius 9px, `--sx-text-base`, line-height 1.4, `--sx-mute`, nowrap; hover `--sx-panel` fill and `--sx-ink`; current `--sx-panel`, `--sx-ink`, 600, `--sx-shadow-nav` |
| Nav badge (SH-NAV-BADGE) | 600 `--sx-text-xs`, line-height 1.5, padding 1px 7px, pill, `--sx-accent`, `--sx-on-accent`, tabular numbers |
| Main (SH-MAIN) | flex column, gap 18px, padding 22px 28px 28px, `min-width: 0` |
| ≤760px (FD8) | app one column, rows `auto 1fr`, min-height 100vh (frames: 844px); sidebar becomes a top bar: row, padding 8px, no right border, bottom border 1px `--sx-line`, `overflow-x: auto` without a visible scrollbar; logo hidden; nav items padding 8px 12px and do not grow; main padding 16px |

### 3.4 Today

| Element | Metrics |
|---|---|
| Heatmap (TD-HEAT) | grid of 16 columns `minmax(0,20px)`, gap 3px, left aligned; 112 square cells, radius 3px; level 0 `--sx-soft`; 1 `color-mix(in srgb, var(--sx-accent) 30%, var(--sx-soft))`; 2 the same at 60%; 3 `--sx-accent` |
| Forecast (TD-FC) | flex, `align-items: flex-end`, gap 8px, height 96px. Column (TD-FC-COL): flex 1, column, `justify-content: flex-end`, center, gap 4px, `--sx-text-xs` `--sx-mute`. Value (TD-FC-VALUE): `--sx-ink`, line-height 1.2, tabular. Bar (TD-FC-BAR): full column width up to 26px, radius 5px 5px 2px 2px, `--sx-accent-soft` fill, 1px border `color-mix(in srgb, var(--sx-accent) 35%, transparent)`, height per §5.5; the first column's bar uses `--sx-accent` for fill and border |
| Deck row (TD-DECK-ROW) | grid gap 6px: key-value line, then the progress bar (TD-DECK-BAR). Left of the line: flex row, baseline, gap 6px, `min-width: 0`: name (TD-DECK-NAME, `--sx-ink`, truncates) then count (TD-DECK-COUNT, small, nowrap, never shrinks). Right: TD-DECK-PCT, small, nowrap, never shrinks |
| Lists in boxes | grid gap 8px |
| Recent row (TD-REC-ROW) | list row: TD-REC-TITLE truncates; TD-REC-META small, truncates; TD-REC-STATUS status text |

### 3.5 Import

| Element | Metrics |
|---|---|
| Form (IM-FORM) | grid gap 12px, padding 16px, 1.5px dashed `color-mix(in srgb, var(--sx-accent) 45%, var(--sx-line))`, `--sx-radius-lg`, fill `color-mix(in srgb, var(--sx-accent-soft) 45%, var(--sx-panel))` |
| Segment (IM-MODE, LS-VIEW) | inline-flex, left aligned, `--sx-soft` track, radius 9px, padding 3px, gap 2px; item padding 6px 12px, `--sx-radius-sm`, `--sx-text-md`, line-height 1.4, `--sx-mute`, nowrap; pressed `--sx-panel`, `--sx-ink`, 600 |
| Field | grid gap 6px: small label above the control |
| URL input (IM-URL) | `--sx-font-mono` `--sx-text-base`, line-height 1.5, padding 11px 12px, radius 9px, 1px `--sx-line`, `--sx-panel`, `--sx-ink`, value truncates |
| PDF drop zone (IM-PDF) | grid gap 4px, centered text, padding 22px 16px, 1px `--sx-line`, `--sx-radius-lg`, `--sx-panel`; IM-PDF-TITLE 600 `--sx-text-base`; IM-PDF-HINT small |
| Text area (IM-TEXT, RV-INPUT) | min-height 96px (RV-INPUT: 76px), `--sx-text-base`, line-height 1.6, padding 10px 12px, `--sx-radius-md`, 1px `--sx-line`, `--sx-soft`, text `--sx-ink`, placeholder `--sx-mute` |
| Options (IM-OPTS) | flex, wrap, center, gap 8px 16px, `--sx-text-md` `--sx-mute`; each option = label + select, gap 8px, nowrap. Select: `appearance: none`, min-height 36px, padding 0 10px, gap 10px, radius 8px, 1px `--sx-line`, `--sx-panel`, `--sx-ink`, `--sx-text-md`; caret = 6×6 box with 1.5px right and bottom borders in `--sx-mute`, `transform: translateY(-2px) rotate(45deg)`, 10px after the value |
| Log (IM-LOG) | `--sx-font-mono` `--sx-text-sm`, line-height 1.9, `--sx-log-bg`, `--sx-log-ink`, `--sx-radius-lg`, padding 14px 16px, min-height 190px, clipped. Line (IM-LOG-LINE): flex, gap 8px, nowrap. IM-LOG-STATUS 1.2em wide, centered: ok `--sx-log-ok`, run and warn `--sx-log-run`, err `--sx-log-err`. IM-LOG-KEY 6.5em wide, `--sx-log-key`. IM-LOG-DETAIL truncates. IM-LOG-TIME pushed to the right, `--sx-log-dim`, hidden at ≤760px. IM-LOG-SUM and IM-LOG-PH `--sx-log-dim`, wrapping |
| Drafts (IM-DRAFTS) | grid gap 10px; heading = header row with `align-items: center`: IM-DR-TITLE 600, IM-DR-HINT small |
| Draft row (IM-DR-ROW) | grid `auto minmax(0,1fr) auto`, gap 12px, `align-items: start`, padding 12px, 1px `--sx-line` (unverified: `--sx-bad`), `--sx-radius-md`, `--sx-panel`. IM-DR-CHECK 18×18, radius 5px, 1.5px `--sx-mute` border, margin-top 3px; checked: `--sx-accent` fill and border with a 5×9 check drawn by 2px `--sx-on-accent` right and bottom borders rotated 45°. IM-DR-Q 600 `--sx-text-base`, line-height 1.5. IM-DR-A small. IM-DR-QUOTE small, margin-top 4px, 2px `--sx-hl` left border, padding-left 8px (unverified: border and text `--sx-bad`). IM-DR-EDIT chip |
| Error help (IM-ERR) | grid gap 10px, `justify-items: start`, padding 12px 14px, `--sx-radius-md`, `--sx-text-md` `--sx-ink`, fill `color-mix(in srgb, var(--sx-bad) 10%, var(--sx-panel))` |

### 3.6 Library and lesson

| Element | Metrics |
|---|---|
| Group (LB-GROUP) | grid gap 8px; header: flex, baseline, `space-between`, gap 12px, padding 0 2px; LB-GROUP-NAME `--sx-font-serif` 700 `--sx-text-lg`, line-height 1.4; LB-GROUP-META small |
| Lesson grid | grid, columns 150px + `minmax(0,1fr)`, gap 20px, `align-items: start`; one column at ≤760px |
| TOC (LS-TOC) | grid gap 2px, `--sx-text-md`; LS-TOC-ITEM `--sx-mute`, padding 5px 8px, `--sx-radius-sm`, nowrap; its count `--sx-text-sm`, tabular, margin-left 4px. At ≤760px one flex row, gap 4px, `overflow-x: auto` without a visible scrollbar |
| Lesson body | grid gap 16px |
| Summary (LS-SUM) | grid gap 6px, padding 14px 16px, `--sx-radius-lg`, fill `color-mix(in srgb, var(--sx-hl) 22%, var(--sx-panel))`; LS-SUM-TITLE 600; ordered list, padding-left 1.3em, gap 2px |
| Mastery row (LS-MAST) | flex, wrap, center, gap 8px |
| Mastery chip (LS-MAST-ITEM, LS-CARD-MAST) | 600 `--sx-text-xs`, line-height 1.6, padding 2px 8px, pill, nowrap; level 2 fill `color-mix(in srgb, var(--sx-good) 16%, transparent)` text `--sx-good`; level 1 the same with `--sx-warn`; level 0 `--sx-soft` fill, `--sx-mute` text |
| Section (LS-SEC) | grid gap 8px; LS-SEC-TITLE `--sx-font-serif` 700 `--sx-text-lg`, line-height 1.4, margin 0 |
| Card (LS-CARD) | 1px `--sx-line`, `--sx-radius-lg`, `--sx-panel`, clipped. LS-CARD-HEAD: flex, `space-between`, center, gap 12px, padding 13px 16px, 600; hover `--sx-soft`; right group gap 8px, never shrinks. LS-CARD-DIFF `--sx-text-xs` 400 `--sx-accent`, letter-spacing 2px. LS-CARD-BODY grid gap 10px, padding 0 16px 14px |
| Answer tabs (AN-TABS) | flex, gap 4px, bottom border 1px `--sx-line`; AN-TAB padding 7px 10px, `--sx-text-md` `--sx-mute`, 2px transparent bottom border overlapping the line (margin-bottom −1px), nowrap; selected `--sx-accent`, 600, `--sx-accent` border |
| Pane (AN-PANE) | `--sx-text-base`; ordered list padding-left 1.3em, gap 4px; inline code `--sx-font-mono` .88em, `--sx-soft`, padding 1px 5px, radius 4px |
| Follow-ups (AN-FU) | flex, wrap, center, gap 8px; AN-FU-LABEL small; AN-FU-CHIP chip |
| Text button (LS-SRCBTN, LS-ORIG-LINK) | `--sx-text-sm`, `--sx-accent`, left aligned, no underline |
| Source quote (LS-ORIG) | grid gap 6px, padding 12px 14px, 3px `--sx-accent` left border, `--sx-soft`, radius 0 10px 10px 0, `--sx-text-md`; LS-ORIG-MARK `background: linear-gradient(transparent 58%, var(--sx-hl) 58%)`, padding 0 1px |
| Cheat table (LS-CHEAT) | 1px `--sx-line`, `--sx-radius-lg`, `--sx-panel`, clipped; LS-CHEAT-ROW grid `minmax(0,2fr) minmax(0,3fr)`, gap 14px, padding 10px 14px, 1px `--sx-line` top border except on the first row, `--sx-text-md`; LS-CHEAT-Q 600; at ≤760px one column with gap 2px |

### 3.7 Review

| Element | Metrics |
|---|---|
| Column | grid gap 16px, max-width 660px, full width below that, centered |
| Card (RV-CARD, RV-DONE, RV-EMPTY) | grid gap 14px, padding 22px (18px at ≤760px), 1px `--sx-line`, `--sx-radius-xl`, `--sx-panel`, `--sx-shadow-card`; RV-DONE centers its content and text |
| Question (RV-Q, RV-DONE-TITLE, RV-EMPTY-TITLE) | `--sx-font-serif` 700 `--sx-text-xl`, line-height 1.4, margin 0 |
| Progress (RV-PROG) | grid gap 6px: key-value line (RV-PROG-TEXT left, RV-PROG-DECK right, both small), then the progress bar RV-PROG-BAR |
| Typed answer (RV-MINE) | grid gap 4px, padding 10px 14px, 3px `--sx-line` left border, `--sx-soft`, radius 0 10px 10px 0, `--sx-text-md` |
| Ratings (RV-RATES) | grid `repeat(4, minmax(0,1fr))` (2 columns at ≤760px), gap 8px. RV-RATE: grid gap 2px, centered, padding 9px 6px, 1px `--sx-line`, `--sx-radius-md`, `--sx-panel`; hover border `--sx-accent`. RV-RATE-LABEL 700 `--sx-text-base`, line-height 1.4: rating 1 `--sx-bad`, 2 `--sx-warn`, 3 `--sx-good`, 4 `--sx-accent`. RV-RATE-INT `--sx-text-xs` `--sx-mute`, nowrap |
| Keyboard hints | RV-KEYS small, centered; RV-KEYS and RV-REVEAL-KBD (key cap inside RV-REVEAL) hidden at ≤760px |
| Done stats | flex, wrap, centered, gap 32px; RV-DONE-STAT grid gap 6px, centered: RV-DONE-NUM big number over RV-DONE-LABEL small; RV-DONE-HOME centered below |
| RV-EMPTY-BODY | `--sx-text-base`, `--sx-mute` |

## 4. Fidelity checklist

One row per element. **Copy** names the §6 keys (zh-CN only). **Never** lists what must not appear. Spec IDs match `data-spec` in the canvas and become `data-testid` in the app (§7.1). Frame names follow §11; `*` stands for every family that draws the state.

### 4.1 Shell — every frame

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| SH-APP | app grid (§3.3), `data-screen` = `today`, `import`, `library`, `lesson` or `review` | — | whole window | always | a header bar, a footer, a theme toggle, a user menu |
| SH-SIDE | sidebar at ≥761px, top bar at ≤760px (§3.3, FD8) | — | left column; top row when narrow | always | a collapse button, an avatar, a settings or help link, a search box |
| SH-LOGO | logo row: mark SH-LOGO-MARK and name SH-LOGO-NAME | `app.mark`, `app.name` | top of the sidebar | ≥761px only | a tagline, a version number, a logo image file |
| SH-NAV-ITEM | four nav items with `data-target` = `today`, `import`, `library`, `review` and `data-current` | `nav.today`, `nav.import`, `nav.library`, `nav.review` | in this order, below the logo | always; current = the screen's item, and lesson pages mark 资料库 (FD2) | icons, a fifth item, counts other than SH-NAV-BADGE |
| SH-NAV-BADGE | due badge inside the 今日 item, `data-count` = raw due count | §5.2 | right end of the 今日 item | due count > 0 (§5.2) | a badge on another item, a dot without a number, "99+" |
| SH-MAIN | main column (§3.3) holding the screen | — | right of the sidebar; below the top bar when narrow | always | a page title bar or breadcrumb outside the screen content |

### 4.2 Today — `*.today.*`, `*.first-run.*`, `*.today-edge.*`, `app-1280-hover.today.*`

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| TD-HEAD | header row: text stack (TD-DATE, TD-TITLE, TD-SUB) left, TD-START right | — | top of the screen | at least one source exists | a greeting, the user's name, a cost figure |
| TD-DATE | date line | `today.date` (§5.1) | first line; in first-run directly above TD-EMPTY | always on Today | a year, a clock time |
| TD-TITLE | screen title, one line, truncates | `today.title` (§5.3); FD10 when nothing is due | below TD-DATE | at least one source exists | an emoji, a second title line |
| TD-SUB | small line | `today.sub` (§5.3); FD10 when nothing is due | below TD-TITLE | due > 0; FD10 otherwise | a progress bar, a cost |
| TD-START | primary button | `today.start` | right end of the header; wraps below the text when narrow | due > 0 | a second primary button, a "skip" link |
| TD-STREAK | box: key-value line (label left; TD-STREAK-NUM and unit right), then TD-HEAT | `today.streak.label`, `today.streak.unit` | first two-column row, left | at least one source exists | a best-streak figure, month labels, weekday labels, a legend |
| TD-STREAK-NUM | big number | §5.4 | right end of the box header, followed by the unit | with TD-STREAK | — |
| TD-HEAT | 112 cells in 4 levels (§3.4, §5.4), `data-count="112"` | — | below the box header | with TD-STREAK | tooltips, labels, a legend, cell borders |
| TD-FC | box: key-value line (label left, TD-FC-TOTAL right), then seven TD-FC-COL | `today.forecast.label` | first two-column row, right | at least one source exists | axis lines, grid lines, a legend, a chart library's default styling |
| TD-FC-TOTAL | small total | `today.forecast.total` (§5.5) | right end of the box header | with TD-FC | — |
| TD-FC-COL | forecast column, `data-value`: TD-FC-VALUE on top, TD-FC-BAR, TD-FC-DAY at the bottom | `today.forecast.today`, `date.weekdays` (§5.5) | seven columns, today first | with TD-FC; TD-FC-BAR absent when the value is 0 | a bar for 0, dates instead of weekday names, hover tooltips |
| TD-DECKS | box: label, then one TD-DECK-ROW per deck | `today.decks.label` | second two-column row, left | at least one source exists | links, sort controls, a "view all" link |
| TD-DECK-ROW | deck row: TD-DECK-NAME, TD-DECK-COUNT, TD-DECK-PCT, then TD-DECK-BAR (`data-value` = mastery %) | `today.deck.count`, `today.deck.mastery` (§5.5) | deck creation order; every deck, including decks with 0 cards (FD13) | at least one source exists | due counts per deck, a color per deck, a wrapped percentage |
| TD-RECENT | box: label, then up to three TD-REC-ROW | `today.recent.label` | second two-column row, right | at least one source exists | a "view all" link, delete buttons |
| TD-REC-ROW | clickable list row, `data-state`: TD-REC-TITLE, TD-REC-META, TD-REC-STATUS | §5.6 | newest first | the three newest sources (§5.6) | progress bars, icons per kind, timestamps |
| TD-EMPTY | empty block: TD-EMPTY-TITLE, TD-EMPTY-BODY, TD-EMPTY-CTA (primary) | `today.empty.title`, `today.empty.body`, `today.empty.cta` | below TD-DATE | no source exists | the statistics boxes, an illustration, a sample-data button |

### 4.3 Import — `*.import-*`

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| IM-TITLE | screen title | `import.title` | top | always | a subtitle, a help link |
| IM-FORM | form box (§3.5): IM-MODE, the source field, IM-OPTS, IM-RUN | — | below the title | always | a cancel button, an "advanced" toggle |
| IM-MODE | segment: IM-MODE-LINK, IM-MODE-PDF, IM-MODE-TEXT (`data-mode` = `link`, `pdf`, `text`; `aria-pressed`) | `import.mode.link`, `import.mode.pdf`, `import.mode.text` | top of the form, in this order | always; `link` is pressed by default | a fourth mode (EPUB, video, image) |
| IM-SRC-LABEL | field label | `import.link.label` in link mode, `import.text.label` in text mode | above the source control | link and text modes | a required marker |
| IM-URL | URL input, monospace, value truncates; no placeholder when empty | — | below the label | link mode | a fetch preview, a paste button, a placeholder |
| IM-PDF | drop zone and file picker: IM-PDF-TITLE, IM-PDF-HINT | `import.pdf.title`, `import.pdf.hint`; a chosen file per FD11 | in place of the URL field | pdf mode | a file list, a page-range picker, an upload progress bar |
| IM-TEXT | multi-line text area with placeholder | `import.text.placeholder` | below the label | text mode | a character counter, a title field |
| IM-OPTS | options row: IM-OPT-DECK, IM-OPT-KIND, IM-OPT-SIZE, each a label and a native select showing IM-OPT-DECK-VALUE, IM-OPT-KIND-VALUE, IM-OPT-SIZE-VALUE | `import.opt.deck`, `import.opt.kind`, `import.opt.size`; values §5.8 | below the source field, in this order | always | a model picker, a cost estimate, a language picker |
| IM-RUN | primary button, `data-busy` | `import.run`, `import.run.busy`, `import.run.again` (§5.8) | last row of the form, left | always | a stop button, a second primary button |
| IM-LOG | dark log panel, `data-phase` = `link`, `pdf`, `text`, `running`, `review` or `error` | — | below the form | always | a copy button, a collapse toggle, a spinner |
| IM-LOG-PH | placeholder text | `import.log.placeholder` | inside IM-LOG | before the first run of the page | — |
| IM-LOG-LINE | one line per step, `data-status` = `ok`, `run`, `warn` or `err`: glyph IM-LOG-STATUS (✓ ⟳ ! ✗), step IM-LOG-KEY, IM-LOG-DETAIL, time IM-LOG-TIME | §5.7, §5.9 | step order (§5.7) | during and after a run | per-line percentages, clock timestamps, colors other than §3.5 |
| IM-LOG-SUM | summary line | `import.log.done`, `import.log.stopped` | after the last line | a run finished or stopped | a retry link inside the log |
| IM-DRAFTS | drafts section: IM-DR-TITLE and IM-DR-HINT, the IM-DR-ROW list, IM-DR-ACTIONS | `import.drafts.title`, `import.drafts.hint` | below the log | the source has pending drafts (§5.10) | select-all, filters, sorting, pagination |
| IM-DR-ROW | draft row, `data-verified`: checkbox IM-DR-CHECK (`role="checkbox"`, `aria-checked`, `data-checked`), question IM-DR-Q, answer IM-DR-A, quote IM-DR-QUOTE, chip IM-DR-EDIT | `import.drafts.quote`, `import.drafts.quote.missing`, `import.drafts.edit` | unverified rows first (§5.10) | every pending draft | difficulty dots, mastery chips, delete buttons, answer tabs |
| IM-DR-ACTIONS | button row: IM-DR-ADOPT (primary, `data-count`), IM-DR-OPEN (ghost) | `import.drafts.adopt`, `import.drafts.open` | after the last row | with IM-DRAFTS | a "discard all" button |
| IM-ERR | error help: IM-ERR-TEXT, then IM-ERR-SWITCH (ghost) | §5.9 | below the log | the source failed | a stack trace, a bare error code, a "report bug" button |

### 4.4 Library — `*.library.*`, `*.library-empty.*`, `app-1280-hover.library.*`

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| LB-TITLE | screen title | `library.title` | top left | always | — |
| LB-SUB | small line | `library.sub` (§5.11) | below LB-TITLE | at least one source exists | — |
| LB-IMPORT | primary button | `action.import` | right end of the header | at least one source exists | search, filters, sorting, a view toggle |
| LB-GROUP | deck section, `data-deck`: header (LB-GROUP-NAME left, LB-GROUP-META right), then rows | `library.group.meta` (§5.11) | deck creation order | decks with at least one source (FD13) | collapse toggles, deck menus |
| LB-ROW | clickable list row, `data-state`: LB-ROW-TITLE, LB-ROW-META, LB-ROW-STATUS | §5.11 | newest first inside the group | every source | delete or rename buttons, icons |
| LB-EMPTY | empty block: LB-EMPTY-TITLE, LB-EMPTY-BODY, LB-EMPTY-CTA (primary) | `library.empty.title`, `library.empty.body`, `action.import` | below LB-TITLE | no source exists | LB-SUB, LB-IMPORT, an illustration |

### 4.5 Lesson, read view — `*.lesson-read.*`, `*.lesson-open.*`, `*.lesson-deep.*`, `*.lesson-source.*`, `app-1280-hover.lesson-read.*`, `app-390-scale125.lesson-open.dark`

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| LS-CRUMB | breadcrumb text | `lesson.crumb` | header, first line | both views | a back arrow, more levels, links styled as a nav bar |
| LS-TITLE | screen title; wraps | the source title | below LS-CRUMB | both views | truncation |
| LS-SRC | source line | `lesson.source` (§5.12) | below LS-TITLE | both views | the URL scheme, a favicon |
| LS-VIEW | segment: LS-VIEW-READ, LS-VIEW-CHEAT (`aria-pressed`) | `lesson.view.read`, `lesson.view.cheat` | right end of the header; wraps below when narrow | both views | a third view, a print button |
| LS-TOC | section list: LS-TOC-ITEM (`data-section`) = section title and card count | — | left column at ≥761px; one scrolling row above the body when narrow | both views | per-section progress, an active-item highlight |
| LS-SUM | summary box: LS-SUM-TITLE, then exactly three LS-SUM-ITEM | `lesson.summary.title` | top of the body | read view | more or fewer than three items |
| LS-MAST | row: three LS-MAST-ITEM (levels 2, 1, 0), then LS-MAST-TOTAL | `lesson.mastery.mastered`, `lesson.mastery.learning`, `lesson.mastery.new`, `lesson.mastery.total` (§5.12) | below LS-SUM | read view | a progress bar, percentages |
| LS-SEC | section, `data-section`: LS-SEC-TITLE, then its cards | — | source order | read view | section numbers, counts in the title |
| LS-CARD | card, `data-card`, `data-open`; head LS-CARD-HEAD (button, `aria-expanded`) = question LS-CARD-Q, dots LS-CARD-DIFF (`data-value`), chip LS-CARD-MAST | `mastery.2`, `mastery.1`, `mastery.0` (§5.12) | card order inside the section | every card; all closed on load (FD14) | a chevron icon, a bookmark, an edit button |
| LS-CARD-BODY | open card body: AN-TABS, AN-PANE, AN-FU, LS-SRCBTN, LS-ORIG | — | below the head | the card is open | a rating row, a "mark as known" button |
| LS-SRCBTN | text button, `data-open` | `lesson.source.open`, `lesson.source.close` (§5.13) | after AN-FU | the card is open | an icon |
| LS-ORIG | quote block: LS-ORIG-META, LS-ORIG-TEXT containing LS-ORIG-MARK, then LS-ORIG-LINK | `lesson.orig.meta`, `lesson.orig.meta.unverified`, `lesson.orig.web`, `lesson.orig.pdf` (§5.13) | after LS-SRCBTN | the source is open | a full-page source view, page thumbnails |

### 4.6 Answer block — shared by the lesson card and the review card (FD15)

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| AN-TABS | tab list: three AN-TAB (`data-tab` = `one`, `pts`, `deep`; `role="tab"`, `aria-selected`) | `answer.tab.one`, `answer.tab.pts`, `answer.tab.deep` | top of the answer block | open lesson card; review answer state | a fourth tab, icons |
| AN-PANE | tab panel, `data-pane`: `one` = paragraph; `pts` = ordered list; `deep` = paragraph with inline code for backticked spans | card text | below the tabs | with AN-TABS; `one` selected on open | headings, images, code blocks, Markdown tables |
| AN-FU | follow-ups: AN-FU-LABEL, then one AN-FU-CHIP per follow-up question | `answer.followups` | below the pane | the card has follow-up questions | an input box, an "ask AI" button |

### 4.7 Lesson, cheat view — `*.lesson-cheat.*`

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| LS-CHEAT | table: one LS-CHEAT-ROW per card = LS-CHEAT-Q and LS-CHEAT-A (the one-sentence answer) | card text | section order, then card order | cheat view | a header row, section rows, mastery chips, tabs |
| LS-CHEAT-NOTE | small note | `lesson.cheat.note` | below the table | cheat view | — |

### 4.8 Review — `*.review-*`, `app-1280-hover.review-answer.*`, `app-390-scale125.review-answer.dark`

| ID | Element | Copy | Order and position | Shown when | Never |
|---|---|---|---|---|---|
| RV-PROG | progress: RV-PROG-TEXT left, RV-PROG-DECK right, then RV-PROG-BAR (`data-value` = cards done) | `review.progress`, `review.deck` (§5.15) | top of the column | question and answer states | a timer, an exit button |
| RV-CARD | card, `data-revealed`: RV-Q, then the question part or the answer part | — | below RV-PROG | question and answer states | a flip animation, a skip button |
| RV-Q | question | card question | top of the card | question and answer states | difficulty dots, a mastery chip |
| RV-INPUT-LABEL | small label | `review.input.label` | below RV-Q | question state | — |
| RV-INPUT | optional text area, empty, no placeholder | — | below the label | question state | a submit button, a character counter |
| RV-REVEAL | primary button with the key cap RV-REVEAL-KBD | `review.reveal`, `review.reveal.key` | below RV-INPUT, left | question state; the key cap at ≥761px only | a second button |
| RV-MINE | typed-answer echo: RV-MINE-LABEL, RV-MINE-TEXT | `review.mine` | first in the answer part, above AN-TABS | answer state, and the typed text is not blank (§5.15) | a correctness verdict, a score |
| RV-SRC | source line | `review.source` (§5.15) | after AN-FU | answer state | a link |
| RV-RATES | four RV-RATE (`data-rating` = 1–4), each RV-RATE-LABEL over RV-RATE-INT | `review.rate.1` … `review.rate.4`, `review.rate.interval` (§5.16) | below the card; four columns, 2 × 2 when narrow | answer state | a fifth button, undo, suspend |
| RV-KEYS | keyboard hint | `review.keys` | last, centered | question and answer states, ≥761px | — |
| RV-DONE | done card: RV-DONE-TITLE, three RV-DONE-STAT (RV-DONE-NUM over RV-DONE-LABEL), RV-DONE-HOME (primary) | `review.done.title`, `review.done.count`, `review.done.good`, `review.done.tomorrow`, `action.home` | top of the column | the session's queue is finished | confetti, a share button, a "review more" button |
| RV-EMPTY | empty card: RV-EMPTY-TITLE, RV-EMPTY-BODY, then RV-EMPTY-IMPORT (primary) and RV-EMPTY-HOME (ghost) | `review.empty.title`, `review.empty.next`, `review.empty.import`, `action.import`, `action.home` (§5.15) | top of the column | nothing is due when the screen opens | RV-PROG, RV-KEYS |

## 5. Derivation rules

Each rule is a first-match list implemented by one pure function: display rules (text, order, visibility, bar heights) in `src/lib/derive/`, data rules (the counts of 5.2, 5.4, 5.5 and 5.18, the queue of 5.15, the intervals of 5.16, the levels of 5.17) in `src/lib/srs/` and `src/lib/view/`. Tests feed them data and compare the results. "Card" means an adopted card or a pending draft unless a rule says otherwise; discarded drafts never count.

5.1 **Formats.** Integers use en-US grouping (`1,284`; none below 1,000). Percentages are integers (`Math.round`). Durations in the log are seconds with one decimal and `s` (`46.8s`). Cost is `$` with two decimals (`$0.31`). Sizes are KB or MB with one decimal. Dates use `date.monthDay` (`12 月 1 日`) in the current year and `date.yearMonthDay` otherwise; TD-DATE uses `today.date` with the weekday from `date.weekdays`. A day is the local calendar day of the machine running the app (OD2), starting at 00:00. Composite meta lines join their parts with `" · "` (space, U+00B7, space). Templates keep the spaces written in §6.

5.2 **Due count and nav badge.** `reviewDue` = adopted cards in state Learning, Relearning or Review whose due time is before the end of today. `newToday` = min(daily new limit − new cards first rated today, adopted cards in state New) (OD4). `due` = `reviewDue` + `newToday`. SH-NAV-BADGE: absent when `due` = 0; text `nav.badge.overflow` when `due` > 999; else the number; `data-count` = `due`.

5.3 **Today header.** First match: no source → TD-EMPTY instead of the header and boxes; `due` = 0 → FD10; else TD-TITLE `today.title` (`due`), TD-SUB `today.sub` with `review` = `reviewDue`, `new` = `newToday`, `minutes` = ceil(`due` × 30 / 60).

5.4 **Streak and heatmap.** A day counts when at least one rating happened in it. Streak = consecutive counted days ending today, or ending yesterday when today has no rating yet; otherwise 0. Heatmap: 112 cells filled left to right, then top to bottom; cell `i` (0-based) is the day today − 111 + `i`, so the last cell is today. Level by ratings that day: 0 → 0; 1–9 → 1; 10–29 → 2; 30 or more → 3.

5.5 **Forecast and decks.** Column 0 is today with value `due` (§5.2) and day `today.forecast.today`; columns 1–6 are the next six days with the number of adopted cards due that day and the weekday from `date.weekdays`. Bar height in px = max(4, round(value / largest value × 64)); value 0 → no bar, the value label `0` stays. TD-FC-TOTAL = sum of the seven values. Deck rows: every deck in creation order (FD13) with `today.deck.count` (cards of the deck, §5.18) and `today.deck.mastery` (§5.17); TD-DECK-BAR width = the same percentage.

5.6 **Recent imports.** The three newest sources by import time, any status; more are not shown and nothing says so. TD-REC-META parts, first match: running PDF → `source.kind.pdf`, `source.pages`; failed → kind, short reason (§5.9); else → kind, `source.cards`. Status text by `data-state`: `ready` `source.status.ready`, `running` `source.status.running`, `failed` `source.status.failed`, `review` `source.status.review`. A click on a row (here and in the library) opens `/lesson/{{id}}` when ready, else `/import?source={{id}}`.

5.7 **Import log.** Steps by mode: link = fetch, extract, classify, distill, verify, lesson; pdf = read, extract, classify, distill, verify, lesson; text = extract, classify, distill, verify, lesson (keys `import.step.*`). A line appears when its step starts, with status `run` and no time; when the step ends it becomes `ok`, `warn` or `err` and shows its duration. Steps after a failure never appear. Details: fetch `import.log.fetch` (`name` = last URL path segment, else the host; `kb` = response size); read `import.log.read`; extract `import.log.extract.web` for web pages, `import.log.extract` otherwise (`chars` = non-whitespace characters, `sections` = source sections found); classify `import.log.classify.qa` or `import.log.classify.article`; distill while running `import.log.distill.running`, then `import.log.distill`; verify `import.log.verify` when every quote passed (`ok`), else `import.log.verify.warn` (`warn`); lesson `import.log.lesson`; failures §5.9. Summary: finished → `import.log.done` (`seconds` = whole run, `cost` = §5.8 cost); failed → `import.log.stopped`.

5.8 **Import form.** IM-OPT-DECK-VALUE options: `import.deck.auto`, then deck names in creation order; selected = the deck of the previous import, else `import.deck.auto` (the classify step then names the deck; an existing deck with the same trimmed, case-insensitive name is reused). IM-OPT-KIND-VALUE options: `import.kind.auto` (selected), `material.qa`, `material.article`. IM-OPT-SIZE-VALUE options: `import.size.small`, `import.size.standard` (selected), `import.size.large` (card targets in plan P0-08; no UI effect). IM-RUN, first match: a run of this source is in progress → `import.run.busy`, `data-busy="true"`, `aria-disabled="true"`; the page shows a finished or failed source and the form still holds its input → `import.run.again`; else `import.run`. IM-RUN is also `aria-disabled="true"` when link mode holds no absolute `http(s)` URL, pdf mode has no file, or text mode holds fewer than 200 non-whitespace characters. Cost = Σ over the run's API calls (including the one-shot correction retry calls) of ((`prompt_tokens` − `cached_tokens`) × input price + `cached_tokens` × cache-read price + `completion_tokens` × output price + `cache_write_tokens` × cache-write price), where `cached_tokens` = `prompt_tokens_details.cached_tokens`, `cache_write_tokens` = `prompt_tokens_details.cache_write_tokens` (0 when absent), and prices are per million tokens in `src/lib/distill/pricing.ts`.

5.9 **Failures.** First match decides the reason. The failed step's line gets status `err` and the detail key; IM-ERR-TEXT shows the text key; IM-ERR-SWITCH shows only where the table says yes and the mode is link; the short reason feeds §5.6. A failed run keeps no drafts.

| Reason | When | Step | Log detail | IM-ERR-TEXT | Switch | Short reason |
|---|---|---|---|---|---|---|
| `no-key` | `OPENAI_API_KEY` is not set when the run starts (checked before any work) | the mode's first step | `import.log.err.noKey` | `import.error.noKey` | no | `source.reason.noKey` |
| `login` | HTTP 401 or 403 | fetch | `import.log.err.login` | `import.error.login` | yes | `source.reason.login` |
| `unreachable` | network error, 15-second timeout, or another HTTP status ≥ 400 | fetch | `import.log.err.network`, `import.log.err.timeout` or `import.log.err.http` | `import.error.unreachable` | yes | `source.reason.unreachable` |
| `too-large` | PDF over 300 pages or 30 MB (OD6) | read | `import.log.err.tooLarge` | `import.error.tooLarge` | no | `source.reason.tooLarge` |
| `scanned` | PDF text layer under 200 characters | extract | `import.log.err.scanned` | `import.error.scanned` | no | `source.reason.scanned` |
| `thin` | web page under 200 characters after extraction | extract | `import.log.err.thin` | `import.error.thin` | yes | `source.reason.thin` |
| `api` | an OpenAI-compatible API call still fails after the SDK's retries, or its output still fails JSON/schema validation after the one correction retry | the step that called it | `import.log.err.api` | `import.error.api` | no | `source.reason.api` |
| `empty` | the distill step returns zero cards (FD12) | distill | `import.log.err.empty` | `import.error.empty` | no | `source.reason.empty` |
| `unexpected` | anything else | the step that failed | `import.log.err.unexpected` (`name` = error class, never a stack) | `import.error.unexpected` | no | `source.reason.unexpected` |

5.10 **Drafts.** Rows = the source's pending drafts, unverified first, then in generation order. A draft is verified when its quote, after normalizing both texts (NFKC, whitespace collapsed, full-width and half-width punctuation unified, case folded), is a substring of the extracted source text. Checked by default = verified. IM-DR-TITLE count = `total` (number of pending drafts). IM-DR-ADOPT count = `total` − unchecked rows, updated on every toggle; with live data this equals the checked rows (the fixture passes `total` = 34 with four rows, §0). Count 0 → IM-DR-ADOPT `aria-disabled="true"`. IM-DR-A = the one-sentence answer. IM-DR-QUOTE = `import.drafts.quote` or, unverified, `import.drafts.quote.missing`, followed by the quote.

5.11 **Library.** LB-SUB: `sources` = all sources, `decks` = groups shown. Groups: decks with at least one source, in creation order (FD13); LB-GROUP-META `library.group.meta` (cards §5.18, mastery §5.17). Rows newest first. LB-ROW-META parts: kind; `source.cards` when the status is ready or review; the import date (§5.1). LB-ROW-STATUS and clicks as §5.6.

5.12 **Lesson.** LS-CRUMB `lesson.crumb`. LS-SRC `lesson.source`: `origin` = for web the URL without scheme, `www.`, query, hash and trailing slash; for PDF the file name; for text `lesson.origin.text`. `type` = `material.qa` or `material.article`; `date` per §5.1. Lesson sections come from the lesson step, in source order; a section without cards is not shown. LS-TOC-ITEM = section title and its card count. LS-MAST counts the source's cards by level (§5.17); LS-MAST-TOTAL counts all of them. LS-CARD-DIFF = `●` repeated by difficulty (1–3) then `○` up to three. LS-CARD-MAST = `mastery.<level>`.

5.13 **Source quotes.** `where` = `source.where.section` (n = 1-based index and title of the source section that holds the quote, as found by extraction) for web and text; `source.where.page` (page where the quote starts) for PDF. LS-SRCBTN: closed `lesson.source.open`, open `lesson.source.close`. LS-ORIG-META: verified `lesson.orig.meta`; adopted although unverified `lesson.orig.meta.unverified`. LS-ORIG-TEXT: up to 60 characters before the quote, the quote in LS-ORIG-MARK, up to 60 after, each side cut back to a sentence end (`。！？.!?`) when one lies inside the window; unverified → the quote alone, without LS-ORIG-MARK. LS-ORIG-TEXT renders a safe Markdown subset for `before`, the quote (inside LS-ORIG-MARK) and `after`: strong/em (`**`/`__`/`*`/`_` at word boundaries), inline code, fenced and indented code blocks, blockquote, and ordered/unordered lists; styling uses project tokens (mono font/panel/line/accent) and adds no dependency. Images, raw HTML and scripts are never rendered; links keep only their text; a leading duplicate section title is removed from the quote; when `after` is only a heading it is not shown; edge footnote/png residue is trimmed. The stored quote and verification remain unchanged; a quote starts at a clean sentence start, ends at a sentence end, and `after` never crosses a section heading. LS-ORIG-LINK, first match: text source → absent; PDF → `lesson.orig.pdf`, `href` `/files/{{sourceId}}.pdf#page={{page}}`; web, verified → `lesson.orig.web`, `href` = source URL without its existing fragment + `#:~:text=` + the entire verified quotation encoded as a single text-fragment value, for every quotation length; web, unverified → the plain source URL. Links open a new tab with `rel="noopener noreferrer"`.

5.14 **Cheat view.** One row per card in section order, then card order: question and one-sentence answer.

5.15 **Review session.** The queue is fixed when the screen opens (OD5): `reviewDue` cards, oldest due first, then `newToday` new cards in import order. `total` = queue length; `index` = 1-based position of the current card. A card rated 1 is appended once more at the end of the queue and `total` grows by 1. RV-PROG-TEXT `review.progress`; RV-PROG-DECK `review.deck` (deck name, lesson section title); RV-PROG-BAR `data-value` = `index` − 1, width (`index` − 1) / `total`. RV-MINE: shown when the typed text is not blank after trimming; shown verbatim; never stored or sent. RV-SRC `review.source` (source title, `where` §5.13). Done: `count` = distinct cards rated in the session; `good` = those whose first rating in the session was 3 or 4; `tomorrow` = adopted cards due tomorrow. Empty (queue empty on open): RV-EMPTY-BODY = `review.empty.next` (`count` = cards due tomorrow) when that count is above 0, followed by `review.empty.import`.

5.16 **Ratings and intervals.** Scheduling uses a fixed Ebbinghaus ladder: 10 minutes (relearn), 1, 3, 8, 15, 30, 60, 120, 240 and 365 days (cap). A card's ladder index (0–9) is stored in `learning_steps`; `stability` and `scheduled_days` store the tier's days (0 for the 10-minute tier); `state` is 0 New, 1 Learning, 2 Review or 3 Relearning. New cards start at the 1-day tier. Preview for a card at tier i: rating 1 → 10 minutes; rating 2 → stay at tier i; rating 3 → tier i+1; rating 4 → skip to tier i+2; the cap never exceeds 365 days. New cards therefore preview 10 minutes / 1 day / 3 days / 8 days. Rating 1 moves a Review card to Relearning and a New/Learning card to Learning; staying at 10 minutes keeps Learning or Relearning; moving to a day tier is Review. Interval = due − now, formatted as before: under 60 minutes → `interval.minutes` (rounded, at least 1); under 24 hours → `interval.hours`; under 30 days → `interval.days`; under 365 days → `interval.months` (days / 30, rounded); else `interval.years` (one decimal, `.0` dropped). RV-RATE-INT = `review.rate.interval` with `key` = the rating.

5.17 **Mastery.** Level 0 (未学): never rated, including pending drafts. Level 1 (学习中): state Learning or Relearning, or state Review with stability under 21 days. Level 2 (已掌握): state Review with stability of 21 days or more. A deck's or lesson's mastery % = round(100 × level-2 cards / all cards); 0 cards → 0.

5.18 **Source status and counts.** First match: the pipeline is running → `running`; it stopped with a failure → `failed`; at least one draft is pending → `review`; else `ready`. `progress` = 10 when extraction ends, then 10 + 80 × finished distill chunks / all chunks, 95 after verification, 100 at the end. `pending` = pending drafts. `cards` = adopted cards + pending drafts. `page` / `pages` (running PDF) = last page of the chunk being distilled / page count.

## 6. Copy

zh-CN only; there is no other locale and no i18n framework. `src/copy/zh-CN.ts` exports one flat object whose keys are exactly the keys below (a key may be a prefix of another, so do not nest) and a `t(key, vars)` helper that replaces each `{{name}}`; numbers and dates are formatted (§5.1) before they are passed in. No component contains a CJK string literal. Values are written in inline code; spaces inside them are part of the string.

### 6.1 Keys (all new)

| Key | zh-CN | Where |
|---|---|---|
| `app.name` | `时习` | SH-LOGO-NAME |
| `app.mark` | `习` | SH-LOGO-MARK |
| `nav.today` | `今日` | SH-NAV-ITEM |
| `nav.import` | `导入` | SH-NAV-ITEM |
| `nav.library` | `资料库` | SH-NAV-ITEM |
| `nav.review` | `复习` | SH-NAV-ITEM |
| `nav.badge.overflow` | `999+` | SH-NAV-BADGE |
| `action.import` | `导入资料` | LB-IMPORT, LB-EMPTY-CTA, RV-EMPTY-IMPORT |
| `action.home` | `回到今日` | RV-DONE-HOME, RV-EMPTY-HOME |
| `date.monthDay` | `{{month}} 月 {{day}} 日` | LB-ROW-META, LS-SRC |
| `date.yearMonthDay` | `{{year}} 年 {{month}} 月 {{day}} 日` | LB-ROW-META, LS-SRC |
| `date.weekdays` | `周一,周二,周三,周四,周五,周六,周日` | TD-DATE, TD-FC-DAY (an array of seven strings in code) |
| `source.kind.web` | `网页` | TD-REC-META, LB-ROW-META |
| `source.kind.pdf` | `PDF` | TD-REC-META, LB-ROW-META |
| `source.kind.text` | `文本` | TD-REC-META, LB-ROW-META |
| `source.cards` | `{{count}} 张卡` | TD-REC-META, LB-ROW-META |
| `source.pages` | `第 {{page}}/{{pages}} 页` | TD-REC-META |
| `source.status.ready` | `已就绪` | TD-REC-STATUS, LB-ROW-STATUS |
| `source.status.running` | `萃取中 {{progress}}%` | TD-REC-STATUS, LB-ROW-STATUS |
| `source.status.failed` | `失败` | TD-REC-STATUS, LB-ROW-STATUS |
| `source.status.review` | `待审 {{pending}}` | TD-REC-STATUS, LB-ROW-STATUS |
| `source.reason.noKey` | `缺少 API 密钥` | TD-REC-META (§5.9) |
| `source.reason.login` | `页面需要登录` | TD-REC-META (§5.9) |
| `source.reason.unreachable` | `网页打不开` | TD-REC-META (§5.9) |
| `source.reason.tooLarge` | `PDF 太大` | TD-REC-META (§5.9) |
| `source.reason.scanned` | `扫描版 PDF` | TD-REC-META (§5.9) |
| `source.reason.thin` | `正文太少` | TD-REC-META (§5.9) |
| `source.reason.api` | `API 错误` | TD-REC-META (§5.9) |
| `source.reason.empty` | `没有可出题内容` | TD-REC-META (§5.9) |
| `source.reason.unexpected` | `意外错误` | TD-REC-META (§5.9) |
| `source.where.section` | `第 {{n}} 节「{{title}}」` | LS-SRCBTN, LS-ORIG-META, RV-SRC |
| `source.where.page` | `第 {{page}} 页` | LS-SRCBTN, LS-ORIG-META, RV-SRC |
| `material.qa` | `面试题集` | IM-OPT-KIND-VALUE, LS-SRC |
| `material.article` | `知识文章` | IM-OPT-KIND-VALUE, LS-SRC |
| `mastery.0` | `未学` | LS-CARD-MAST |
| `mastery.1` | `学习中` | LS-CARD-MAST |
| `mastery.2` | `已掌握` | LS-CARD-MAST |
| `today.date` | `{{month}} 月 {{day}} 日 · {{weekday}}` | TD-DATE |
| `today.title` | `今天有 {{due}} 张卡片该复习了` | TD-TITLE |
| `today.sub` | `{{review}} 张复习 + {{new}} 张新卡 · 预计 {{minutes}} 分钟` | TD-SUB |
| `today.start` | `开始今日一练` | TD-START |
| `today.streak.label` | `连续学习` | TD-STREAK |
| `today.streak.unit` | `天` | TD-STREAK |
| `today.forecast.label` | `记忆预报 · 未来 7 天到期` | TD-FC |
| `today.forecast.total` | `共 {{count}} 张` | TD-FC-TOTAL |
| `today.forecast.today` | `今天` | TD-FC-DAY |
| `today.decks.label` | `主题掌握度` | TD-DECKS |
| `today.deck.count` | `{{count}} 张` | TD-DECK-COUNT |
| `today.deck.mastery` | `掌握 {{pct}}%` | TD-DECK-PCT |
| `today.recent.label` | `最近导入` | TD-RECENT |
| `today.empty.title` | `欢迎使用时习` | TD-EMPTY-TITLE |
| `today.empty.body` | `导入第一份资料：粘贴一个网页链接，或者上传一份 PDF。时习会把它整理成课程页和问答卡。` | TD-EMPTY-BODY |
| `today.empty.cta` | `导入第一份资料` | TD-EMPTY-CTA |
| `import.title` | `导入资料` | IM-TITLE |
| `import.mode.link` | `链接` | IM-MODE-LINK |
| `import.mode.pdf` | `PDF` | IM-MODE-PDF |
| `import.mode.text` | `粘贴正文` | IM-MODE-TEXT |
| `import.link.label` | `网页链接` | IM-SRC-LABEL |
| `import.text.label` | `直接粘贴正文` | IM-SRC-LABEL |
| `import.text.placeholder` | `网页抓不到时，把正文复制到这里` | IM-TEXT |
| `import.pdf.title` | `把 PDF 拖到这里` | IM-PDF-TITLE |
| `import.pdf.hint` | `或点击选择文件 · 仅支持文字版 PDF` | IM-PDF-HINT |
| `import.opt.deck` | `归入主题` | IM-OPT-DECK |
| `import.opt.kind` | `识别方式` | IM-OPT-KIND |
| `import.opt.size` | `卡片数量` | IM-OPT-SIZE |
| `import.deck.auto` | `自动归类` | IM-OPT-DECK-VALUE |
| `import.kind.auto` | `自动识别` | IM-OPT-KIND-VALUE |
| `import.size.small` | `精简` | IM-OPT-SIZE-VALUE |
| `import.size.standard` | `标准` | IM-OPT-SIZE-VALUE |
| `import.size.large` | `详尽` | IM-OPT-SIZE-VALUE |
| `import.run` | `开始萃取` | IM-RUN |
| `import.run.busy` | `萃取中…` | IM-RUN |
| `import.run.again` | `重新萃取` | IM-RUN |
| `import.log.placeholder` | `编译日志会显示在这里：抓取 → 清洗 → 识别 → 萃取 → 校验 → 生成课程页` | IM-LOG-PH |
| `import.step.fetch` | `抓取页面` | IM-LOG-KEY |
| `import.step.read` | `读取文件` | IM-LOG-KEY |
| `import.step.extract` | `提取正文` | IM-LOG-KEY |
| `import.step.classify` | `识别素材` | IM-LOG-KEY |
| `import.step.distill` | `萃取卡片` | IM-LOG-KEY |
| `import.step.verify` | `引用校验` | IM-LOG-KEY |
| `import.step.lesson` | `生成课程页` | IM-LOG-KEY |
| `import.log.fetch` | `{{name}} · {{kb}} KB` | IM-LOG-DETAIL |
| `import.log.read` | `{{name}} · {{pages}} 页` | IM-LOG-DETAIL |
| `import.log.extract.web` | `去除导航与广告 · {{chars}} 字 · {{sections}} 个章节` | IM-LOG-DETAIL |
| `import.log.extract` | `{{chars}} 字 · {{sections}} 个章节` | IM-LOG-DETAIL |
| `import.log.classify.qa` | `面试题集 · 检测到 {{count}} 道题` | IM-LOG-DETAIL |
| `import.log.classify.article` | `知识文章 · {{count}} 个章节` | IM-LOG-DETAIL |
| `import.log.distill.running` | `第 {{chunk}}/{{chunks}} 块 · 已生成 {{count}} 张` | IM-LOG-DETAIL |
| `import.log.distill` | `{{count}} 张（{{qa}} 问答 + {{facts}} 知识点）` | IM-LOG-DETAIL |
| `import.log.verify` | `{{passed}}/{{total}} 通过` | IM-LOG-DETAIL |
| `import.log.verify.warn` | `{{passed}}/{{total}} 通过 · {{failed}} 张需要你确认` | IM-LOG-DETAIL |
| `import.log.lesson` | `目录 {{sections}} 节 · 三句话总结` | IM-LOG-DETAIL |
| `import.log.done` | `完成 · 用时 {{seconds}}s · 本次花费 ${{cost}}` | IM-LOG-SUM |
| `import.log.stopped` | `已停止 · 没有生成卡片` | IM-LOG-SUM |
| `import.log.err.noKey` | `缺少 OPENAI_API_KEY` | IM-LOG-DETAIL |
| `import.log.err.login` | `HTTP {{status}} · 页面可能需要登录` | IM-LOG-DETAIL |
| `import.log.err.network` | `连接失败` | IM-LOG-DETAIL |
| `import.log.err.timeout` | `超时（15 秒）` | IM-LOG-DETAIL |
| `import.log.err.http` | `HTTP {{status}}` | IM-LOG-DETAIL |
| `import.log.err.tooLarge` | `{{pages}} 页 · {{mb}} MB · 超过上限` | IM-LOG-DETAIL |
| `import.log.err.scanned` | `没有文字层 · 可能是扫描版` | IM-LOG-DETAIL |
| `import.log.err.thin` | `正文只有 {{chars}} 字` | IM-LOG-DETAIL |
| `import.log.err.api` | `API 错误 · {{code}}` | IM-LOG-DETAIL |
| `import.log.err.empty` | `没有找到可以出题的内容` | IM-LOG-DETAIL |
| `import.log.err.unexpected` | `意外错误 · {{name}}` | IM-LOG-DETAIL |
| `import.error.noKey` | `没有生成卡片。还没有配置 OpenAI 兼容密钥：在项目根目录的 .env.local 里写入 OPENAI_API_KEY，然后重启应用。` | IM-ERR-TEXT |
| `import.error.login` | `没有生成卡片。这个页面可能需要登录：在浏览器里复制正文，改用「粘贴正文」导入。` | IM-ERR-TEXT |
| `import.error.unreachable` | `没有生成卡片。这个网页打不开：检查链接是否正确，或者在浏览器里复制正文，改用「粘贴正文」导入。` | IM-ERR-TEXT |
| `import.error.tooLarge` | `没有生成卡片。这份 PDF 超过 300 页或 30 MB，请拆分后再导入。` | IM-ERR-TEXT |
| `import.error.scanned` | `没有生成卡片。这份 PDF 没有文字层，可能是扫描版；目前只支持文字版 PDF。` | IM-ERR-TEXT |
| `import.error.thin` | `没有生成卡片。这个页面几乎没有正文，可能要靠脚本才能显示：在浏览器里复制正文，改用「粘贴正文」导入。` | IM-ERR-TEXT |
| `import.error.api` | `没有生成卡片。模型接口暂时不可用，请稍后点「重新萃取」再试。` | IM-ERR-TEXT |
| `import.error.empty` | `没有生成卡片。这份资料里没有找到可以出题的内容。` | IM-ERR-TEXT |
| `import.error.unexpected` | `没有生成卡片。出现了意外错误，详情在服务器日志里。` | IM-ERR-TEXT |
| `import.error.switch` | `改用粘贴正文` | IM-ERR-SWITCH |
| `import.drafts.title` | `待审区 · {{count}} 张` | IM-DR-TITLE |
| `import.drafts.hint` | `未通过引用校验的卡排在最前，默认不勾选` | IM-DR-HINT |
| `import.drafts.quote` | `原文：` | IM-DR-QUOTE |
| `import.drafts.quote.missing` | `原文中找不到这段引用：` | IM-DR-QUOTE |
| `import.drafts.edit` | `编辑` | IM-DR-EDIT |
| `import.drafts.adopt` | `采纳选中的 {{count}} 张` | IM-DR-ADOPT |
| `import.drafts.open` | `打开课程页` | IM-DR-OPEN |
| `library.title` | `资料库` | LB-TITLE |
| `library.sub` | `{{sources}} 份资料 · {{decks}} 个主题` | LB-SUB |
| `library.group.meta` | `{{count}} 张卡 · 掌握 {{pct}}%` | LB-GROUP-META |
| `library.empty.title` | `还没有资料` | LB-EMPTY-TITLE |
| `library.empty.body` | `导入的网页和 PDF 会按主题列在这里。` | LB-EMPTY-BODY |
| `lesson.crumb` | `资料库 / {{deck}}` | LS-CRUMB |
| `lesson.source` | `来源 {{origin}} · {{type}} · {{date}}导入` | LS-SRC |
| `lesson.origin.text` | `粘贴的正文` | LS-SRC |
| `lesson.view.read` | `精读` | LS-VIEW-READ |
| `lesson.view.cheat` | `速记` | LS-VIEW-CHEAT |
| `lesson.summary.title` | `三句话读懂` | LS-SUM-TITLE |
| `lesson.mastery.mastered` | `已掌握 {{count}}` | LS-MAST-ITEM |
| `lesson.mastery.learning` | `学习中 {{count}}` | LS-MAST-ITEM |
| `lesson.mastery.new` | `未学 {{count}}` | LS-MAST-ITEM |
| `lesson.mastery.total` | `本页 {{count}} 题` | LS-MAST-TOTAL |
| `lesson.source.open` | `查看原文 · {{where}}` | LS-SRCBTN |
| `lesson.source.close` | `收起原文` | LS-SRCBTN |
| `lesson.orig.meta` | `原文 · {{where}} · 引用已校验` | LS-ORIG-META |
| `lesson.orig.meta.unverified` | `原文 · {{where}} · 引用未通过校验` | LS-ORIG-META |
| `lesson.orig.web` | `在原网页中打开` | LS-ORIG-LINK |
| `lesson.orig.pdf` | `在 PDF 中打开第 {{page}} 页` | LS-ORIG-LINK |
| `lesson.cheat.note` | `速记视图只显示题目和一句话答案。` | LS-CHEAT-NOTE |
| `answer.tab.one` | `一句话` | AN-TAB |
| `answer.tab.pts` | `要点` | AN-TAB |
| `answer.tab.deep` | `深挖` | AN-TAB |
| `answer.followups` | `追问` | AN-FU-LABEL |
| `review.progress` | `今日一练 · 第 {{index}} / {{total}} 张` | RV-PROG-TEXT |
| `review.deck` | `{{deck}} · {{section}}` | RV-PROG-DECK |
| `review.input.label` | `先在心里回答，也可以写下来（可选）` | RV-INPUT-LABEL |
| `review.reveal` | `显示答案` | RV-REVEAL |
| `review.reveal.key` | `空格` | RV-REVEAL-KBD |
| `review.mine` | `你的回答` | RV-MINE-LABEL |
| `review.source` | `出处：{{source}} · {{where}}` | RV-SRC |
| `review.rate.1` | `忘了` | RV-RATE-LABEL |
| `review.rate.2` | `模糊` | RV-RATE-LABEL |
| `review.rate.3` | `记得` | RV-RATE-LABEL |
| `review.rate.4` | `秒答` | RV-RATE-LABEL |
| `review.rate.interval` | `{{key}} · {{interval}}后` | RV-RATE-INT |
| `interval.minutes` | `{{n}} 分钟` | RV-RATE-INT |
| `interval.hours` | `{{n}} 小时` | RV-RATE-INT |
| `interval.days` | `{{n}} 天` | RV-RATE-INT |
| `interval.months` | `{{n}} 个月` | RV-RATE-INT |
| `interval.years` | `{{n}} 年` | RV-RATE-INT |
| `review.keys` | `快捷键：空格 显示答案 · 1–4 自评` | RV-KEYS |
| `review.done.title` | `今日一练完成` | RV-DONE-TITLE |
| `review.done.count` | `完成` | RV-DONE-LABEL |
| `review.done.good` | `记得及以上` | RV-DONE-LABEL |
| `review.done.tomorrow` | `明天到期` | RV-DONE-LABEL |
| `review.empty.title` | `今天没有要复习的卡片` | RV-EMPTY-TITLE, TD-TITLE (FD10) |
| `review.empty.next` | `下一批 {{count}} 张明天到期。` | RV-EMPTY-BODY, TD-SUB (FD10) |
| `review.empty.import` | `可以先导入新的资料。` | RV-EMPTY-BODY |

## 7. DOM contract and assertions

### 7.1 Test hooks (add exactly these)

Every spec ID in §4 becomes `data-testid` = the ID in lower case (`SH-NAV-ITEM` → `sh-nav-item`); repeated elements share it. No other `data-testid` exists. State lives in these attributes, with the same names and values as the canvas:

| Attribute | On | Values |
|---|---|---|
| `data-screen` | SH-APP | `today`, `import`, `library`, `lesson`, `review` |
| `data-target`, `data-current` | SH-NAV-ITEM | the target name; `true` or `false`; the current item also has `aria-current="page"` |
| `data-count` | SH-NAV-BADGE, TD-HEAT, IM-DR-ADOPT | integer |
| `data-value` | TD-FC-COL, TD-DECK-BAR, LS-CARD-DIFF, RV-PROG-BAR | integer |
| `data-state` | TD-REC-ROW, TD-REC-STATUS, LB-ROW, LB-ROW-STATUS | `ready`, `running`, `failed`, `review` |
| `data-mode`, `aria-pressed` | IM-MODE-LINK, IM-MODE-PDF, IM-MODE-TEXT | `link`, `pdf`, `text`; `true` or `false` |
| `data-busy` | IM-RUN | `true` while a run is in progress, absent otherwise |
| `data-phase` | IM-LOG | the mode (`link`, `pdf`, `text`) before a run; `running`; `review`; `error` |
| `data-status` | IM-LOG-LINE | `ok`, `run`, `warn`, `err` |
| `data-verified` | IM-DR-ROW | `true`, `false` |
| `data-checked`, `aria-checked` | IM-DR-CHECK | `true`, `false` |
| `data-deck` | LB-GROUP | deck name |
| `data-section` | LS-TOC-ITEM, LS-SEC | section id |
| `data-card`, `data-open` | LS-CARD | card id; `true` or `false` |
| `aria-expanded` | LS-CARD-HEAD | `true`, `false` |
| `data-level` | LS-MAST-ITEM, LS-CARD-MAST | `0`, `1`, `2` |
| `data-tab`, `aria-selected` | AN-TAB | `one`, `pts`, `deep`; `true` or `false` |
| `data-pane` | AN-PANE | `one`, `pts`, `deep` |
| `data-open` | LS-SRCBTN | `true`, `false` |
| `data-revealed` | RV-CARD | `true`, `false` |
| `data-rating` | RV-RATE | `1`, `2`, `3`, `4` |

### 7.2 Structural assertions (derive tests from these only)

Run them against the capture route with the fixture (§11). Text comparisons are exact.

| # | Assertion |
|---|---|
| S-01 | Every state: four `sh-nav-item` in the order 今日, 导入, 资料库, 复习; exactly one has `data-current="true"`: today states → today, import → import, library and lesson states → library, review states → review. |
| S-02 | `sh-nav-badge` exists only inside the 今日 item: `23` in today, the import states, library, the lesson states, review-question and review-answer; `999+` with `data-count="1284"` in today-edge; absent in first-run, library-empty, review-done and review-empty. |
| S-03 | At width 1280 `sh-logo` is visible with `习` and `时习`; at width 390 it is not displayed. |
| S-04 | today: `td-date` `12 月 3 日 · 周四`; `td-title` `今天有 23 张卡片该复习了`; `td-sub` `18 张复习 + 5 张新卡 · 预计 12 分钟`; `td-start` `开始今日一练`. today-edge: `今天有 1,284 张卡片该复习了` and `1,264 张复习 + 20 张新卡 · 预计 642 分钟`. |
| S-05 | today: `td-heat` holds 112 cells; `td-streak-num` is `12`. today-edge: `0`. |
| S-06 | today: seven `td-fc-col` with `data-value` 23, 18, 11, 14, 9, 12, 9, days 今天, 周五, 周六, 周日, 周一, 周二, 周三, and `td-fc-total` `共 96 张`. today-edge: the last column has `td-fc-value` `0` and no `td-fc-bar`; `td-fc-total` `共 1,448 张`. |
| S-07 | today: four `td-deck-row` in the order Redis, 计算机网络, Java 并发, React, with `td-deck-count` `34 张`, `52 张`, `47 张`, `28 张` and `td-deck-pct` `掌握 68%`, `掌握 85%`, `掌握 41%`, `掌握 22%`. today-edge: the first row's `td-deck-name` holds the full long name, `td-deck-count` `1,206 张`, `td-deck-pct` `掌握 7%`; the React row shows `0 张` and `掌握 0%`. |
| S-08 | today: three `td-rec-row`: (`running`, `深入理解 JVM 第 3 章.pdf`, `PDF · 第 41/68 页`, `萃取中 62%`), (`ready`, `Redis 高频面试题 30 问`, `网页 · 34 张卡`, `已就绪`), (`ready`, `TCP 连接管理图解`, `网页 · 12 张卡`, `已就绪`). today-edge: the second row is `review` with `网页 · 61 张卡` and `待审 61`; the third is `failed` with `网页 · 页面需要登录` and `失败`. |
| S-09 | first-run: `td-empty` with `欢迎使用时习`, the §6 body text and `导入第一份资料`; `td-head`, `td-streak`, `td-fc`, `td-decks` and `td-recent` are absent. |
| S-10 | import-link: `im-title` `导入资料`; `im-mode` holds 链接, PDF, 粘贴正文 in order with 链接 pressed; `im-src-label` `网页链接`; `im-url` present; `im-pdf` and `im-text` absent; `im-opts` labels 归入主题, 识别方式, 卡片数量 with values Redis, 自动识别, 标准; `im-run` `开始萃取` without `data-busy`; `im-log` `data-phase="link"` holding only `im-log-ph`; `im-drafts` and `im-err` absent. |
| S-11 | import-pdf: PDF pressed; `im-pdf-title` `把 PDF 拖到这里`, `im-pdf-hint` `或点击选择文件 · 仅支持文字版 PDF`; `im-url`, `im-text` and `im-src-label` absent. |
| S-12 | import-text: 粘贴正文 pressed; `im-src-label` `直接粘贴正文`; `im-text` placeholder `网页抓不到时，把正文复制到这里`; `im-url` and `im-pdf` absent. |
| S-13 | import-running: `im-run` `萃取中…` with `data-busy="true"` and `aria-disabled="true"`; four `im-log-line`: 抓取页面, 提取正文, 识别素材 with `ok`, then 萃取卡片 with `run`, detail `第 5/9 块 · 已生成 18 张` and no `im-log-time`; no `im-log-sum`, no `im-drafts`. |
| S-14 | import-review: `im-run` `重新萃取`; six `im-log-line` with statuses ok, ok, ok, ok, warn, ok and keys 抓取页面, 提取正文, 识别素材, 萃取卡片, 引用校验, 生成课程页; `im-log-sum` `完成 · 用时 46.8s · 本次花费 $0.31`; `im-dr-title` `待审区 · 34 张`; four `im-dr-row`, the first with `data-verified="false"`, unchecked, quote starting `原文中找不到这段引用：`, the other three verified, checked, quotes starting `原文：`; every row has `im-dr-edit` `编辑`; `im-dr-adopt` `采纳选中的 33 张` with `data-count="33"`; `im-dr-open` `打开课程页`. |
| S-15 | import-error: one `im-log-line` (`err`, 抓取页面, `HTTP 403 · 页面可能需要登录`, `1.4s`); `im-log-sum` `已停止 · 没有生成卡片`; `im-err-text` equals `import.error.login`; `im-err-switch` `改用粘贴正文`; `im-run` `重新萃取`; `im-drafts` absent. |
| S-16 | library: `lb-sub` `7 份资料 · 4 个主题`; `lb-import` `导入资料`; four `lb-group` in the order Redis, 计算机网络, Java 并发, React with metas `34 张卡 · 掌握 68%`, `52 张卡 · 掌握 85%`, `47 张卡 · 掌握 41%`, `28 张卡 · 掌握 22%` and 1, 3, 2, 1 rows; the JVM row shows `PDF · 12 月 3 日` and `萃取中 62%`; the AQS row shows `文本 · 47 张卡 · 11 月 25 日` and `待审 5`. |
| S-17 | library-empty: `lb-empty` with `还没有资料`, `导入的网页和 PDF 会按主题列在这里。`, `导入资料`; `lb-sub`, `lb-import` and `lb-group` absent. |
| S-18 | lesson-read: `ls-crumb` `资料库 / Redis`; `ls-src` `来源 blog.example.dev/redis-interview-30 · 面试题集 · 12 月 1 日导入`; 精读 pressed; five `ls-toc-item` `基础6`, `数据结构7`, `持久化5`, `高可用6`, `缓存问题6` (title then count); `ls-sum-title` `三句话读懂` and three `ls-sum-item`; `ls-mast-item` `已掌握 12`, `学习中 8`, `未学 10` and `ls-mast-total` `本页 30 题`; five `ls-sec`, each with one `ls-card` with `data-open="false"`; `ls-card-diff` of the persistence card is `●●○`. |
| S-19 | lesson-open: only the first card is open; `an-tab` 一句话 selected; `an-pane` `data-pane="one"` holds the card's one-sentence answer; `an-fu-label` `追问` and three `an-fu-chip`; `ls-srcbtn` `查看原文 · 第 1 节「Redis 基础」` with `data-open="false"`; no `ls-orig`. |
| S-20 | lesson-deep: 深挖 selected; `an-pane` `data-pane="deep"` contains `code` elements for the backticked spans. |
| S-21 | lesson-source: 要点 selected; `an-pane` holds an ordered list; `ls-srcbtn` `收起原文` with `data-open="true"`; `ls-orig-meta` `原文 · 第 1 节「Redis 基础」 · 引用已校验`; `ls-orig-mark` equals the card's quote; `ls-orig-link` `在原网页中打开` with an `href` containing `#:~:text=`. |
| S-22 | lesson-cheat: 速记 pressed; five `ls-cheat-row` with each card's question and one-sentence answer; `ls-cheat-note` `速记视图只显示题目和一句话答案。`; `ls-toc` present; `ls-sum`, `ls-mast` and `ls-sec` absent. |
| S-23 | review-question: `rv-prog-text` `今日一练 · 第 7 / 23 张`; `rv-prog-deck` `Redis · 持久化`; `rv-prog-bar` `data-value="6"`; `rv-card` `data-revealed="false"`; `rv-input-label` `先在心里回答，也可以写下来（可选）`; `rv-input` empty; `rv-reveal` starts with `显示答案` and holds `rv-reveal-kbd` `空格`; `rv-mine`, `an-tabs` and `rv-rates` absent; at 1280 `rv-keys` `快捷键：空格 显示答案 · 1–4 自评`. |
| S-24 | review-answer: `rv-card` `data-revealed="true"`; `rv-mine-label` `你的回答` and `rv-mine-text` `RDB 是快照，AOF 是日志，混合持久化两者都用`; 一句话 selected; `rv-src` `出处：Redis 高频面试题 30 问 · 第 3 节「持久化」`; four `rv-rate` with labels 忘了, 模糊, 记得, 秒答 and intervals `1 · 10 分钟后`, `2 · 1 天后`, `3 · 3 天后`, `4 · 8 天后`; `rv-input` and `rv-reveal` absent. |
| S-25 | review-done: `rv-done-title` `今日一练完成`; three `rv-done-stat` in the order (23, 完成), (18, 记得及以上), (18, 明天到期); `rv-done-home` `回到今日`; `rv-prog` absent. |
| S-26 | review-empty: `rv-empty-title` `今天没有要复习的卡片`; `rv-empty-body` `下一批 18 张明天到期。可以先导入新的资料。`; `rv-empty-import` `导入资料` then `rv-empty-home` `回到今日`; `rv-prog` and `rv-keys` absent. |
| S-27 | Width 390: `rv-keys`, `rv-reveal-kbd` and `im-log-time` are not displayed; `rv-rates` lays out two columns; all `ls-toc-item` share one top offset; `td-start` sits below `td-sub`. |
| S-28 | No element in any state is an `svg` or `img`; no visible text node outside `src/copy/zh-CN.ts` values and fixture data. |
| S-29 | No component file under `src/components/` or `src/app/` contains a CJK character (a repository text search; `src/copy/` and fixtures excluded). |

### 7.3 Behavior assertions

| # | Assertion |
|---|---|
| B-01 | Clicking each nav item navigates to `/`, `/import`, `/library` or `/review`; the lesson route `/lesson/{{id}}` marks 资料库 current. |
| B-02 | TD-START opens `/review`; TD-EMPTY-CTA, LB-IMPORT, LB-EMPTY-CTA and RV-EMPTY-IMPORT open `/import`; RV-DONE-HOME and RV-EMPTY-HOME open `/`. |
| B-03 | TD-REC-ROW and LB-ROW navigate per §5.6; `/import?source={{id}}` of a ready source redirects to `/lesson/{{id}}`. |
| B-04 | Switching IM-MODE swaps only the source control; the options keep their values and the URL survives switching away and back. |
| B-05 | IM-RUN stays `aria-disabled="true"` and does nothing for an invalid URL, a missing file or fewer than 200 characters (§5.8). |
| B-06 | IM-RUN with valid input starts a run: the button turns busy at once, log lines stream in step order over SSE (§5.7), and on success the drafts appear without a reload; on failure IM-ERR appears (§5.9). |
| B-07 | A running import keeps running when the user leaves the page; TD-REC-ROW shows `萃取中 N%` and `/import?source={{id}}` shows the current log. |
| B-08 | Toggling IM-DR-CHECK (click, or Space when focused) flips `aria-checked` and `data-checked` and updates IM-DR-ADOPT's text and `data-count` at once; at 0 IM-DR-ADOPT is `aria-disabled="true"`. |
| B-09 | IM-DR-ADOPT turns checked drafts into new cards, discards unchecked ones, sets the source to ready and navigates to `/lesson/{{id}}`; a second click while the request runs does nothing. |
| B-10 | IM-DR-OPEN navigates to `/lesson/{{id}}` and changes no draft. |
| B-11 | IM-DR-EDIT and AN-FU-CHIP follow OD3: by default they carry `aria-disabled="true"`, look exactly as drawn, and clicking them changes nothing. |
| B-12 | IM-ERR-SWITCH switches IM-MODE to 粘贴正文 and focuses IM-TEXT; deck, kind and size keep their values. |
| B-13 | "重新萃取" re-runs the same input for the same source: the source's pending drafts are discarded, adopted cards stay. |
| B-14 | LS-CARD-HEAD toggles its card on click, Enter and Space and updates `aria-expanded` and `data-open`; AN-TAB switches the pane (arrow keys move between tabs); LS-SRCBTN toggles LS-ORIG; each card keeps its own state (FD14). |
| B-15 | LS-TOC-ITEM jumps to its section without smooth scrolling and sets the URL hash to the section id. |
| B-16 | LS-VIEW-CHEAT sets `?view=cheat`, LS-VIEW-READ removes it, and a reload keeps the view. |
| B-17 | LS-ORIG-LINK opens per §5.13 in a new tab with `rel="noopener noreferrer"`; PDF files are served by the app from local storage. |
| B-18 | Review keys: Space reveals the answer when focus is not in a text field; inside RV-INPUT Space types a space; keys 1–4 rate only after the reveal and are ignored before. |
| B-19 | Rating (click or key) records the review on the fixed Ebbinghaus ladder, shows the next card in the question state with `index` + 1 and an empty RV-INPUT; the typed text never reaches the server (no request carries it). |
| B-20 | After the last card the done state shows the §5.15 statistics; re-opening `/review` with nothing due shows the empty state. |
| B-21 | A card rated 1 comes back at the end of the same session and `total` grows by 1 (§5.15). |
| B-22 | Under `prefers-color-scheme: dark` every token switches, with no flash of the light theme on load (CSS only, no script). |
| B-23 | The capture route (`/dev/frames`) exists only when `NODE_ENV` is not `production`; production builds return 404 for it. |
| B-24 | Rate buttons and IM-RUN ignore repeated clicks while their request is in flight. |

## 8. Do and don't

**Do:** build each screen from real components under `src/components/` (layout in plan P0-01); read every color, size and font through the §3.1 variables; implement every S and B row as a test; render the capture route (§11) from the same components and view-model functions as the live pages; copy this package into the repo as the first commit; put open questions, numbered, at the top of every report.

**Don't:** add anything no frame or row shows (icons, tooltips, toasts, spinners, skeletons, confirmation dialogs, empty-state illustrations, a settings page, a theme toggle); drop anything a frame shows; paste hex values or invent tokens; use Tailwind, a component library or a chart library (FD1); animate anything (FD7); write structural tests outside §7.2; change or paraphrase §6 copy; call third-party services from the browser; store or send the typed review answer; commit `.env.local` or `data/`.

## 9. Decisions

### 9.1 For the user (defaults applied; change before the build if needed)

| # | Question | Default |
|---|---|---|
| OD1 | Which model runs the model steps (classify, distill, lesson)? | An OpenAI-compatible chat-completions endpoint. Default: the local Magpie gateway at `http://127.0.0.1:3425/v1` with model `group/token-plan`; choose with `OPENAI_BASE_URL` and `SHIXI_MODEL`, key from `OPENAI_API_KEY` (a keyless local gateway may use a placeholder such as `local`). The defaults live in `src/lib/distill/model.ts`. |
| OD2 | Where does the app run, and for whom? | On the user's machine, single user, no login: `npm run build` then `npm start` at `http://localhost:3000`; SQLite at `data/shixi.db`, PDFs under `data/files/`. Accounts and hosting are P2. |
| OD3 | Do 编辑 (IM-DR-EDIT) and the follow-up chips (AN-FU-CHIP) work in P0? | No: both are built exactly as drawn but inert (B-11). P1-01 designs and builds the edit dialog; P1-02 makes a follow-up chip add a draft. Alternative: pull either into P0 after a canvas round. |
| OD4 | Scheduling parameters? | A fixed Ebbinghaus ladder: 10 minutes (relearn), 1, 3, 8, 15, 30, 60, 120, 240 and 365 days (cap), with 20 new cards per day. No model-based scheduling. |
| OD5 | Review queue order and size? | Due reviews first, oldest due first, then new cards in import order up to the daily limit; reviews are not capped. |
| OD6 | PDF limits? | Text-layer PDFs only, at most 300 pages and 30 MB; scanned PDFs fail with reason `scanned`. OCR is P2. |
| OD7 | How are web pages fetched? | Server-side `fetch` with a 15-second timeout and a desktop-browser `User-Agent`, then Readability. Pages that need login or JavaScript fall back to 粘贴正文; no headless browser in the MVP. |
| OD8 | Commit the package into the repo? | Yes, as the first commit (C0) at `docs/design/mvp/2026-12-03/` (about 17 MB). `frames/annotated/`, `HANDOFF.md`, `acceptance/corpus.md` (the user's private test list) and `impl/` stay out. |

### 9.2 Fidelity decisions made in this package

| # | Decision | Where |
|---|---|---|
| FD1 | Tokens live in `src/styles/tokens.css`; components use CSS Modules; no Tailwind, no component library, no chart library. This replaces the "Tailwind + shadcn/ui" line of the MVP design page. | §3, §8 |
| FD2 | A 资料库 (library) screen is added to the chat prototype so every lesson has an entry point; lesson pages mark 资料库 as current. | §4.1, §4.4 |
| FD3 | The chat prototype's demo-only parts (state switcher, sample-data buttons, explanatory captions) are not part of the app. | §1 |
| FD4 | Unverified drafts sort first and start unchecked; the adopt button counts live. | §4.3, §5.10 |
| FD5 | Only font sizes follow `--font-scale`; spacing, radii, control heights, the logo mark and the heatmap cell cap stay fixed. | §3 |
| FD6 | Long text never widens the page: one-column grids use `minmax(0,1fr)` and truncating text has `min-width: 0` on its whole path. List titles, deck names and log details truncate; screen titles of the lesson, card questions and answers wrap. | §3.2, §4 |
| FD7 | No motion anywhere: no transitions, animations, spinners, skeletons or smooth scrolling. A running step is the static ⟳ glyph and text. | §3.2, §4.3 |
| FD8 | Narrow layout at `max-width: 760px` (a media query in the app, a container query in the canvas): top bar without the logo, one column, horizontally scrolling lesson TOC, stacked cheat rows, 2 × 2 ratings; keyboard hints, the reveal key cap and log times hidden. | §3, §4 |
| FD9 | No loading UI: pages render on the server with their data; client navigations keep the previous screen until the next one is ready. | §2 |
| FD10 | Today with sources but nothing due: TD-TITLE shows `review.empty.title`; TD-SUB shows `review.empty.next` when cards are due tomorrow and is absent otherwise; TD-START is absent; the boxes stay. | §4.2, §5.3 |
| FD11 | A chosen, not yet imported PDF replaces IM-PDF-TITLE with the file name (one line, truncated); IM-PDF-HINT stays. | §4.3 |
| FD12 | An import that yields zero cards is the failure `empty` (§5.9), never an empty drafts list. | §5.9 |
| FD13 | The library groups only decks with at least one source; Today's deck list shows every deck, including decks with 0 cards. | §4.2, §4.4 |
| FD14 | Lesson cards open independently, any number at once; each keeps its tab and source state until the page is left; all start closed; nothing is persisted. | §4.5, §7.3 |
| FD15 | The answer block (AN-*) is one component used by the lesson card and the review card. | §4.6 |
| FD16 | The theme follows `prefers-color-scheme`; the MVP has no theme toggle. | §1, §3.1 |

## 10. Acceptance (definition of done)

1. **Checklist.** Every §4 row is ticked in the report of the work package that builds it (P0-02 shell and Today, P0-03 Import, P0-04 Library and lesson, P0-05 Review), each with its frame pair(s).
2. **Frames.** Implementation screenshots exist for every frame in §11 at the same width, DPR, theme, state and fixture, named exactly like the targets and saved in `impl/` beside `frames/` in the repo copy (git ignores `impl/`).
3. **Assertions.** Every S and B row is implemented and passes, and so do the repo gates: `npm run lint`, `npm run typecheck`, `npm test`, `npm run e2e`, `npm run build`.
4. **Side by side.** `compare/compare.html` has a verdict for every frame: zero unexplained differences; every explained one cites a stand-in (§0) or a decision (§9).
5. **Sign-off.** The user approves the side-by-side review at gate G2 (`acceptance/gates.md`). Until then the status is "等待用户并排签字".

**Allowed differences:** font anti-aliasing, ±1px rounding, and a ±1px text-baseline shift inside native inputs and text areas. Everything else is a defect, including any difference in frame height.

## 11. Frames and capture

`frames/target/` holds 90 PNGs at DPR 2, full content height, named `<family>.<state>.<theme>.png` (matrix in `frames/manifest.js`):

| Name pattern | Width (CSS px) | States | Themes |
|---|---|---|---|
| `app-1280.<state>.<theme>` | 1280 | all 20 | light, dark |
| `app-390.<state>.<theme>` | 390 | all 20 | light, dark |
| `app-1280-hover.<state>.<theme>` | 1280 | today (pointer on 导入), library (first row), lesson-read (first card head), review-answer (记得) | light, dark |
| `app-390-scale125.<state>.dark` | 390, `--font-scale: 1.25` | lesson-open, review-answer | dark |

`frames/annotated/new.<state>.light.png` (today, import-review, lesson-source, review-answer; 1340 wide with numbered notes) are for people and are not captured.

**Capture recipe for the implementation.** `src/app/dev/frames/page.tsx` renders the real shell and screen for `?state=<state>&w=<1280 or 390>&scale=<1 or 1.25>` from `docs/design/mvp/2026-12-03/fixtures/canvas-data.json`, passing the fixture through the same view-model functions as the live pages (pre-aggregated fields pass through unchanged, §0); it renders nothing else and exists only outside production (B-23). `scripts/capture-frames.ts` (Playwright, Chromium) reads `frames/manifest.js` and, for every frame: viewport width = frame width, height 800 (1280) or 844 (390); `deviceScaleFactor: 2`; `colorScheme` = the theme; `reducedMotion: "reduce"`; clock fixed at 2026-12-03 09:00 local; waits for `document.fonts.ready`; hover family: pointer over `[data-testid=sh-nav-item][data-target=import]`, the first `lb-row`, the first `ls-card-head` or `[data-testid=rv-rate][data-rating="3"]`; takes a full-page screenshot to `artifacts/frames/<family>.<state>.<theme>.png`; `--copy-to <dir>` also copies the files into `impl/`.

**Re-render and compare.** `node docs/design/mvp/2026-12-03/tools/render-targets.mjs --check` verifies that the canvas data equals the fixture and that frame heights match the inventory. On a machine other than the one that rendered the targets, run `node tools/render-targets.mjs` there and compare against `frames/rerender/` (`compare.html?targets=rerender`). A height change is a layout problem: report it. `compare/compare.html` offers side by side, slider, difference and blink, a verdict and note per frame, and a summary for the report.
