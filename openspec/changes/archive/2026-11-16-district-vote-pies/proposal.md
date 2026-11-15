# Proposal

## Why

In «Точки» mode every district marker is a single-colour circle that encodes only
the winner. On the first ballot the winner is often only 10–20 points ahead of the
runner-up (e.g. 41% vs 27%), so the map hides the actual race and makes every
district look more decisive than it is. The popup can show the full breakdown, but
only after a click — the map itself cannot be compared at a glance.

## What Changes

- In **«Точки» (dots) mode**, with the unit set to **«Райони» (districts)**, each
  district marker becomes a small pie chart instead of a solid winner-coloured dot.
- The pie shows the district's **top 3 candidates by votes**, plus a neutral
  **«Други»** slice for all remaining candidates, so the slices always sum to the
  record's valid votes.
- Slice angles are proportional to each candidate's share of the district's valid
  votes; slice colours reuse the existing per-candidate palette.
- The marker's radius keeps encoding turnout (same `6 + 22 * sqrt(valid / max)`
  scale as today) and the existing white ring/stroke, tooltip, click target and
  click behaviour (open the district record) are unchanged.
- **Unchanged:** the district and settlement choropleths, settlement dots, the
  popup/legend, table, filters, and all data files. No preprocessing or JSON
  schema change.
- With only two candidates (ballot 2) the pie is simply a two-colour split; no
  special case is needed.

## Capabilities

### New Capabilities
- `map-markers`: how the map's circle markers in «Точки» mode encode vote
  composition, starting with district-level pie markers.

### Modified Capabilities
<!-- None: the choropleth, popup/legend, and ballot behaviour keep their existing requirements. -->

## Impact

- `app-core.js` — a new pure helper that turns a record's `votes` into ordered pie
  slices (top 3 + remainder), unit-testable without Leaflet.
- `app.js` — the map-mode marker rendering for districts (`renderDistrictPoints`
  and the marker subclass) draws wedges on the existing canvas renderer.
- `test/app-core.test.js` — cases for the slice helper (ordering, remainder,
  fewer than 4 candidates, zero-vote candidates, rounding).
- `app.min.js` — regenerated with `node scripts/minify.mjs app.js style.css`.
- `scripts/ui-states.mjs` — the dots-mode assertion still needs to prove markers
  are painted; optionally extend it to check the new markers.
- No new dependencies, no data regeneration, no layout/CSS changes.
