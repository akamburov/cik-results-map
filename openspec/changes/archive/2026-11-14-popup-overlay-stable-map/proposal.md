# Proposal

## Why

Opening or closing the results popup resized the map, then re-fitted it to the country, and on mobile it left the canvas regions misaligned with the tiles. So the user lost their pan and zoom every time they read a breakdown. On small screens the popup took 70% of the viewport. At about 800px the filter row wrapped to a second line, so the bars shifted between states. The UI should stay put: the popup is an overlay, and the controls keep a stable layout.

## What Changes

- The popup body becomes an **overlay** drawn over the map. Expanding or collapsing it never resizes, pans or zooms the map. **BREAKING (spec behaviour):** the map no longer re-fits to the country on expand or collapse. The only automatic fit is the one on initial load.
- At or below the mobile breakpoint (700px), the expanded popup shows **exactly 4 candidate rows** and scrolls for the rest. Above it, the popup is capped at 30% of the viewport height.
- The detail rows drop their faint background gradient, which makes them easier to read. The proportional 4px bar under each row stays.
- **Map tab filter bar:** exactly one row of fixed height. Below 900px the captions collapse to icons, which is wider than the 700px mobile breakpoint, so the row never wraps (for example at 800px).
- **Table tab filter bar:** the same first row, plus its own row(s) for the search box and the candidate chips. The chips wrap up to a bounded height, then scroll.
- Switching between the map and table tabs keeps the map's size, pan and zoom exactly as the user left them.
- New local check `scripts/ui-check.mjs` verifies all of the above in a real browser (Orca's built-in browser) at 11 widths, from 360 to 1440px.

## Capabilities

### New Capabilities
- (none)

### Modified Capabilities
- `map-legend-popup`: changes to the popup's expand/collapse behaviour (overlay, no map resize or re-fit), its expanded size on mobile (4 rows), the filter-row layout per tab and breakpoint, and keeping the map view stable across tab switches.

## Impact

- style.css — the popup is an overlay (the title bar stays in the layout, the body is absolutely positioned above it); fixed row height and the 4-row cap on mobile; the map-tab filter bar has a fixed height and does not wrap, with a separate 900px breakpoint for icons only; the table-tab second row (`.filters.is-table`); the hidden map view stays laid out (`visibility: hidden`) instead of `display: none`; the `.detail .bar` gradient and `--bar-to` are removed.
- app.js — `setPopupExpanded` only toggles state and ARIA, with no `invalidateSize` or fit; the tab switch pins the hidden map view's height and drops the saved-view restore; the filter bar gets the `is-table` class on the table tab.
- app.min.js, style.min.css — regenerated.
- scripts/ui-check.mjs (new), readme.md, agents.md — the responsive check and its documentation.
