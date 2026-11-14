# Spec Delta

## MODIFIED Requirements

### Requirement: Popup title bar SHALL toggle the popup body
The popup SHALL have a title bar that is always visible and a body that expands and collapses when the title bar is clicked; the title bar SHALL NOT offer a close button and SHALL indicate the state with an up/down chevron.

#### Scenario: Collapse an expanded popup
- **WHEN** the popup is expanded and the user clicks the title bar
- **THEN** the body collapses so only the title bar remains visible, and the chevron points down

#### Scenario: Expand a collapsed popup
- **WHEN** the popup is collapsed and the user clicks the title bar
- **THEN** the body expands over the map, the chevron points up, and the map keeps its current size, pan and zoom

#### Scenario: Title bar reflects state
- **WHEN** the popup changes between expanded and collapsed
- **THEN** the title bar conveys the state to assistive technology (e.g. `aria-expanded`)

### Requirement: Desktop SHALL show the national overview on initial load
On viewports wider than the mobile breakpoint, the popup SHALL be expanded on initial load showing the national overview, and the map SHALL be initially fitted so the whole country is visible.

#### Scenario: Initial desktop load
- **WHEN** the page loads on a desktop-width viewport
- **THEN** the popup is expanded with the overview and the full map extent (all regions, including `32. Извън страната` on the map where geometry exists) is visible

#### Scenario: Whole country stays visible after toggling
- **WHEN** the popup is expanded or collapsed on desktop
- **THEN** the map is neither resized nor re-fitted: the user's pan and zoom stay exactly as they were, so a country that was fully visible stays fully visible apart from the area the overlay covers

### Requirement: Mobile SHALL start collapsed and expand on tap
On viewports at or below the mobile breakpoint, the popup SHALL load collapsed and the title bar SHALL be the control that opens it; the header SHALL render as a single line.

#### Scenario: Initial mobile load
- **WHEN** the page loads on a mobile-width viewport
- **THEN** only the popup title bar is visible, the map occupies the remaining height, and the header occupies one line

#### Scenario: Mobile expand
- **WHEN** the user taps the popup title bar on mobile
- **THEN** the body expands over the map showing exactly four candidate rows in full (no partial fifth row), scrolls internally for the rest, and the tap on the title bar collapses it again

### Requirement: Filter controls SHALL adapt to the viewport
Filter and mode controls SHALL show an icon plus a caption when the labelled controls fit on one line and an icon only otherwise, keeping an accessible name in both cases. On the map tab the filter row SHALL be a single fixed-height line at every width; on the table tab the search box and candidate chips SHALL sit on their own row below it.

#### Scenario: Desktop filter labels
- **WHEN** the page renders on a viewport wide enough for the labelled controls to fit on one line
- **THEN** each map/table, ballot, unit, and map-mode control shows both its icon and its caption

#### Scenario: Mobile filter icons
- **WHEN** the page renders on a mobile-width viewport, or on any viewport too narrow for the labelled controls to fit on one line
- **THEN** those controls show only their icons, keep an accessible name (label or title), expose their pressed state, and the filter row remains one line

#### Scenario: Map tab filter row never wraps
- **WHEN** the map tab is shown at any viewport width
- **THEN** the filter controls occupy exactly one line of constant height and none of them is cut off

#### Scenario: Table tab second row
- **WHEN** the table tab is shown
- **THEN** the first filter line is the same as on the map tab, and the search box and candidate chips appear on their own row(s) below it, the chips wrapping up to a bounded height and scrolling beyond it

## ADDED Requirements

### Requirement: The expanded popup SHALL overlay the map without moving it
The expanded popup body SHALL be drawn on top of the map, anchored to the popup title bar, and SHALL NOT change the map's size, pan or zoom when it opens or closes. It SHALL NOT cover the header or filter bars.

#### Scenario: Opening a record keeps the view
- **WHEN** the user zooms the map, then opens a region, settlement, or section on the map
- **THEN** the popup shows that record and the map stays at the user's pan and zoom (the only exception is «show on map» from the table, which may pan to an off-screen place)

#### Scenario: Regions stay aligned with the base map
- **WHEN** the popup is expanded and collapsed again, on any viewport width
- **THEN** the coloured regions remain aligned with the base map underneath

#### Scenario: Desktop popup height is bounded
- **WHEN** the popup is expanded on a viewport wider than the mobile breakpoint
- **THEN** it takes at most 30% of the viewport height and scrolls internally for the rest

### Requirement: Switching tabs SHALL keep the map view
Switching from the map tab to the table tab and back SHALL leave the map's size, pan and zoom unchanged.

#### Scenario: Map unchanged after visiting the table
- **WHEN** the user pans or zooms the map, switches to the table tab, and switches back
- **THEN** the map is shown at the same size, pan and zoom, with the regions aligned to the base map

### Requirement: Table rows SHALL offer «show on map»
Each table row SHALL have a map button before its district or settlement name that opens that row's record in the popup and switches to the map tab; clicking elsewhere in the row SHALL do nothing. The map SHALL pan to the place only when it is outside the current view, and SHALL NOT change the zoom.

#### Scenario: Show a row on the map
- **WHEN** the user clicks the map button of a table row
- **THEN** the map tab is shown with the popup expanded on that row's record

#### Scenario: Off-screen place is brought into view
- **WHEN** the row's place lies outside the current map view
- **THEN** the map pans to it at the same zoom; when it is already visible the map does not move

#### Scenario: Row body is inert
- **WHEN** the user clicks a table row anywhere except its map button
- **THEN** nothing changes

### Requirement: The table SHALL follow the popup's record
When a record is shown in the popup, its table row(s) SHALL be highlighted and, the next time the table is shown, scrolled to the middle of the table's visible area. Returning to the national totals SHALL clear the highlight and scroll the table back to the top.

#### Scenario: Map click centres the row
- **WHEN** the user clicks a district or settlement on the map and then opens the table tab showing the same unit
- **THEN** that row is highlighted and scrolled to the middle of the table (or as close as the table's ends allow)

#### Scenario: Merged Sofia region
- **WHEN** the user clicks the merged «София (град)» region
- **THEN** the rows of districts 23, 24 and 25 are highlighted and the first of them is centred

#### Scenario: Unit switch shows the totals
- **WHEN** a record is shown and the user switches between districts and settlements
- **THEN** the popup shows the national totals (staying open or closed as it was), no table row is highlighted, and the map does not move

#### Scenario: Back to totals scrolls to the top
- **WHEN** the popup returns to the national totals (back arrow, empty-map click, or a districts/settlements switch)
- **THEN** no table row is highlighted and the table is scrolled to its first row

