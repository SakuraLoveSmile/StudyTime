// Frame matrix of this design package, read by tools/render-targets.mjs and compare/compare.html.
// The object after window.FRAMES_MANIFEST must stay valid JSON (no comments, no trailing commas).
// One frame ("app") renders the whole app window; the state decides which screen it shows.
// Frames are named <family>.<state>.<theme>.png and rendered at DPR 2.
window.FRAMES_MANIFEST = {
  "title": "时习 MVP",
  "canvas": "canvas/reference.html",
  "dpr": 2,
  "states": ["today", "first-run", "today-edge", "import-link", "import-pdf", "import-text", "import-running", "import-review", "import-error", "library", "library-empty", "lesson-read", "lesson-open", "lesson-deep", "lesson-source", "lesson-cheat", "review-question", "review-answer", "review-done", "review-empty"],
  "themes": ["light", "dark"],
  "families": [
    { "name": "app-1280", "query": "frame=app&w=1280", "width": 1280 },
    { "name": "app-390", "query": "frame=app&w=390", "width": 390 },
    { "name": "app-1280-hover", "query": "frame=app&w=1280&hover=1", "width": 1280, "states": ["today", "library", "lesson-read", "review-answer"] },
    { "name": "app-390-scale125", "query": "frame=app&w=390&scale=1.25", "width": 390, "states": ["lesson-open", "review-answer"], "themes": ["dark"] }
  ],
  "annotated": { "width": 1340, "theme": "light", "frames": ["new.today", "new.import-review", "new.lesson-source", "new.review-answer"] }
};
