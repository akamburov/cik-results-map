#!/usr/bin/env node
/**
 * ui-check.mjs — responsive layout checks in a real browser (Orca's built-in
 * browser, driven through the `orca` CLI). Zero dependencies.
 *
 * Run:   node scripts/serve.mjs &          # the site must be served
 *        node scripts/ui-check.mjs [baseUrl] [--keep] [--widths=393,800]
 *
 * baseUrl defaults to http://localhost:8000. --keep leaves the browser tab
 * open afterwards. The Orca CLI is taken from $ORCA_CLI_COMMAND, else `orca`.
 * When no Orca CLI is reachable the script prints SKIP and exits 0 (it is a
 * local check, not a CI step); any failed check exits 1.
 *
 * At every width (mobile emulation ≤ 700px) it loads ballot 1 (27 candidates —
 * the worst case for the popup and the chips) and asserts:
 *   - no horizontal page overflow;
 *   - the top bar is ONE row; the filter bar is ONE fixed-height row on the
 *     map tab, and on the table tab the same first row plus the search box +
 *     candidate chips on their own row(s) below; nothing in either bar is cut
 *     off (each control fully inside its bar and the viewport; visible button
 *     labels not truncated);
 *   - opening and closing the detail popup does not budge the map: the #map
 *     box, the map pane offset and the tile zoom level are unchanged;
 *   - the expanded popup overlays the map without covering the bars, and on
 *     small screens (≤ 700px) shows at most 4 candidate rows (4 fully visible);
 *   - switching to the table and back leaves the map (size, position, zoom)
 *     and the map tab's filter bar unchanged.
 */
import {
  MOBILE_MAX, orca, orcaAvailable, assertServed, inPage, settle as settleOn, loadAt,
  probeBars, probeMap, probePopup, ORCA,
} from './lib/browser.mjs';

const args = process.argv.slice(2);
const KEEP = args.includes('--keep');
const BASE = (args.find((a) => !a.startsWith('--')) ?? 'http://localhost:8000').replace(/\/$/, '');
const widthsArg = args.find((a) => a.startsWith('--widths='));
const WIDTHS = widthsArg
  ? widthsArg.slice(9).split(',').map(Number).filter(Boolean)
  : [360, 393, 600, 700, 701, 800, 899, 900, 1024, 1280, 1440];
const HEIGHT = 800;

// ---- runner ---------------------------------------------------------------

async function main() {
  if (!orcaAvailable()) {
    console.log(`SKIP ui-check: Orca CLI not available (${ORCA}).`);
    return 0;
  }
  await assertServed(BASE);

  const url = `${BASE}/?ballot=1`;
  const page = orca('tab', 'create', '--url', url).browserPageId;
  const failures = [];
  const fail = (w, msg) => failures.push(`${w}px: ${msg}`);
  const summary = [];

  try {
    for (const w of WIDTHS) {
      const mobile = w <= MOBILE_MAX;
      await loadAt(page, url, w, HEIGHT);
      // wait until the map stops moving (viewport emulation fires a late
      // resize that Leaflet handles on a later frame)
      const settle = () => settleOn(page, () => inPage(page, probeMap));
      await settle();

      const checkBars = (when) => {
        const p = inPage(page, probeBars);
        if (p.pageOverflow > 0) fail(w, `${when}: page overflows horizontally by ${p.pageOverflow}px`);
        for (const [sel, b] of Object.entries(p.bars)) {
          if (b.rows !== 1) fail(w, `${when}: ${sel} ${b.secondRowBelow === null ? '' : 'first row '}wraps onto ${b.rows} rows`);
          if (b.secondRowBelow === false) fail(w, `${when}: ${sel} search/candidates are not on their own row`);
          if (b.overflow > 1) fail(w, `${when}: ${sel} content overflows by ${b.overflow}px`);
          for (const c of b.cut) fail(w, `${when}: ${sel} cut off: ${c}`);
        }
        return p;
      };
      const toggle = async () => {
        inPage(page, () => document.querySelector('#detail-toggle').click());
        await settle();
      };

      // Map tab, popup collapsed
      const bars0 = checkBars('map');
      if (inPage(page, probePopup).expanded) await toggle();
      const map0 = inPage(page, probeMap);

      // Expand: map must not budge; popup overlays the map only
      await toggle();
      const map1 = inPage(page, probeMap);
      if (map1.drawOffsetError && (map1.drawOffsetError[0] || map1.drawOffsetError[1])) fail(w, `popup open: regions drawn shifted by ${map1.drawOffsetError}px`);
      if (map1.painted === 0) fail(w, 'popup open: map regions are not drawn');
      const pop = inPage(page, probePopup);
      if (!pop.expanded) fail(w, 'popup did not expand');
      if (map1.box !== map0.box) fail(w, `opening the popup resized #map (${map0.box} → ${map1.box})`);
      if (map1.pane !== map0.pane) fail(w, `opening the popup moved the map (${map0.pane} → ${map1.pane})`);
      if (map1.zoom !== map0.zoom) fail(w, `opening the popup changed the zoom (${map0.zoom} → ${map1.zoom})`);
      if (pop.anchoredGap !== 0) fail(w, `popup body not anchored to its title bar (gap ${pop.anchoredGap}px)`);
      if (pop.coversFilters || !pop.insideMap) fail(w, 'expanded popup extends above the map (covers the bars)');
      if (mobile) {
        const want = Math.min(4, pop.total);
        if (pop.full !== want || pop.partial > 0) {
          fail(w, `popup shows ${pop.full} full + ${pop.partial} partial candidate rows (want exactly ${want} full)`);
        }
      } else if (pop.heightPct > 31) {
        fail(w, `popup takes ${pop.heightPct}% of the viewport (max 30%)`);
      }
      checkBars('popup open');

      // Collapse: map back exactly where it was
      await toggle();
      const map2 = inPage(page, probeMap);
      if (map2.drawOffsetError && (map2.drawOffsetError[0] || map2.drawOffsetError[1])) fail(w, `popup closed: regions drawn shifted by ${map2.drawOffsetError}px`);
      if (map2.painted === 0) fail(w, 'popup closed: map regions are not drawn');
      if (map2.box !== map0.box || map2.pane !== map0.pane || map2.zoom !== map0.zoom) {
        fail(w, `closing the popup moved the map (${JSON.stringify(map0)} → ${JSON.stringify(map2)})`);
      }

      // Table tab and back
      inPage(page, () => document.querySelector('[data-tab="table"]').click());
      await settle();
      const barsT = checkBars('table');
      if (barsT.bars['.filters'].secondRowBelow !== true) fail(w, 'table: search/candidates row missing');
      if (inPage(page, () => document.querySelector('.table-wrap').getBoundingClientRect().height) < 100) {
        fail(w, 'table: too little room left for the table');
      }
      inPage(page, () => document.querySelector('[data-tab="map"]').click());
      await settle();
      const barsB = checkBars('map (back)');
      if (barsB.bars['.filters'].height !== bars0.bars['.filters'].height) {
        fail(w, `map tab filter bar height changed after visiting the table (${bars0.bars['.filters'].height} → ${barsB.bars['.filters'].height}px)`);
      }
      const map3 = inPage(page, probeMap);
      if (map3.drawOffsetError && (map3.drawOffsetError[0] || map3.drawOffsetError[1])) fail(w, `table → map: regions drawn shifted by ${map3.drawOffsetError}px`);
      if (map3.painted === 0) fail(w, 'table → map: map regions are not drawn');
      if (map3.box !== map0.box || map3.pane !== map0.pane || map3.zoom !== map0.zoom) {
        fail(w, `table → map moved the map (${JSON.stringify(map0)} → ${JSON.stringify(map3)})`);
      }

      summary.push(`${String(w).padStart(5)}px ${mobile ? 'mobile ' : 'desktop'}  filters ${bars0.bars['.filters'].height}px (table ${barsT.bars['.filters'].height}px)  ` +
        `popup ${pop.full}/${pop.total} rows (${pop.heightPct}% vh)  zoom ${map0.zoom}`);
    }
  } finally {
    if (!KEEP) {
      try { orca('tab', 'close', '--page', page); } catch { /* tab already gone */ }
    }
  }

  console.log(summary.join('\n'));
  if (failures.length) {
    console.error(`\nui-check FAILED (${failures.length}):\n  ` + failures.join('\n  '));
    return 1;
  }
  console.log(`\nui-check OK: ${WIDTHS.length} widths (${WIDTHS.join(', ')})`);
  return 0;
}

process.exitCode = await main().catch((e) => {
  console.error(`ui-check error: ${e.message}`);
  return 1;
});
