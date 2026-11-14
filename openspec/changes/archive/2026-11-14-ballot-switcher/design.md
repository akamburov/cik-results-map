# Design

## Context

The site is a dependency-free, vanilla-JS viewer (`app.js` + `app-core.js`,
bundled/minified by `scripts/minify.mjs`) that loads precomputed JSON from
`data/` and renders it with Leaflet 2.0. Today the data flow is **single-ballot**:

- `process.mjs` (in `cik-processing`) scans `exports/processed`, and hardcodes
  `ELECTION = 'Президент и вицепрезидент 10.2026 г., тур 1'` and
  `dataDate: '25.10.2026'`, then writes `meta.json`, `sections.json`,
  `districts.json`, `settlements.json` to `--out` (default `data/`).
- `build-geo.mjs` / `check-geo.mjs` (in `geo-processing`) read
  `data/{districts,settlements,sections}.json` and read/write the shared
  `data/{districts,settlements}.geojson`.
- `app.js` `loadData()` fetches a fixed set of paths:
  `./data/{meta,districts,settlements,sections}.json` plus
  `./data/{districts,settlements}.geojson` (`.catch(() => null)`), assigns them to
  `state`, derives `state.defaultCandidates` = top 6 by overall valid, then
  `loadStateFromUrl()`, `syncControlsToState()`, `renderChips()`, `renderTable()`.
- The whole UI is **data-driven off `state.meta`**: candidate chips
  (`renderChips`), the table columns (`renderTable`), the map colours
  (`renderChoropleth`/`settlementChoropleth`/points use `partyColor(pid)`), the
  national overview (`openOverview`) and record detail (`openRecord`) all read
  from `state.meta` / `state.districts` / `state.settlements`.
- `loadStateFromUrl()` already filters candidate ids against the current meta
  (`… .filter((id) => state.meta.candidates.some((c) => c.partyId === id))`),
  and `updateUrl()` only emits a param when it differs from the default.
- `index.html` has a hardcoded `<h1>` «…25.10.2026 — тур 1» and a `theme-switch`
  segmented control in the topbar; the filter row already holds
  `#unit-mode` (Райони / Населени места) and `#map-mode` (Полигони / Точки) as
  `.seg-btn` segmented controls with `aria-pressed` + active class.
- `scripts/validate-data.mjs` reads `data/{meta,sections,districts,settlements}.json`
  and asserts `meta.stats.totalValid < 1_400_000` (ballot-1-tuned).

The two exports already in `exports/` are `..._tur1_...` (25.10.2026, 27
candidates, «ПЪРВ ТУР») and `..._tur2_...` (01.11.2026, 2 candidates, «ВТОРИ ТУР»).
Critically, the two `sections.txt` files are ~byte-identical in size, so the
**polled-section set is the same across ballots** — the geometry does not change.

**Terminology (locked):**
- **`ballot1` / `ballot2`** — the internal names for the two ballots, used for
  folder names, `state.ballot`, and everywhere in code.
- **`tur1` / `tur2`** — appear **only** as the CIK zip filenames
  (`..._tur1_..._export.zip`, `..._tur2_..._export.zip`). Never used as
  identifiers or folder names.
- **«Тур 1» / «Тур 2»** — the Bulgarian user-facing labels of the visible
  switcher buttons only, matching the CIK readme («ПЪРВ ТУР» / «ВТОРИ ТУР»).
  `meta.election` carries **no** ballot number (the switcher already shows it).

## Goals / Non-Goals

**Goals:**
- Show both ballots and let the user switch between them, defaulting to the final (ballot 2).
- Keep the choropleth geometry shared and untouched across the switch.
- Preserve the existing URL/localStorage + `aria-pressed` interaction conventions.
- Keep a party's colour consistent across ballots (same CIK id → same colour).

**Non-Goals:**
- Do not change the aggregation logic, the section/district/settlement schema, or
  the `meta.json`/`districts.json`/`settlements.json`/`sections.json` shapes.
- Do not add a third ballot, a calendar of ballots, or cross-ballot comparison
  view in this change (the switcher is a simple A/B toggle for now).
- Do not change `app-core.js` pure helpers.
- No change to `map-legend-popup` behaviour (the popup simply re-renders from the
  loaded ballot).

## Decisions

- **Data layout (A): per-ballot subdirectories, shared geometry.**
  ```
  data/
  ├── districts.geojson        (shared; unchanged)
  ├── settlements.geojson      (shared; unchanged)
  ├── ballot1/ {meta, districts, settlements, sections}.json   (first round)
  └── ballot2/ {meta, districts, settlements, sections}.json   (final, default)
  ```
  Chosen over suffix-on-filename and over a single combined blob because it
  collapses onto `process.mjs`'s existing `--out` model (just point `--out` at
  the subdirectory), keeps the geometry shared, and makes adding a future ballot
  a new directory. The app fetches
  `./data/ballot${state.ballot}/{meta,districts,settlements,sections}.json` and
  `./data/{districts,settlements}.geojson`.

- **Ballot ids and labels.** `state.ballot` is the **number** `1` or `2`
  (final = `2`, the default). The **URL is a numeric switch**: `?ballot=1`,
  emitted only when the active ballot is not the default (so `?ballot=2` is the
  canonical no-param state). Folder / fetch paths are `ballot1` / `ballot2`
  (text); the Bulgarian **labels** are «Тур 1» / «Тур 2». Extraction dirs are
  `exports/processed/ballot1` and `exports/processed/ballot2`.

- **Load / switch flow.** Refactor the current `loadData()` into a ballot-aware
  loader:
  - `state.ballot` (default `2`) is the single source of truth for which ballot
    is shown.
  - A one-time `loadGeometry()` fetches the two shared `.geojson` (unchanged
    behaviour, still `.catch(() => null)` → markers-only tolerance).
  - `loadBallot(b)` fetches `./data/ballot${b}/{meta,districts,settlements,sections}.json`,
    assigns them to `state`, rebuilds `state.settlementsByEkatte` and
    `state.defaultCandidates`, then runs the same tail as today
    (`loadStateFromUrl`, `syncControlsToState`, `renderChips`, `renderTable`, map
    re-render). It does **not** re-fetch the geometry and does **not** re-fit /
    move the map (the geography is identical, so the user's current view is
    preserved).
  - Boot calls `loadGeometry()` then `loadBallot(state.ballot)`. Switching
    ballots calls `loadBallot(b)` only.

- **Switcher control.** A new segmented control `Тур 1 / Тур 2` placed
  **above** `#unit-mode` (a ballot is conceptually above a district/settlement
  choice). It is a plain `.segmented-control` — **not** a `.filter-group`, whose
  `gap: 10px` would split the two buttons apart. Each button carries
  `data-ballot="1"` / `data-ballot="2"`. It reuses the existing pattern: two
  `.seg-btn` with `aria-pressed` + active class, wired like the `#unit-mode`
  handler (clear siblings → set active → set `state.ballot` to the number →
  `updateUrl` → `loadBallot`).
  - **Numbered icons.** On narrow viewports `.seg-label` is hidden and only the
    icon shows, so the two icons must differ: each document icon carries its
    ballot number as an SVG `<text class="seg-num">` in the bottom-right corner
    (the outline is opened at that corner so the digit does not collide). One
    CSS rule styles it: `fill: currentColor; stroke: none;` bold 13px, so it
    follows the button's text colour (white when active).

- **URL + persistence (mirrors the theme).** `loadStateFromUrl()` reads the
  numeric `ballot` param; if absent, `state.ballot` stays the default `2`.
  `updateUrl()` emits `?ballot=1` only when the active ballot is not the default
  (same "only emit non-default" rule already used for `unit`/`mode`). The choice
  is also written to `localStorage` (key `ballot`) like `theme`; on boot the
  resolution order is URL > storage > default.

- **Cross-ballot candidate set.** Candidate / party ids differ between ballots
  (ballot 1 has 27, ballot 2 has 2). The existing `loadStateFromUrl` filter
  already drops ids not present in the new `meta`; if none of the URL's
  candidates survive, fall back to that ballot's `state.defaultCandidates`
  (today's `else if (!state.selectedCandidates)` branch). After a switch the app
  recomputes `state.defaultCandidates` from the new meta/districts.

- **Re-render after switch without disturbing the view.** On switch: reload data,
  `renderChips()`, `renderTable()`, `renderMapLayers()` (colours change because
  the party set / leader change) — **without** toggling `state.popupExpanded` or
  calling `fitMapToCountry()` (keep the user's zoom/pan). Nothing the user set
  is reset: an open record is re-found in the new ballot by its table key
  (district name, settlement EKATTE, or the three Sofia districts behind the
  merged polygon) and re-opened with the new numbers without expanding or
  collapsing the popup (`openRecord(r, { expand: false })`); only a place with
  no results in the new ballot falls back to `openOverview()`. A table sort by
  a candidate absent from the new ballot falls back to valid ↓ (it would
  otherwise order silently by zeros).

- **Shared title.** `index.html`'s hardcoded «…тур 1» `<h1>` is removed from the
  static markup; `app.js` sets it from the loaded ballot's `meta.election` on
  load and on every switch. `meta.election` is the **same for both ballots**
  (`Президент и вицепрезидент 10.2026 г.`, no «тур N») — the switcher is the one
  place the ballot is shown, so the title does not repeat it. `process.mjs`
  uses that single label (overridable by `--label`) and maps `--ballot` only to
  the matching `dataDate` (`25.10.2026` / `01.11.2026`).

- **Pipeline (`process.mjs`).** Replace the hardcoded `dataDate` with a
  `--ballot ballot1|ballot2` flag (plus optional `--label`/`--date` overrides);
  the election label stays a single shared default.
  Run once per export:
  - extract each zip's `Актуализирана база данни/*` into
    `exports/processed/<ballot>` (gitignored) — `..._tur1_...` → `ballot1`,
    `..._tur2_...` → `ballot2`;
  - `process.mjs --in exports/processed/ballot1 --out data/ballot1 --ballot ballot1`,
    then `--out data/ballot2 --ballot ballot2`.
  The script already globs `--in` recursively, so per-ballot extraction dirs work
  without other changes.

- **Geometry stays shared (`build-geo.mjs`).** The shared `*.geojson` is built
  once. `build-geo.mjs` reads a **canonical ballot's** `settlements.json` (pick
  `ballot2`, the default) to decide which EKATTEs need polygons; because the
  polled-section set is ~identical across ballots the geometry is the same
  either way. `check-geo.mjs` verifies the shared geo against each ballot's
  aggregates.

- **Validation (`validate-data.mjs` / `check-geo.mjs`).** Loop over both ballot
  subdirectories. The ballot-1-tuned `meta.stats.totalValid < 1_400_000` guard
  is genericised (the final ballot has a different, smaller valid-vote total), so
  a low ballot-2 total is not a false failure. `validate-data.mjs` also rejects a
  missing `meta.election` or one containing «тур» (the ballot must not be
  repeated in the title). The unit test that reads committed data
  (`test/app-core.test.js`, run by CI) must also follow the per-ballot layout:
  it loops `data/ballot1` and `data/ballot2` instead of the retired
  `data/{districts,meta}.json`.

- **Colour stability (invariant, not new logic).** Party ids are CIK-global and
  stable across ballots (e.g. Гюров is `4`, Йотова `25` in both; verified in the
  `..._tur2_...` export). Because `partyColor(pid)` is derived deterministically
  per id, a party keeps the same colour when the user switches ballots — no
  action required, but the tasks assert it.

- **Build + docs.** Any `app.js` change is re-minified
  (`node scripts/minify.mjs app.js`) to refresh `app.min.js`.
  `cik-processing` / `geo-processing` skills, `agents.md` and `readme.md` are
  updated for the two-ballot flow.

## Risks / Trade-offs

- **Risk:** `validate-data`'s `totalValid < 1_400_000` fails for ballot 2 (a
  smaller total) or passes spuriously for a corrupted ballot 2.
  - **Mitigation:** make the threshold per-ballot/generic and verify ballot 2's
    actual `totalValid` before relying on it.
- **Risk:** the `?ballot` param interaction clobbers or is clobbered by the
  existing `candidates` / `sort` / `q` params during back/forward navigation.
  - **Mitigation:** `ballot` is read/written in the same `loadStateFromUrl` /
    `updateUrl` pair; add a round-trip test (switch, then popstate) to the
    verification list.
- **Risk:** a stale `?candidates=<ballot1-only id>` survives a switch to ballot 2.
  - **Mitigation:** the existing per-ballot filter drops it; if none survive it
    falls back to the ballot's defaults (documented above).
- **Risk:** `sections.json` (~3.8 MB) now exists twice, roughly doubling the
  served payload.
  - **Mitigation:** only the active ballot's four files are fetched; the other
    is fetched only on an explicit switch. Acceptable for a static site.
- **Trade-off:** a place that exists in only one ballot cannot stay open across
  a switch; the popup then shows the totals.

## Migration Plan

1. Pipeline: extract both zips to `exports/processed/ballot1` and
   `exports/processed/ballot2`; add `--ballot ballot1|ballot2` / `--label` /
   `--date` to `process.mjs`; run it twice → `data/ballot1/*.json`,
   `data/ballot2/*.json`; keep the shared `*.geojson` (rebuild via
   `build-geo.mjs` from a canonical ballot if needed).
2. `app.js`: add `state.ballot` (number, default `2`), `loadGeometry()`,
   `loadBallot(b)`, refactor `loadData()`, the numeric `ballot` URL read/write,
   `localStorage` persistence, the `<h1>` set from `meta.election`, and the switch handler.
3. `index.html`: remove the hardcoded «тур 1» `<h1>`; add the `Тур 1 / Тур 2`
   segmented control (buttons `data-ballot="1"` / `"2"`, numbered icons, no
   `.filter-group`) above `#unit-mode`.
4. `style.css`: one `.seg-btn svg .seg-num` rule for the icon digit; otherwise
   reuses `.seg-btn`.
5. `validate-data.mjs` / `check-geo.mjs`: loop both subdirs; genericise the
   threshold.
6. Re-minify `app.min.js`.
7. Update skills, `agents.md`, `readme.md`.

## Open Questions

- ~~The exact title string per ballot~~ — resolved: render `meta.election`
  verbatim; it is shared across ballots and carries no «тур N» (the switcher
  shows the ballot).
