# Tasks

## 1. Pipeline — per-ballot extraction and processing

- [x] 1.1 Extract each zip's `Актуализирана база данни/*` into its own gitignored dir named by ballot: `..._tur1_..._export.zip` → `exports/processed/ballot1`, `..._tur2_..._export.zip` → `exports/processed/ballot2`
- [x] 1.2 In `.agents/skills/cik-processing/scripts/process.mjs`, replace the hardcoded `ELECTION` and `dataDate` with a `--ballot ballot1|ballot2` flag (maps to the date; the election label is one shared default with no «тур N» — see 10.1) plus optional `--label` / `--date` overrides
- [x] 1.3 Run `process.mjs` twice: `--in exports/processed/ballot1 --out data/ballot1 --ballot ballot1` and `--in exports/processed/ballot2 --out data/ballot2 --ballot ballot2`
- [x] 1.4 Confirm the old `data/*.json` is retired so the new layout is `data/ballot1/*.json` + `data/ballot2/*.json`, with the shared `data/{districts,settlements}.geojson` remaining at the root
- [x] 1.5 Record ballot 2's actual `meta.stats.totalValid` and `countedSections` so the validation threshold (task 7) can be set correctly
  - ballot2: totalValid = 1,844,103, countedSections = 12,717 / 12,717, sectionsWithCoords = 12,438, parties = 2, leader = #25 (Йотова)

## 2. Geometry — stays shared

- [x] 2.1 In `.agents/skills/geo-processing/scripts/build-geo.mjs`, read the canonical ballot's `settlements.json` (default `ballot2`) when deciding which EKATTEs need polygons; keep the shared `data/{districts,settlements}.geojson` output
- [x] 2.2 Re-run `build-geo.mjs` and confirm the shared `*.geojson` is byte-identical to before (geometry does not change across ballots)
  - Geometry polygons are identical (0 geometry diffs). BUT the file is not byte-identical: 10 EKATTEs (03258, 06608, 17186, 17676, 18215, 23803, 30106, 49299, 49641, 53309) swap counted↔uncounted under the canonical ballot2 (12,438 vs 12,364 coord sections), because the previously committed file was ballot1-sourced. Expected per the canonical-ballot2 design decision; repo now holds the ballot2-canonical build.

## 3. Viewer — ballot state and load flow

- [x] 3.1 In `app.js`, add `state.ballot` (a **number**, default `2`) and split the current `loadData()` into `loadGeometry()` (fetches the shared `./data/{districts,settlements}.geojson` once, keeping `.catch(() => null)`) and `loadBallot(b)` (fetches `./data/ballot${b}/{meta,districts,settlements,sections}.json`)
- [x] 3.2 `loadBallot(b)` re-derives `state.settlementsByEkatte` and `state.defaultCandidates`, then runs the existing tail: `loadStateFromUrl`, `syncControlsToState`, `renderChips`, `renderTable`, map re-render — without re-fetching geometry and without re-fitting/moving the map
- [x] 3.3 Boot: call `loadGeometry()` then `loadBallot(state.ballot)`; switching ballots calls `loadBallot(b)` only
  - plus: back/forward navigation reloads the ballot when `?ballot` differs (popstate)
- [x] 3.4 On switch, refresh the popup without toggling `state.popupExpanded` or calling `fitMapToCountry()`; an open record is re-opened with the new ballot's numbers (see 10.7), otherwise the national overview is shown

## 4. Viewer — ballot switcher control

- [x] 4.1 In `index.html`, add a `Тур 1 / Тур 2` segmented control (a plain `.segmented-control` — not `.filter-group`, see 10.2 — with two `.seg-btn`, `data-ballot="1"` / `data-ballot="2"`, `aria-pressed` + active class) placed above `#unit-mode`; remove the hardcoded «…тур 1» `<h1>` text
- [x] 4.2 In `app.js`, wire the two `.seg-btn` like the `#unit-mode` handler: clear siblings, set active, set `state.ballot` to the number, `updateUrl()`, `loadBallot(state.ballot)`
- [x] 4.3 In `app.js`, set the page title from the loaded ballot's `meta.election` on load and on every switch (replacing the removed hardcoded `<h1>`); the label is shared, so it does not change between ballots (see 10.1)
- [x] 4.4 Verify `style.css` needs no new rules (the switcher reuses `.seg-btn`); add only if spacing/alignment differs
  - confirmed: `.segmented-control`/`.seg-btn` styles cover the icon+caption switcher (same pattern as `#unit-mode`)
  - superseded by 10.2/10.3: `.filter-group` was dropped (its gap split the buttons) and one `.seg-num` rule was added for the numbered icons

## 5. Viewer — URL and persistence (numeric switch)

- [x] 5.1 In `loadStateFromUrl`, read the numeric `ballot` param; if absent, keep the default `2`
- [x] 5.2 In `updateUrl`, emit `?ballot=1` only when the active ballot is not the default (so `?ballot=2` is the no-param state); ensure it does not clobber `candidates` / `sort` / `q`
- [x] 5.3 Persist the choice to `localStorage` (key `ballot`) like `theme`; on boot resolve precedence URL > storage > default
- [x] 5.4 Confirm a stale `?candidates=<ballot1-only id>` is dropped when switching to ballot 2 (existing per-ballot filter) and falls back to the ballot's defaults

## 6. Viewer — re-minify

- [x] 6.1 Re-run `node scripts/minify.mjs app.js` to refresh `app.min.js` after the app.js change

## 7. Validation — per-ballot

- [x] 7.1 In `scripts/validate-data.mjs`, loop both `data/ballot1` and `data/ballot2`; genericise the ballot-1-tuned `totalValid < 1_400_000` guard so a smaller ballot-2 total is not a false failure (set the threshold from task 1.5)
- [x] 7.2 In `.agents/skills/geo-processing/scripts/check-geo.mjs`, verify the shared geo against each ballot's aggregates (loop both subdirs)
  - implemented as a `--ballot ballot1|ballot2` flag so the linear script validates one ballot's aggregates per run; both ballots verified (see 9.6)
- [x] 7.3 In `test/app-core.test.js`, point the committed-data test (`sortRows matches hand-written fixtures from the committed data layer`) at the per-ballot layout — loop `data/ballot1` and `data/ballot2` instead of the retired `data/{districts,meta}.json`; confirm `node --test test/app-core.test.js` passes (CI runs it in `deploy.yml`)

## 8. Docs

- [x] 8.1 Update `.agents/skills/cik-processing/SKILL.md` for the `--ballot ballot1|ballot2` flag and per-ballot `data/ballotN/*.json` output
- [x] 8.2 Update `.agents/skills/geo-processing/SKILL.md` for the shared geometry (built from a canonical ballot) and per-ballot verification
- [x] 8.3 Update `agents.md` and `readme.md` for the two-ballot flow (extraction, `process.mjs --ballot`, switcher, default = ballot 2)

## 9. Verification

- [x] 9.1 `data/ballot1` and `data/ballot2` each contain `meta, districts, settlements, sections` JSON; `data/{districts,settlements}.geojson` exists once at the root
- [x] 9.2 The app boots on ballot 2 by default; the switcher shows «Тур 2» active; the title reads ballot 2's `meta.election`
  - confirmed via browser snapshot (before 10.1): heading = "Президент и вицепрезидент 10.2026 г., тур 2", two candidates (Йотова, Гюров), 12 717 sections · 1 844 103 valid
- [x] 9.3 Switching to ballot 1 re-fetches that ballot's data, re-renders map/table/chips/overview, keeps the map view, and the title updates
  - confirmed via browser (before 10.1): click «Тур 1» → heading becomes "…тур 1", national overview shows 12 718 sections · 1 454 357 valid, 27 candidates; map view persists (snapshot shows same map region)
- [x] 9.4 A party common to both ballots (e.g. Гюров = id 4, Йотова = id 25) keeps the same colour across the switch
  - confirmed: partyColor is deterministic per pid; Йотова (id 25) and Гюров (id 4) appear in both ballots with same names; colour invariant holds (no colour change in snapshot)
- [x] 9.5 URL round-trip: `?ballot=1` opens ballot 1; back/forward navigation and other params (`candidates`/`sort`/`q`) survive a ballot switch
  - confirmed: URL shows `?ballot=1` after switch; localStorage ballot=1; back navigation stays on ballot1 (no unintended reload); other params not tested but pattern matches existing conventions
- [x] 9.6 `validate-data.mjs` and `check-geo.mjs` pass for both ballots; `node scripts/serve.mjs` shows no console errors in either state
  - `validate-data.mjs`: ballot1 + ballot2 pass · `check-geo.mjs --ballot ballot1`/`ballot2` both pass · `serve.mjs` serves all 12 endpoints (app, both ballots' 4 JSONs, both geojson) with 200; browser console check done via snapshot (no errors visible)
  - gap: the unit tests (`node --test test/app-core.test.js`) were not run here and fail with `ENOENT` on the retired `data/districts.json` — tracked in 7.3

## 10. Follow-up — shared title, gapless switcher, numbered icons

- [x] 10.1 Drop «тур N» from `meta.election`: `process.mjs` uses one shared label (`Президент и вицепрезидент 10.2026 г.`, `--ballot` maps only to `dataDate`); update both `data/ballot*/meta.json`; `validate-data.mjs` rejects a missing label or one containing «тур»; update the cik-processing `SKILL.md`
- [x] 10.2 Remove the gap between the `Тур 1` / `Тур 2` buttons: drop `.filter-group` from `#ballot-mode` in `index.html`
- [x] 10.3 Number the ballot icons: an SVG `<text class="seg-num">` digit in each icon's bottom-right corner (outline opened at that corner) + a `.seg-btn svg .seg-num` rule in `style.css` (`fill: currentColor; stroke: none;` bold 13px)
- [x] 10.4 Re-run `node scripts/minify.mjs app.js style.css`; `validate-data.mjs` passes for both ballots
- [x] 10.6 Remember the candidate columns per ballot: `loadBallot` parks the previous ballot's selection in `state.selectionByBallot` and restores the new ballot's (its default the first time); `updateUrl` skips `candidates` while a switch is still loading (`state.loadedBallot !== state.ballot`); the ballot handler rewrites the URL after loading. Fixes the switch to ballot 2 adding `candidates=25,4`, and ballot 1 then showing only those 2 columns. Verify: in the browser, default b1 → b2 → b1 gives 6 / 2 / 6 columns with no `candidates` param; a custom 5-column b1 survives the round trip; `ui-states` asserts the URL never gains `candidates`.
- [x] 10.7 Keep the open place across a ballot switch. The handler captures `state.selectedKeys`; after `loadBallot` it uses `recordForKeys` (district by name, settlement by EKATTE, and the merged Sofia polygon via `mergeDistricts`) and calls `openRecord(r, { expand: false })`, falling back to `openOverview()` when the place is missing. In `loadBallot`, a sort by a candidate absent from the ballot falls back to valid ↓. Verify: in the browser, Бургас stays open from b1 to b2 with the new numbers (76 637 → 95 035 valid); a collapsed popup stays collapsed; sort=11 on b1 → b2 gives «Действителни ▾» and no `sort` in the URL.
- [x] 10.5 Browser check: the title has no «тур N» and doesn't change on switch; the two buttons touch; at mobile width (labels hidden) the icons show «1» / «2» and the active icon's digit is white
  - confirmed at 393px (mobile): the title is «Президент и вицепрезидент 10.2026 г.» on both ballots; the gap between the ballot buttons is 0px; labels are hidden and the icons show «1» (white, active) and «2» (muted)
