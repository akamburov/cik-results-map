# Design

## Context

See `proposal.md` for motivation and `specs/map-markers/spec.md` for the
behaviour contract.

The current dots layer is a `Dot` (a `CircleMarker` subclass) added to a single
Leaflet `Canvas` renderer (`new Canvas()` in `initMap`). `renderDistrictPoints`
creates one `Dot` per district with `radius = 6 + 22 * sqrt(valid / maxValid)`
and a winner colour, and binds the tooltip and the popup click. `Dot` only
overrides `_clickTolerance` to widen the hit target. The canvas renderer draws a
circle per marker in its `_updateCircle`; there are only 32 district markers, so
per-marker drawing cost is negligible.

Every district record has `votes` (party id → votes) and `valid`, and the data
pipeline guarantees `sum(votes) === valid` for both ballots. Slice data can
therefore be derived at render time; no JSON or preprocessing change is needed.

## Goals / Non-Goals

**Goals:**

- Encode top-3 + «Други» composition in the district dots without adding a
  second rendering technology.
- Keep the marker's turnout-scaled radius, tooltip, click target and popup
  behaviour exactly as they are.
- Make slice computation pure and unit-testable outside Leaflet.

**Non-Goals:**

- Settlement markers, settlement choropleth, and district choropleth are not
  changed (settlement dots are 4,606 markers at a median 5 px radius, where a
  pie is unreadable and per-marker DOM would be a real regression).
- No legend changes, no new popup rows, no new tooltip content.
- No runtime candidate filtering of the pie: it always shows the record's own
  top three, independent of the table's candidate chips.
- No new dependency and no build-step change.

## Decisions

### Keep the canvas renderer and subclass the existing marker

Add `PieDot extends Dot` in `app.js`, carrying an ordered slice list. Override
`_updatePath()` to draw one arc per slice into the shared canvas context
(`this._renderer._ctx`) at `this._point` with radius `this._pxRadius`, then draw
the existing white outline. `_pxBounds`, `_containsPoint`, tooltip binding and
the click handler are inherited unchanged, so hit testing stays circular and the
canvas-relative bounds/clipping still work.

Alternatives considered:

- **`L.divIcon` with an inline SVG pie** — simple, but adds one absolutely
  positioned DOM element per marker, replaces circular hit testing with a
  rectangular hit box, and does not reuse the marker's turnout radius. It also
  stops scaling if settlement pies are added later.
- **A pie-chart Leaflet plugin** — rejected: the project intentionally has no
  map plugins beyond the vendored markercluster, and this is ~30 lines of
  canvas drawing.

The class is the only place that touches renderer internals (`_ctx`, `_drawing`,
`_point`, `_pxRadius`), and Leaflet is pinned to `2.0.0-beta.1` by the importmap.
If a future Leaflet upgrade breaks those fields, the fallback is the divIcon
approach; that would be a local change to `PieDot`, not to the spec.

### Compute slices in a pure `app-core.js` helper

Add `pieSlicesOf(votes, top = 3)` returning an ordered array of
`{ id, votes, share }`, where `id` is `null` for the aggregated «Други» slice and
`share` is a 0–1 fraction of the record's total votes. Rules:

- drop entries with zero/negative votes;
- sort by votes descending, then by party id (numeric, stable) so ties are
  deterministic;
- take the first `top`;
- append one remainder slice only when more than `top` candidates have votes;
- divide by the sum of the included votes (equal to `valid` by the data
  invariant), so the angles always fill the circle.

Alternatives considered: computing inside `renderDistrictPoints` (untestable
without a DOM/Leaflet, against the repo's `app-core.js` rule) and adding a
`pie` array to the JSON (a generated-data change for something derivable from
existing fields, and it would need a data regeneration).

### Colours: candidate palette plus a neutral remainder

Candidate slices use `partyColorOf(meta, id)`, the same source as the popup,
table and polygons. The «Други» slice uses a theme-aware neutral
(light grey in the light theme, dark grey in the dark theme) that is not in the
candidate palette. A thin white radial line between slices keeps adjacent
similar colours — the palette gives many minor candidates greys — readable, and
the existing white outline stays.

Alternatives considered: the existing diagonal hatch (it already means "no
polling section" on the settlement layer, so reusing it would overload its
meaning) and a candidate-grey for «Други» (indistinguishable from the grey minor
candidates). The theme's neutral is read when the marker is drawn; `applyTheme`
already calls `renderMapLayers()`, so a theme switch redraws with the right
neutral.

### Apply the pie only where the spec scopes it

`renderDistrictPoints` is the only call site that changes: it creates `PieDot`
with `pieSlicesOf(d.votes)` and keeps the existing radius formula, guard, tooltip
and click handler. `renderChoropleth`, `settlementChoropleth` and
`renderSettlementPoints` stay untouched. Ballot switches already call
`renderMapLayers`, so the pies redraw from the new `state.districts` without any
extra wiring.

## Risks / Trade-offs

- **Private Leaflet canvas fields may change** → pin is already in the importmap;
  keep the dependency confined to `PieDot`; verify the map paints in the manual
  smoke test and the UI-state tour; fall back to SVG/divIcon if needed.
- **Anti-aliasing seams between wedges** → draw each wedge with a same-colour
  hairline stroke and add the white separators, so gaps do not look like extra
  slices.
- **«Други» can be large on ballot 1 (11–22%) and visually competes with the top
  three** → that is the honest composition; the neutral colour and the popup's
  candidate rows keep it clearly non-candidate.
- **The UI-state test's "painted" heuristic looks for a saturated pixel** →
  district pies always contain at least one candidate slice with a saturated
  palette colour; if the heuristic proves brittle, update the test's probe, not
  the visual design.
- **Ballot 2 degenerates to a two-colour split** → acceptable and expected; the
  same code path handles it with no remainder slice.

## Migration Plan

No data migration and no schema change: it is a static front-end change. Deploy
by regenerating `app.min.js` (`node scripts/minify.mjs app.js style.css`) and
committing it with the source. Rollback is reverting `app.js`, `app-core.js`,
their tests, and the regenerated bundle; no stored state or data is involved.
