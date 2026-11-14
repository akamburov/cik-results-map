# Ballot Selection Specification

## Purpose

Lets the user read the presidential election's results for each of its two ballots
(first / final round) and switch between them, with the final ballot as the
default, a shared choropleth geometry, a persisted numeric choice, and a
shared election title (the switcher alone identifies the ballot).

## Requirements

### Requirement: The site SHALL offer a ballot switcher
The site SHALL present a control to switch between the presidential election's two ballots — labeled `Тур 1` (first round) and `Тур 2` (final round) — as a single continuous segmented control (no gap between the two options), using the same pressed-state convention as the existing map/unit controls. Each option's icon SHALL carry its ballot number (bottom-right), so the options stay distinguishable when only icons are shown.

#### Scenario: Switcher is shown
- **WHEN** the page is rendered
- **THEN** a `Тур 1` / `Тур 2` control is visible and exactly one option is marked active

#### Scenario: Selecting a ballot
- **WHEN** the user clicks the other ballot option
- **THEN** that option becomes active and the results for the selected ballot are shown

#### Scenario: Icon-only view
- **WHEN** the option labels are hidden (narrow / mobile viewport)
- **THEN** the two options are distinguishable by the number in their icons

### Requirement: The final ballot SHALL be the default
On load, with no ballot specified in the URL or stored preference, the site SHALL show the final ballot (ballot 2).

#### Scenario: Default load
- **WHEN** the page loads with no `?ballot` parameter and no stored choice
- **THEN** the final ballot (ballot 2) is the active one and its results are displayed

#### Scenario: Stored preference wins over the default
- **WHEN** a previous visit stored ballot 1
- **THEN** the page loads on ballot 1 unless the URL overrides it

### Requirement: Switching SHALL swap results while keeping the geometry and the map view
Switching ballots SHALL replace the results data (parties, candidates, colours, per-region and per-settlement aggregates, and the popup) for the selected ballot while keeping the shared choropleth geometry and the current map view (pan and zoom), and SHALL NOT move or re-fit the map.

#### Scenario: Results re-render on switch
- **WHEN** the user switches from the final ballot to the first round
- **THEN** the map colours, the table, the candidate chips, and the national overview reflect the first round's data, and the map stays at its current pan and zoom

#### Scenario: Shared geometry is not refetched or re-fitted
- **WHEN** the user switches ballots
- **THEN** the choropleth is drawn from the shared geometry and the map is not re-fitted to the country

#### Scenario: An open record stays open on switch
- **WHEN** a region or settlement record is open and the user switches ballots
- **THEN** the popup keeps showing the same place with the newly selected ballot's numbers, stays expanded or collapsed as it was, and its table row stays highlighted

#### Scenario: A place missing from the other ballot
- **WHEN** the open place has no results in the newly selected ballot
- **THEN** the popup shows that ballot's national overview

#### Scenario: Sort by a candidate not in the other ballot
- **WHEN** the table is sorted by a candidate's votes and the newly selected ballot has no such candidate
- **THEN** the table falls back to the default sort (valid votes, descending) and the URL no longer carries the old sort

### Requirement: The ballot choice SHALL be persisted in the URL as a numeric switch
The URL SHALL carry the selected ballot as a number, emitting a non-default ballot only, mirroring the existing convention for unit and map-mode.

#### Scenario: Non-default is emitted
- **WHEN** the user selects the first round (ballot 1)
- **THEN** the URL contains `?ballot=1`

#### Scenario: Default is not emitted
- **WHEN** the final ballot (ballot 2) is active
- **THEN** the URL does not contain a `ballot` parameter

#### Scenario: Other parameters survive
- **WHEN** the URL carries `candidates`, `sort`, or `q` alongside a ballot switch
- **THEN** back/forward navigation preserves the ballot together with those other parameters

### Requirement: The ballot choice SHALL be stored across visits
The selected ballot SHALL be remembered between visits (like the theme), with the URL taking precedence over the stored choice, which takes precedence over the default.

#### Scenario: Remembered across reloads
- **WHEN** the user selects ballot 1 and reloads the page without a URL parameter
- **THEN** the page reloads on ballot 1

### Requirement: The page title SHALL NOT repeat the ballot
The page title SHALL be taken from the loaded ballot's `meta.election` rather than a fixed string in the markup. `meta.election` SHALL be the same for both ballots and SHALL NOT contain a «тур N» number — the switcher already shows which ballot is active.

#### Scenario: Title on load
- **WHEN** the page loads on either ballot
- **THEN** the title is the election label (e.g. «Президент и вицепрезидент 10.2026 г.») with no «тур N»

#### Scenario: Title on switch
- **WHEN** the user switches ballots
- **THEN** the title stays the same and only the switcher's active option changes

### Requirement: Results data SHALL be served per ballot with a shared geometry
Each ballot's result files (`meta`, `districts`, `settlements`, `sections`) SHALL be served from that ballot's own location, while the choropleth geometry is served once and shared across both ballots.

#### Scenario: Per-ballot results
- **WHEN** the app loads a ballot
- **THEN** it fetches that ballot's own `meta`, `districts`, `settlements`, and `sections` files from its `ballot` directory

#### Scenario: Shared geometry
- **WHEN** either ballot is active
- **THEN** the choropleth is drawn from the same shared geometry files, independent of the active ballot

### Requirement: A party common to both ballots SHALL keep the same colour
A party or candidate committee present in both ballots (identified by the same CIK id) SHALL render with the same colour regardless of the active ballot.

#### Scenario: Colour stability across ballots
- **WHEN** a party common to both ballots (e.g. the candidate with CIK id 4) is shown on ballot 1 and ballot 2
- **THEN** it is coloured identically on both

### Requirement: Candidate columns SHALL be remembered per ballot
The table's selected candidate columns SHALL belong to the ballot they were chosen on. Switching ballots SHALL show the new ballot's own selection (its default top candidates the first time) and SHALL NOT carry the other ballot's selection into the view or the URL.

#### Scenario: Default columns follow the ballot
- **WHEN** the user has not changed the columns and switches from ballot 1 to ballot 2 and back
- **THEN** ballot 2 shows its default columns, ballot 1 shows its default columns again, and the URL carries no `candidates` parameter

#### Scenario: A custom selection survives a round trip
- **WHEN** the user changes the columns on ballot 1, switches to ballot 2, and back
- **THEN** ballot 2 shows its own columns and ballot 1 shows the user's selection again, with the URL carrying it only while ballot 1 is shown
