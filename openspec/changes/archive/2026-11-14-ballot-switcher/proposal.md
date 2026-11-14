# Proposal

## Why

The presidential election (`Президент и вицепрезидент 10.2026`) is decided in two
ballots. The CIK publishes **two** separate open-data exports — `..._tur1_...`
(first round, 25.10.2026, 27 candidates) and `..._tur2_...` (final round,
01.11.2026, 2 candidates, the runoff) — but the site can only show one at a
time: `process.mjs` hardcodes a single export, `data/` holds a single set of
result files, and the app fetches a single fixed path with a hardcoded
«…тур 1» title. A user cannot see the final (runoff) result, nor switch
between the two rounds, and the two zips already sitting in `exports/` cannot be
surfaced at all.

## What Changes

- The data pipeline emits **per-ballot result sets** into subdirectories:
  `data/ballot1/{meta,districts,settlements,sections}.json` and
  `data/ballot2/{…}.json`. The choropleth geometry
  (`data/districts.geojson`, `data/settlements.geojson`) stays **shared** at the
  root — boundaries and the polled-section set are identical across ballots.
- `process.mjs` stops hardcoding the election label / date; it takes a
  `--ballot ballot1|ballot2` (plus `--label`/`--date`) and is run once per
  ballot. `ballot1`/`ballot2` are the internal names; the `tur1`/`tur2` tokens
  exist **only** as the CIK zip filenames.
- The viewer gains a **ballot switcher** (`Тур 1 / Тур 2`, a single gapless
  segmented control above the existing `Райони / Населени места` control; each
  icon carries its ballot number so the buttons differ on mobile, where only
  icons show). Selecting a ballot
  re-fetches that ballot's four result files, re-derives the candidate set /
  colours / defaults, and re-renders map, table and popup — the shared geometry
  is kept and the map view is not moved.
- The **final ballot (ballot 2) is the default** on load (the runoff is the
  result users care about). The first round is reached by the switcher.
- The choice is **persisted** in the URL as a numeric switch
  (`?ballot=1`, emitted only when not the default) and in `localStorage`,
  mirroring the existing theme pattern.
- The page **title** comes from `meta.election` instead of the hardcoded «…тур 1»
  string; `meta.election` is shared across ballots and has **no** «тур N» — the
  switcher already shows the ballot.
- `validate-data.mjs` / `check-geo.mjs` validate each ballot subdirectory; the
  tur1-tuned `totalValid` threshold is genericised so ballot 2 (a smaller total)
  still passes.
- Skills (`cik-processing`, `geo-processing`), `agents.md` and `readme.md` are
  updated for the two-ballot flow.

## Capabilities

### New Capabilities
- ballot-selection: the site presents the presidential election's two ballots as
  switchable result sets — a switcher control, per-ballot data layout, a shared
  geometry layer, the final ballot as default, URL/localStorage persistence, and
  a shared title — all while keeping the same party colour across ballots.

### Modified Capabilities
- (none — `map-legend-popup` is unaffected; the popup simply re-renders from the
  newly loaded ballot data.)

## Impact

- app.js — per-ballot load + switch, `state.ballot` (number), switcher control, title from `meta.election`
- index.html — ballot switcher control (numbered icons, no `.filter-group` gap); remove the hardcoded «тур 1» title
- style.css — one `.seg-num` rule for the icon digit (otherwise reuses `.seg-btn`)
- data/ — regenerated as `data/ballot1/*.json` + `data/ballot2/*.json`; geo stays shared
- .agents/skills/cik-processing/scripts/process.mjs — `--ballot ballot1|ballot2` → date, one shared label, per-ballot output
- .agents/skills/geo-processing/scripts/build-geo.mjs + check-geo.mjs — read a ballot's settlements.json; verify per ballot
- scripts/validate-data.mjs — loop both ballot subdirs, genericised threshold, reject «тур» in `meta.election`
- test/app-core.test.js — committed-data test reads `data/ballot{1,2}/` instead of the retired `data/*.json`
- scripts/minify.mjs — re-run to produce app.min.js after the app.js change
- .agents/skills/cik-processing/SKILL.md, .agents/skills/geo-processing/SKILL.md, agents.md, readme.md — two-ballot docs
