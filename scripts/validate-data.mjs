// CI-side validation of committed data/*.json invariants.
// The raw CIK exports (exports/) are gitignored, so regeneration is not possible
// on CI; instead we check the invariants the viewer relies on.
import { readFileSync } from 'node:fs';

const read = (f) => JSON.parse(readFileSync(`data/${f}`, 'utf8'));
const geoDistricts = read('districts.geojson'); // shared geometry sanity below

// Result data lives per ballot: data/ballot1/*.json (first round) and
// data/ballot2/*.json (final). Validate both against the same invariants.
const BALLOTS = ['ballot1', 'ballot2'];

let checked = 0;
for (const ballot of BALLOTS) {
  const meta = read(`${ballot}/meta.json`);
  const sections = read(`${ballot}/sections.json`);
  const districts = read(`${ballot}/districts.json`);
  const settlements = read(`${ballot}/settlements.json`);

  const partyIds = new Set(meta.parties.map((p) => p.id));
  if (partyIds.size !== meta.parties.length) throw new Error(`${ballot}: duplicate party ids`);

  // plausibility guard: any presidential runoff/round is in the hundreds of
  // thousands; the exact total differs per ballot, so check a loose floor only
  if (meta.stats.totalValid < 100_000) {
    throw new Error(`${ballot}: totalValid implausible: ${meta.stats.totalValid}`);
  }

  // the ballot is shown by the switcher, so the label must not repeat it
  if (!meta.election || /тур/i.test(meta.election)) throw new Error(`${ballot}: meta.election missing or contains a «тур» number: ${meta.election}`);
  if (!/^\d{2}\.\d{2}\.\d{4}$/.test(meta.dataDate)) throw new Error(`${ballot}: bad dataDate`);

  for (const [name, list] of [['sections', sections], ['districts', districts], ['settlements', settlements]]) {
    for (const e of list) {
      const lead = e.lead?.id ?? e.winnerId;
      if (!partyIds.has(lead)) throw new Error(`${ballot}: ${name} dangling winnerId: ${e.id} (${e.name})`);
      for (const [pid, n] of Object.entries(e.votes)) {
        if (!partyIds.has(pid)) throw new Error(`${ballot}: ${name} dangling vote id: ${pid} in ${e.id} (${e.name})`);
        if (!(n >= 0)) throw new Error(`${ballot}: ${name} negative votes: ${pid} in ${e.id}`);
      }
    }
  }

  for (const s of sections) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) {
      throw new Error(`${ballot}: section with bad coords: ${s.id} (${s.name})`);
    }
  }

  checked++;
  console.log(
    `${ballot} OK: ${sections.length} sections, ${meta.parties.length} parties, ` +
    `totalValid=${meta.stats.totalValid} (${meta.election}, ${meta.dataDate})`
  );
}

if (!geoDistricts.features || !geoDistricts.features.length) {
  throw new Error('shared districts.geojson has no features');
}
console.log(`data OK: ${checked}/${BALLOTS.length} ballots validated, shared geometry present`);
