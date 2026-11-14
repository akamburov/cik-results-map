---
name: cik-processing
description: >-
  Process the Bulgarian Central Election Commission (ЦИК) "Актуализирана база данни"
  export into the compact JSON the static map/table site consumes. Use when the user
  asks to (re)generate the data, refresh election results, explain the CIK CSV formats,
  add or change the output schema, run the preprocessing, or debug the aggregation.
  Covers the CIK CSV field maps, the extraction of the zip, the dependency-free Node
  pipeline (bundled in this skill: `scripts/process.mjs`), the output JSON schema, and
  verification.
---

# CIK Election Data Processing

Convert the raw CIK election export into the `data/*.json` files the vanilla-JS
site loads. Everything here is **dependency-free Node** (built-ins only) and there is no
framework or build step.

## When to use this skill

- Regenerating or refreshing the data after a new CIK export arrives.
- Explaining what a CIK CSV field means or how a row is laid out.
- Adding/changing an output file or its schema.
- Debugging why a section is missing from the map or a total looks wrong.

## The data source

The raw exports are per-ballot zips whose filenames carry a `turN` token —
`tur1`/`tur2` exist **only** in these zip filenames (everywhere else the ballots are
named `ballot1`/`ballot2`):

- first round: `exports/results_cik_bg_pvr202610_tur1_opendata_export.zip` (25.10.2026, 27 candidates)
- final round: `exports/results_cik_bg_pvr202610_tur2_opendata_export.zip` (01.11.2026, 2 candidates)

Each zip contains two folders:

- **`Актуализирана база данни/`** — the CSV files we use. Extract **this** folder.
- **`suemg/`** — ballot-scan images. **Never** extract or process this.

The CIK publishes a `readme_*.txt` inside that folder describing every file; that readme
is the authoritative field spec. Files are **UTF-8, `;`-delimited**. Despite CIK docs
mentioning Windows-1251, the actual exports are UTF-8 — **do not transcode**.

Extraction target: `exports/processed/ballot<N>/<Актуализирана база данни>/` (gitignored) —
one dir per ballot, named by ballot, not by zip token:

```bash
mkdir -p exports/processed/ballot1 exports/processed/ballot2
unzip -o exports/results_cik_bg_pvr202610_tur1_opendata_export.zip "Актуализирана база данни/*" -d exports/processed/ballot1
unzip -o exports/results_cik_bg_pvr202610_tur2_opendata_export.zip "Актуализирана база данни/*" -d exports/processed/ballot2
```

## Files in the export

| File | Rows | Content |
|---|---|---|
| `cik_parties.txt` | 27 | Party / initiative-committee (P/IK) register |
| `cik_candidates.txt` | 27 | Candidate lists (president & vice-president) |
| `sections.txt` | 12,719 | Polling sections + GEO coords, region, settlement, flags |
| `votes.txt` | 12,719 | Per-section votes per party (total / paper / machine) |
| `protocols.txt` | 24,558 | Section protocol forms (reconciliation only) |

## CIK CSV field maps

`process.mjs` globs `exports/processed/` recursively to find these (date-suffixed names
like `votes_25.10.2026.txt`) — it does **not** hardcode the date.

### `cik_parties.txt`
`id;name` — the party/coalition/IC register. `name` may contain `–` (party –
full candidate names).

### `cik_candidates.txt`
`partyId;partyName;listNo;candidateName` — one row per president+vice pair.

### `sections.txt` (field index)
1. full section code `RR MM AA SSS` (2+2+2+3)
2. district id (`01`–`28`)
3. electoral region name (e.g. `01. БЛАГОЕВГРАД` … `32. Извън страната`)
4. EKATTE settlement code
5. settlement / country name
6. address
7. **longitude**
8. **latitude**
9. mobile-section flag (0/1)
10. sea-section flag (0/1)
11. machine count (optional — absent on some rows → 11 fields)

Notes:
- Keep only rows where **both** coords parse to finite numbers.
- Abroad sections have negative longitudes; inland bbox ≈ lon 22.3–28.6, lat 41.2–44.2.
- ~15 foreign rows have a malformed layout (a coordinate shifted into the wrong slot) —
  they fail the finite-coord check and are correctly skipped.

### `votes.txt`
`section;adminUnit;` then, for each party in order 1..N (N = party count, 27 here),
**six fields**: `partyNo; totalValid; paperValid; machineValid; machine1Valid;
machine2Valid`. With 27 parties each line = `2 + 27*6 = 164` fields — **parse as fixed
6-tuples starting at field 2**, don't guess or split naively.

### `protocols.txt`
One line per protocol **form** (more lines than sections — multiple forms per section).
Field 1 = form number, field 2 = section code.
- `24/26/28/30` = paper variants, `25/29` = machine, `32/41` = machine-summary.
- **Use it only for reconciliation**, not as the primary vote source.

## The pipeline

`process.mjs` (bundled in this skill at `scripts/process.mjs`) is the only
preprocessing step. It:
1. Scans `exports/processed/` recursively for the CSVs (ignoring any `suemg/` folder).
2. Streams them with Node's `readline` (built-in, no deps).
3. Joins `votes.txt` per-section data onto `sections.txt` rows (by section code).
4. Aggregates into electoral regions + settlements; assigns a deterministic color per
   party (golden-angle hue).
5. Writes the four JSON files (deterministically sorted keys, no pretty-printing).
6. Prints a reconciliation summary (parties, counted sections, total valid, leader).

### Run

From the repo root (paths default to `./exports/processed` and `./data`):

```bash
node .agents/skills/cik-processing/scripts/process.mjs \
  --in ./exports/processed/ballot1 --out ./data/ballot1 --ballot ballot1
node .agents/skills/cik-processing/scripts/process.mjs \
  --in ./exports/processed/ballot2 --out ./data/ballot2 --ballot ballot2
```

`--ballot ballot1|ballot2` selects the data date baked into `meta.json`
(ballot1 → 25.10.2026; ballot2 → 01.11.2026). `meta.election` is the same for both
ballots («Президент и вицепрезидент 10.2026 г.», no «тур N» — the site's switcher
already shows the ballot); `--label`/`--date` override individually. Output goes to `data/ballot<N>/*.json` — per-ballot
subdirectories with the shared `data/*.geojson` staying at the root.

Because the script reads paths from `--in`/`--out` (defaulting relative to the current
working directory), the skill is portable: copy it anywhere and pass explicit paths.
There is **no build step** anywhere else; the page loads JSON, not CSVs. (Previewing the
site is a separate, repo concern — `node scripts/serve.mjs`.)

## Output schema (data/ballot<N>/*.json)

The four result files are written **per ballot** (`data/ballot1/`, `data/ballot2/`);
the choropleth geometry (`data/districts.geojson`, `data/settlements.geojson`) is
shared across ballots and lives at the `data/` root.

### `meta.json`
`{ election, dataDate, parties:[{id,name}], candidates:[{partyId,partyName,listNo,name}],
partyColors:{id:"hsl(...)"}, stats:{ totalSections, sectionsWithCoords, countedSections,
uncountedSections, totalValid, leader:{id,votes} } }`.

- `totalSections` — every section in the export (12,719; matches CIK's "Брой на СИ").
- `sectionsWithCoords` — sections usable as map markers (12,364).
- `countedSections` — sections with nonzero valid votes (12,718; one no-coord mobile
  section, `092100062` Момчилград, has all-zero votes in the raw export — its protocol
  shows 19 valid ballots, all «Не подкрепям никого» (form 24, т. 7.2), i.e. 0 for lists).
- `totalValid` — sum over **all** sections, coord or not; must match CIK's 8.1
  "действителни гласове за кандидатските листи" within their quantization. Known diff
  (just 2 votes in 2026): the export's `votes.txt` per-party distribution lags the
  protocols for two sections — `020400036` (гр.Бургас, proto 127 vs votes 126) and
  `050900129` (с.Кутово, proto 24 vs votes 23); the live site recomputes from the
  newer DB. The party attribution of those 2 votes is unknown, so `votes.txt` stays
  the source of truth and we accept the ≤2-vote lag.

### `sections.json`
Array of sections with **finite** coords. Per-party votes stored **nonzero only**:
`{ id, district, region, ekatte, settlement, lon, lat, mobile, sea, machines, valid,
votes:{partyId:total}, lead:{id,votes}|null }`.

### `districts.json`
Per **electoral region** aggregate (32 units incl. `32. Извън страната`) with a centroid
(mean of section coords):
`{ name, sections, counted, valid, lon, lat, lead:{id,votes}|null, votes:{partyId:total} }`.

### `settlements.json`
Same shape as `districts.json` but grouped by EKATTE, plus a `region` field (the
settlement's electoral region, same string as `districts.json` `name`) used by the
viewer to disambiguate same-named settlements; sorted descending by `valid`.

A settlement almost always sits in one region. `гр.София` (EKATTE 68134) is the
exception — its sections span 23/24/25 ИР, so its `region` is the collapsed label
`СОФИЯ 23, 24, 25 ИР` (not just the first-seen `23. СОФИЯ 23 ИР`).

## Verification

`process.mjs` prints a summary; also eyeball:
- `meta.stats.totalSections` — every section in the export (ballot1: 12,719;
  ballot2: 12,717) · `totalValid` (ballot1 ≈ 1,454,357, official 8.1 = 1,454,359 —
  the export trails the live site slightly; ballot2 = 1,844,103).
- `meta.stats.sectionsWithCoords` ≈ 12.4k; every `sections.json` entry has finite
  `lon`/`lat`.
- Every party `id` in any `votes` maps to an id in `meta.parties`.
- `lead.id` in `districts.json`/`sections.json` exists in `meta.parties`.
- Running `process.mjs` twice yields identical output (determinism).
- Share the «Тур N» wording: UI labels are Bulgarian (the switcher; `meta.election`
  carries no ballot number); identifiers are
  `ballot1`/`ballot2`; `tur1`/`tur2` appear only in the zip filenames.

## Rules

- **Never commit** `exports/` (it is gitignored). Commit only source + regenerated
  `data/ballot*/**.json`.
- When you change `process.mjs`, re-run it and commit the regenerated JSON in the same
  change; keep the output schema above in sync with the code.
- User-facing strings, party names, and region names are **Bulgarian**; code identifiers
  and comments are English.
