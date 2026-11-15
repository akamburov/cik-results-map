# Tasks

## 1. Shared helpers (`app-core.js`)

- [ ] 1.1 Rename `partyColorOf` to `candidateColorOf` in `app-core.js`, keeping its `meta.partyColors[id]` lookup and `#888` fallback, and update its comment to say it returns a candidate colour keyed by the CIK party/IC id; verify `node --check app-core.js` succeeds and `grep -n "partyColorOf" app-core.js` is empty
- [ ] 1.2 Rename the `countOverallOf(districts, partyId)` parameter to `candidateId` and update comments that call the value a party where it means a candidate; verify `node --check app-core.js` succeeds
- [ ] 1.3 Update `test/app-core.test.js` imports, test names and comments to `candidateColorOf` / candidate wording, leaving the fixture's `partyId` and `partyColors` data fields unchanged; verify `node --test test/app-core.test.js` passes with no party-named viewer symbols left in the file

## 2. Viewer and DOM

- [ ] 2.1 Rename the `app.js` import and wrapper to `candidateColorOf` / `candidateColor`, rename local `partyId` parameters and variables to `candidateId`, and rename `#party-chips` to `#candidate-chips`; verify `node --check app.js` succeeds and every remaining `partyId` / `partyColors` reference is a data-schema access (`meta.candidates[].partyId`, `meta.partyColors`)
- [ ] 2.2 Add a short comment near the candidate colour helper explaining that `meta.candidates[].partyId` is the CIK party/initiative-committee id used as the candidate identity (1:1 in this election); verify the comment names the persisted schema without changing it
- [ ] 2.3 Rename `#party-chips` / `.party-chips` in `index.html` and `style.css`, and update the `agents.md` data-contract note to state that candidate identity is the CIK party/IC id; verify with `grep -rn "party-chips" index.html style.css app.js` returning nothing and with the chips rendering in `node scripts/serve.mjs`
- [ ] 2.4 Update remaining viewer comments that call an individual result a "party" where it means a candidate (e.g. the winner-cell comment and `ui-states.mjs` probe comment), leaving statements about `meta.parties` and the party register intact; verify `node --test test/app-core.test.js` still passes

## 3. Bundles and integration

- [ ] 3.1 Regenerate the committed bundles with `node scripts/minify.mjs app.js style.css`; verify the page loads from `app.min.js` / `style.min.css` without console errors and the chips still toggle table columns
- [ ] 3.2 With `node scripts/serve.mjs` running, run `node scripts/ui-check.mjs` and `node scripts/ui-states.mjs --smoke`; verify layout and interaction checks pass unchanged (the rename is not supposed to alter behaviour)
- [ ] 3.3 Manually confirm the candidate chips, popup swatches, table winner colours, and district/settlement fills still use the same colours, and that `?candidates=` URLs still restore the same columns

## Workflow follow-up

- If `district-vote-pies` is still unapplied, apply this rename first and rebase the pies change on it; then re-run the unit and UI checks.
- Archive the change after review and merge.
