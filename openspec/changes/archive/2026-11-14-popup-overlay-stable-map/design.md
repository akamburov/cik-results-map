# Design

## Context

The map view is a flex column: `#map` (`flex: 1`) above `#map-detail` (the title bar plus the body). Before this change:
- Expanding the body grew `#map-detail` and shrank the map: a fixed `30vh`, or `70vh` on mobile.
- `setPopupExpanded` called `invalidateSize()`, which pans by default, and then `fitMapToCountry()` on expand.
- The table tab hid `#map-view` with `display: none`, so Leaflet saw a 0×0 container. The app saved and restored the view through lat/lng on return.
- The filter bar used `flex-wrap: wrap`, and captions were hidden only at ≤700px.

Leaflet 2 tracks container size changes on its own, through a ResizeObserver and window resize, by panning the map pane. Combined with the app's own size and view handling, this produced the misalignment and the 1px drift. See proposal.md for the motivation.

## Goals / Non-Goals

**Goals:**
- The map container never changes size because of the popup or a tab switch, so Leaflet never re-lays out and the user's view is never touched.
- The filter bar has a deterministic height per tab and breakpoint.
- A repeatable browser check catches regressions at many widths.

**Non-Goals:**
- No change to popup content, the title text, the overview/record logic, or the boot fit.
- No change to the table layout itself.
- The UI check is not a CI step; it needs a desktop browser.

## Decisions

- **Overlay by anchoring the body to the title bar.** `#map-detail` stays in the layout as a fixed-height strip under the map. The title bar is always present, so the map's height is constant. `.detail-body` is `position: absolute; bottom: 100%`, so it opens upward over the map. `#map-detail` gets `z-index: 1100`, above Leaflet's panes and controls (≤1000), because `#map` creates no stacking context.
  - *Alternative:* overlaying the whole popup, including the title bar, on the map. Rejected: the collapsed bar would hide Leaflet's attribution and zoom controls, which would need offsetting.
- **`setPopupExpanded` only toggles the class and ARIA.** There is no `invalidateSize`, `renderMapLayers` or fit. The boot path still calls `fitMapToCountry()` once.
- **Exact 4-row cap.** `.detail .row` gets `line-height: 20px`, so each candidate is 24px of row plus a 4px share bar, 28px in total. The mobile body is `max-height: calc(4 * 28px + 5px)` (4px top padding plus 1px border) with no bottom padding: in a scroll box, bottom padding would reveal a sliver of the 5th row.
- **Two breakpoints.**
  - 700px stays the "mobile" breakpoint: the popup starts collapsed, there is the 4-row cap, and spacing is compact.
  - A separate `max-width: 899px` query hides captions. It is derived from the measured width of the labelled map-tab row (≈872px), so the row never wraps.
  - On the map tab the bar has a fixed `height` (54/50/46px) with `flex-wrap: nowrap`.
- **Table tab second row via a class.** `syncControlsToState` toggles `.filters.is-table`, which restores the wrapping layout. `#table-controls` gets `flex-basis: 100%`, and the chips wrap with `max-height: 96px` and scroll beyond that.
  - *Alternative:* `:has()`. Rejected in favour of an explicit class tied to `state.tab`.
- **The hidden map stays laid out.** `#map-view:not(.active)` uses `display: flex; position: absolute; inset: 0; visibility: hidden; pointer-events: none` instead of `display: none`. The taller table filter bar would otherwise shrink it, so the app pins its pixel height when leaving the map tab and clears the pin on return. `main` gets `overflow: hidden`, so the pinned view can't add page scroll. On return, `invalidateSize({ pan: false })` is a no-op unless the window really was resized. This replaces the lat/lng save/restore, which drifted by 1px.
- **Readability.** The `.detail .bar` gradient background and the `--bar-to` token are removed; rows keep the 4px share bar.
- **Browser check.** `scripts/ui-check.mjs` drives Orca's built-in browser through its CLI, with no dependencies.
  - Each probe is a serialised in-page function.
  - Before every probe the script steps through real animation frames, because background tabs may not render on their own and Leaflet's resize handling runs on frames.
  - It asserts the observable rules of the spec at 11 widths, and `--widths=` narrows a run.
  - It prints SKIP without an Orca CLI.

## Risks / Trade-offs

- [The overlay hides part of the map while expanded] → It is bounded: 4 rows on mobile, ≤30% of the viewport on desktop. Collapsing restores the full view with nothing moved.
- [The 28px row height is hard-coded in CSS] → The UI check asserts exactly 4 full rows and no partial one, so a font or row change fails loudly.
- [The 899px caption breakpoint is tied to today's labels] → The UI check fails at 899/900px if the labelled row would wrap or be cut off.
- [A window resize while on the table tab leaves the hidden map at the pinned height] → On return the pin is cleared and Leaflet resizes once, anchored top-left with `pan: false`. This is acceptable because the window really changed.
- [UI check timing in a background tab] → The script drives frames explicitly and waits for the map probe to be stable across reads.

## Migration Plan

This is static-site only: regenerate `app.min.js` and `style.min.css`, then deploy as usual. To roll back, revert the commit.
