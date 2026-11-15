# Design

## Context

See `proposal.md` for motivation. The viewer consistently uses CIK's party id as
the identity of a candidate pair but names it `party` in front-end code. The data
layer is intentionally left alone: `meta.candidates[].partyId`,
`meta.partyColors`, `meta.parties` and the keys of `votes` mirror the CIK export
and are validated against the party register. Only viewer-facing symbols and DOM
ids change.

## Goals / Non-Goals

**Goals:**

- Make viewer code say "candidate" where it means the president+vice pair.
- Keep the rename a pure mechanical edit: no behaviour, schema, or palette
  change, so the diffs in the bundles stay limited to identifiers.

**Non-Goals:**

- Not renaming the persisted schema (`partyId`, `partyName`, `partyColors`) or
  `meta.parties`. That would require regenerating both ballots, reworking the
  `cik-processing` skill and `validate-data.mjs`, and breaking consumers.
- Not changing the colour algorithm, chip behaviour, or any URL parameter
  (`candidates=` already uses the generic word candidate).

## Decisions

### Rename only on the viewer side, annotate the boundary

Every viewer symbol that names a party where it means a candidate is renamed:
`partyColorOf` → `candidateColorOf`, `partyColor` → `candidateColor`,
`countOverallOf`/`countOverall` parameter `partyId` → `candidateId`, local
variables, and `#party-chips`/`.party-chips` → `#candidate-chips`/
`.candidate-chips`. The one place the data field name is mandatory —
`meta.candidates[].partyId` and `meta.partyColors` — is kept and documented with
a short comment so future readers know why the viewer calls it candidate while
the schema says party.

Rationale: `candidateId` is accurate because this election has exactly one
candidate pair per party/IC. A full schema rename to `candidateId` would be a
data migration with cross-file blast radius (regenerate data, rewrite the skill
and validator, touch tests and bundles) for no observable gain, and could
miscarry if a later election has multiple pairs per party. Descope it.

Alternatives considered:

- **Rename the schema too (`partyId` → `candidateId`, `partyColors` →
  `candidateColors`)**. Cleanest vocabulary but a breaking data change with
  regeneration, skill and validator rework; deferred as noted.
- **Leave everything as-is and only fix comments (with perhaps `listId`)**.
  Rejected: the DOM id and colour helper are the most visible "party" wording and
  are cheap to rename without touching data.
- **Use `listId` (the CIK `listNo`)**. Rejected as the primary name: `listNo` is
  a ballot numbering that many candidates share (e.g. `listNo: "1"` for many),
  so it is not the unique identity votes are keyed by; `partyId` remains the join
  key. `listId` is noted as the durable fallback if a future election breaks the
  1:1 party↔candidate mapping, but it is out of scope here.

### Rename order to keep the tree compiling at every step

`app-core.js` exports first, then `app.js` imports, then `index.html`/`style.css`
DOM ids, then comments and tests, then regenerate bundles. This keeps
`node --check` and the unit suite green at each checkpoint and avoids a
half-renamed state where the bundle still references an old export.

Timing: the in-flight `district-vote-pies` change should land after (or be
rebased onto) this rename so both do not fight over the same marker code. The
pies helper names its slice id generically, so the overlap is a few lines in
`app.js` only.

## Risks / Trade-offs

- **Forgetting a reference to the old export breaks the bundle silently at
  runtime** → mechanical rename then rebuild the bundle and run the unit suite
  plus the UI smoke tour; the UI-state probe only looks at pixels, so failures
  surface as either a build error or an app.js ReferenceError under
  `node --test`/`serve.mjs`.
- **`meta.partyColors` and `candidates[].partyId` lingering in viewer code read
  as inconsistent with the `candidate*` names** → document the boundary with a
  comment and keep those accesses few and clearly flagged as CIK-schema fields.
- **Bundle diff noise** → expected for a rename; esbuild minifies variable names,
  so the committed diff is mostly DOM ids, comment strings, and function names
  that survive minification (all of `app.min.js`'s renames are only hit by
  greps/UI, not by correctness).
- **Rename collides with the open `district-vote-pies` change** → apply this
  rename first and rebase pies onto it; the design ties ordering explicitly.

## Migration Plan

Static front-end rename, no data or storage migration. Deploy by committing the
renamed source, tests, and regenerated bundles. Rollback is reverting those
files; no persisted state or URL is affected (`candidates=` and the theme keep
working).
