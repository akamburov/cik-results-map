# Proposal

## Why

The viewer treats CIK's party / initiative-committee id as the identity of a
presidential candidate pair, but names it `party` throughout (`partyColorOf`,
`#party-chips`, `partyColor`, local `partyId` parameters). The user never sees a
party list on this site — they see candidates — so the code reads as if colours
and chips belong to parties when they belong to candidates. The data itself is
correct: `partyId` is the CIK field, and for this election it is 1:1 with a
candidate pair. Only the viewer's vocabulary is misleading. No runtime bug was
found, so this is a naming and readability change, not a behaviour fix.

## What Changes

- Rename viewer-facing symbols from party to candidate:
  - `partyColorOf` → `candidateColorOf`, `partyColor` → `candidateColor`.
  - `countOverallOf` / `countOverall` parameter `partyId` → `candidateId`.
  - Local variables in `app.js` and `app-core.js` from `partyId` to `candidateId`.
  - DOM ids and classes `#party-chips` / `.party-chips` → `#candidate-chips` /
    `.candidate-chips`, in `index.html`, `style.css` and `app.js`.
  - Test names and comments that call the value a party where it means a
    candidate.
- Add a short comment at the data boundary explaining that
  `meta.candidates[].partyId` is the CIK party/IC id and is used as the candidate
  identity (1:1 in this election).
- **Unchanged — this is important:** `meta.candidates[].partyId`,
  `meta.candidates[].partyName`, `meta.parties`, `meta.partyColors`, the keys of
  `votes`, `lead.id`, the `cik-processing` pipeline, all `data/**/*.json`, and
  `scripts/validate-data.mjs`. The persisted schema keeps mirroring CIK.
- **BREAKING:** none. The DOM ids are internal; no public URL parameter or JSON
  field changes.
- Regenerate `app.min.js` / `style.min.css` after the source rename.

## Capabilities

### New Capabilities
<!-- None: pure internal rename, no observable behaviour changes. -->

### Modified Capabilities
<!-- None. The change's .openspec.yaml sets skip_specs: true because every
     requirement in the existing specs still holds verbatim. -->

## Impact

- `app-core.js`, `app.js`, `index.html`, `style.css`, `test/app-core.test.js`,
  and the regenerated `app.min.js` / `style.min.css`.
- No changes to `data/`, the processing scripts, or the geodata.
- No new dependencies and no build-step change.
- The in-flight `district-vote-pies` change should land after (or be rebased on)
  this rename if both touch the same marker code; its helper already uses a
  generic `id`, so the overlap is small.
