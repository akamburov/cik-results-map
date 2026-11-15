# Tasks

## 1. Slice computation

- [x] 1.1 Add `pieSlicesOf(votes, top = 3)` to `app-core.js`: drop zero/negative votes, sort by votes descending then party id for stable ties, take the top three, append a single `{ id: null }` remainder only when more than three candidates have votes, and normalise shares to the included total; verify with `node --test test/app-core.test.js`
- [x] 1.2 Add unit tests in `test/app-core.test.js` for ordering, top-3 cut-off, remainder aggregation, fewer than four candidates, zero-vote candidates, deterministic tie ordering, and shares summing to 1; verify `node --test test/app-core.test.js` passes with the new cases

## 2. District pie markers

- [x] 2.1 Add a `PieDot extends Dot` marker in `app.js` that stores its slice list and overrides `_updatePath` to draw one arc per slice on the existing canvas context with the existing white outline and thin white separators; verify `node --check app.js` parses and the class touches renderer internals only inside that class
- [x] 2.2 Add the theme-aware neutral «Други» colour next to the existing per-theme drawing helpers and use candidate colours from `partyColorOf` for the other slices; verify slices are distinct in both light and dark themes
- [x] 2.3 Change `renderDistrictPoints` to build `PieDot` markers from `pieSlicesOf(d.votes)` while keeping the existing turnout radius formula, tooltip, and click handler; verify in the browser (`node scripts/serve.mjs`) that «Райони» + «Точки» shows pies, clicks still open the district record, and «Полигони» plus settlement dots are unchanged
- [x] 2.4 Update the map description in `readme.md` to say district dots show the top-three vote composition; verify the text matches the rendered behaviour

## 3. Bundle and integration checks

- [x] 3.1 Regenerate the committed bundle with `node scripts/minify.mjs app.js style.css`; verify `app.min.js` loads the page without console errors and contains the new marker code
- [x] 3.2 Run the unit suite (`node --test test/app-core.test.js`); verify all tests pass
- [x] 3.3 With `node scripts/serve.mjs` running, run `node scripts/ui-check.mjs` and `node scripts/ui-states.mjs --smoke`; verify layout checks pass, the dots-mode map still paints, and no map move/zoom regression appears
- [x] 3.4 Manually check both ballots in district dots mode: ballot 1 shows up to four slices (top three + «Други»), ballot 2 shows exactly two slices, and switching ballots redraws without moving the map

## Workflow follow-up

- Archive the change after review and merge.
