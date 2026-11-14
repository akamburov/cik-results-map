# Tasks

## 1. Popup overlay

- [x] 1.1 In `style.css`, keep `#map-detail` in the layout as a fixed strip (`position: relative; z-index: 1100; flex: none`) and make `.detail-body` an overlay (`position: absolute; bottom: 100%`, panel background, top border and shadow), with `max-height: 30vh` above 700px. Verify: the UI check reports that opening the popup leaves `#map`'s box, pane offset and zoom unchanged.
- [x] 1.2 In `app.js`, reduce `setPopupExpanded(expanded)` to toggling the class and ARIA (drop the `doFit` parameter, `invalidateSize`, `renderMapLayers` and the fit; update the 4 callers); keep the single `fitMapToCountry()` on boot. Verify: `grep -n "setPopupExpanded(" app.js` shows one-argument calls only; the UI check passes.
- [x] 1.3 Set candidate rows to a fixed height (`.detail .row { line-height: 20px }`, 28px including the bar). On ≤700px use `padding: 4px 14px 0` and `max-height: calc(4 * 28px + 5px)`. Verify: the UI check reports `popup 4/27 rows` with no partial row at 360, 393, 600 and 700px.
- [x] 1.4 Remove the `.detail .bar` gradient background and the `--bar-to` token (both themes), and drop the `bar` class from the row markup in `candidateRowsHtml`. Verify: `grep -n "bar-to\|\.detail \.bar" style.css app.js` returns nothing.

## 2. Filter bar layout

- [x] 2.1 Map tab: `.filters` `flex-wrap: nowrap` with a fixed `height` of 54px, 50px below 900px and 46px at 700px and below. Hide captions in a separate `@media (max-width: 899px)` query, since the labelled row measures ≈872px. Verify: the UI check reports filters at 54/50/46px and one row at all 11 widths, including 800, 899 and 900px.
- [x] 2.2 Table tab: toggle `.filters.is-table` in `syncControlsToState`, with auto height, wrapping, `#table-controls` at `flex-basis: 100%`, and chips wrapping with `max-height: 96px` then scrolling. Verify: the UI check reports the search/chips on their own row below a one-row first line, and the table keeps at least 100px of height.

## 3. Stable map across tab switches

- [x] 3.1 Keep the hidden map view laid out: `#map-view:not(.active) { display: flex; position: absolute; inset: 0; visibility: hidden; pointer-events: none }`, with `main { position: relative; overflow: hidden }`. Pin `#map-view`'s pixel height when leaving the map tab and clear it on return; replace the `savedMapView` save/restore with `invalidateSize({ pan: false })`. Verify: `grep -n savedMapView app.js` returns nothing; the UI check reports that Table → Map leaves the box, pane offset and zoom unchanged.

## 3b. Table ↔ map linking

- [x] 3b.1 Replace the whole-row click in `renderTable` with a map button (`.row-map-btn`, the map-tab icon, an accessible name «Покажи на картата: <name>») before each name. `showOnMap(key)` opens the record, switches to the map tab, and pans with `panTo` (zoom kept) only when the place is outside `map.getBounds()`. Remove the unused `openDetail`. Verify: in `ui-states`, the `showOnMap` edges land on map/record/expanded with an unchanged zoom.
- [x] 3b.2 Add `state.selectedKeys` and `state.tableScroll`:
  - `openRecord` highlights the record's row(s) (`recordKeys`; the merged Sofia polygon carries `rowKeys` for districts 23–25) and queues a centre scroll;
  - `openOverview` clears the highlight and queues a scroll to the top;
  - `applyTableScroll()` runs when the table is shown (from `syncControlsToState`) or at once if it already is.

  Verify: `ui-states` table checks (totals → scrollTop 0 and no highlight; record → its row highlighted, visible and centred on the first table visit).
- [x] 3b.4 A districts/settlements switch calls `openOverview()`: the popup shows the totals (open or closed as before), and the table highlight is cleared and scrolled to the top. In the `ui-states` model, `unit` now leads to `overview`. Verify: `node scripts/ui-states.mjs --smoke` passes, since the tour switches the unit with a record open.
- [x] 3b.3 Visual check: the map button and the highlighted row read well in both themes at 393px and 1280px. Checked with screenshots: the centred row has an accent bar, which shows clearly even where the dark-mode tint is subtle. Finding: the narrow name and «Победител» columns wrap names onto up to 5 lines, which is pre-existing and made slightly worse by the button.

## 4. Responsive browser check

- [x] 4.1 Add `scripts/ui-check.mjs`, which drives Orca's built-in browser via its CLI. It runs at 11 widths (360–1440px, with mobile emulation at ≤700px), loads ballot 1 (27 candidates), and steps through real animation frames before each probe. It asserts no horizontal overflow, the bar row counts, no cut-off controls, that the popup and tab switches move nothing, and the 4-row cap. It supports `--widths=` and `--keep`, and prints SKIP without Orca. Verify: `node scripts/ui-check.mjs` prints `ui-check OK: 11 widths`, and it passed twice in a row.
- [x] 4.2 Document the check in `readme.md` (a Testing subsection and the tree) and in `agents.md` (a UI layout rule and the tree). Verify: `grep -n ui-check readme.md agents.md`.

- [x] 4.3 Add `scripts/ui-states.mjs`, a model-based test that walks every action from every reachable UI state at 393, 800 and 1280px.
  - **State** (64 combinations): tab × ballot × unit × map mode × popup open/closed × popup showing totals or a record.
  - **Actions:** the 4 switches, the popup toggle, back, region click, empty-map click and table-row click.
  - **The model:** the `ACTIONS` table encodes the spec's outcome for each action.
  - **Checks after every step:** the state matches the model; the map box, pane, zoom and canvas alignment are unchanged; the popup rules hold (back arrow, totals list, 4 rows on mobile, ≤30% on desktop); the bars are intact; there are no new console errors.
  - **Shared code:** move the browser helpers to `scripts/lib/browser.mjs`, used by both checks.
  - **Smoke mode:** `--smoke` runs `SMOKE_TOUR`, a fixed ~22-step tour per width (about 1.5 min for all 3) with the same assertions. Run it after UI changes; keep the full walk for larger changes.
  - **Verify:**
    - `node scripts/ui-states.mjs --smoke` prints `ui-states OK` at 393, 800 and 1280px (done, 0 failures). The full walk was stopped before completion at the user's request (≈30 min); it is left for larger changes;
    - a deliberately reintroduced fit-on-expand makes it fail with «map moved»;
    - `node scripts/ui-check.mjs` still passes.

## 5. Build and verification

- [x] 5.1 Regenerate the bundles with `node scripts/minify.mjs app.js style.css`; run the unit tests with `node --test test/app-core.test.js` (32/32 pass).
- [x] 5.2 Visual review in the browser: at 800px and 393px, the table tab shows the second filter row (search + wrapping chips); popup rows have no background gradient and read clearly in both themes.

## Workflow follow-up

- Archive with `openspec-archive-change` once 5.2 is confirmed; this merges the delta into `openspec/specs/map-legend-popup/spec.md`.
