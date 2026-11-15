# map-markers Specification

## Purpose

Lets users read the vote composition of each district marker on the map — the
leading candidates and the remaining share — at a glance, without opening the
popup.

## Requirements

### Requirement: District markers in dots mode SHALL show a vote-composition pie
With the unit set to «Райони» and the map mode set to «Точки», each district
marker SHALL be drawn as a pie chart of that district's vote composition instead
of a solid winner-coloured circle.

#### Scenario: First-round district pie
- **WHEN** the user selects «Райони», «Точки», and ballot 1
- **THEN** every district marker is a pie whose slices represent that district's candidates, not a single colour

#### Scenario: Two-candidate ballot
- **WHEN** ballot 2 (two candidates) is shown in district dots mode
- **THEN** each marker shows two slices proportional to the two candidates' shares, with no remainder slice

### Requirement: The pie SHALL show the top three candidates plus a remainder slice
The slices SHALL be the three candidates with the most votes in that district,
ordered from largest to smallest, followed by one «Други» (others) slice that
aggregates every remaining candidate with votes; candidates with zero votes SHALL
not get a slice.

#### Scenario: Top three are shown individually
- **WHEN** a district has at least three candidates with votes
- **THEN** its pie shows the three highest-vote candidates as separate slices, largest first

#### Scenario: Remainder aggregates the rest
- **WHEN** a district has more than three candidates with votes
- **THEN** a single neutral-coloured «Други» slice represents the sum of all candidates outside the top three

#### Scenario: No empty or zero slices
- **WHEN** a district has three or fewer candidates with votes
- **THEN** only the candidates with votes appear and no zero-width or empty remainder slice is drawn

### Requirement: Slice angles SHALL be proportional to valid votes and use candidate colours
Each slice's angle SHALL be proportional to that candidate's (or the remainder's)
share of the district's valid votes, so the slices sum to the whole circle. Each
candidate slice SHALL use the same colour as that candidate elsewhere in the app;
the remainder slice SHALL use a single neutral colour that is visually distinct
from candidate colours.

#### Scenario: Shares match the popup
- **WHEN** a district's popup record shows candidate shares of the valid vote
- **THEN** the same district's pie slices have the same relative proportions

#### Scenario: Colour consistency
- **WHEN** a candidate appears in a district pie and in the popup or table
- **THEN** the candidate's slice and swatch use the same colour

#### Scenario: Tie between candidates
- **WHEN** two candidates in a district have the same votes at the top-three boundary
- **THEN** the ordering between them is deterministic and stable across re-renders

### Requirement: Pie markers SHALL preserve the existing marker behaviour
The pie marker SHALL keep the existing district marker's position, turnout-scaled
radius, white outline, hover tooltip, click target and click behaviour: clicking
it opens that district's record in the popup and does not reset the popup to the
national overview.

#### Scenario: Size still encodes turnout
- **WHEN** two districts with different valid-vote totals are shown in district dots mode
- **THEN** the larger-turnout district's marker is drawn with the larger radius on the same scale as before

#### Scenario: Hover and click unchanged
- **WHEN** the user hovers or clicks a district pie marker
- **THEN** the existing district tooltip appears and the district's popup record opens, with no extra map movement

### Requirement: Other map views SHALL keep their current rendering
The pie SHALL apply only to district markers in dots mode. The district
choropleth, the settlement choropleth, and settlement dots SHALL keep their
existing winner-coloured rendering.

#### Scenario: Choropleth unchanged
- **WHEN** «Райони» and «Полигони» are selected
- **THEN** district polygons are still filled with the winner's colour and no pies are drawn

#### Scenario: Settlement dots unchanged
- **WHEN** «Населени места» and «Точки» are selected
- **THEN** settlement markers remain solid winner-coloured circles, not pies

### Requirement: Switching ballots SHALL redraw the pies with the new results
Changing the active ballot SHALL redraw district pies from that ballot's votes
without moving or re-fitting the map, matching the existing ballot-switch
behaviour.

#### Scenario: Ballot switch redraws slices
- **WHEN** a district pie is visible and the user switches ballots
- **THEN** the same district marker is redrawn from the newly selected ballot's votes while the map's pan and zoom stay unchanged

