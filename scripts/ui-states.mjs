#!/usr/bin/env node
/**
 * ui-states.mjs — model-based UI test: every action from every reachable UI
 * state, in a real browser (Orca's built-in browser via the `orca` CLI).
 *
 * Run:   node scripts/serve.mjs &
 *        node scripts/ui-states.mjs [baseUrl] [--widths=393,800,1280] [--max-steps=N] [--keep] [--verbose]
 *        node scripts/ui-states.mjs --smoke      # quick: a fixed ~22-step tour per width (~1–2 min)
 *
 * --smoke replaces the full walk (~370 edges per width, long) with SMOKE_TOUR
 * below: every action and feature once, in combinations that matter (ballot
 * switch with a record open / collapsed, table centring, show-on-map, a
 * settlement record), checked with the same model and assertions.
 *
 * State (64 combinations):
 *   tab (map|table) × ballot (1|2) × unit (districts|settlements)
 *   × map mode (choropleth|dots) × popup (collapsed|expanded) × content (overview|record)
 * The map-mode and popup controls are hidden on the table tab, but their state
 * persists there, so table states are distinct.
 *
 * Actions (each with the outcome the spec requires — the model below):
 *   tab, ballot, unit, mode       the four switches
 *   toggle                        popup title bar: expand ↔ collapse
 *   back                          «back to totals» (only while a record is shown)
 *   region                        click a region/marker on the map → record, expanded
 *   empty                         click empty map → overview
 *   showOnMap                     a table row's map button → map tab, record, expanded
 *
 * The walk is greedy: take an untested action from the current state, else
 * navigate (shortest path in the model) to the nearest state that still has
 * one, until every (state, action) edge has been exercised. Each click is the
 * pointer/mouse/click sequence dispatched at a screen point (a control's centre,
 * a canvas pixel inside a region) on whatever element is really under that
 * point — so a control hidden under an overlay is reported, and the map gets
 * genuine Leaflet hit-testing. After EVERY step it asserts:
 *   - the observed state equals the model's prediction;
 *   - the map has not budged: same box, pane offset and zoom as before, and the
 *     vector canvas sits where Leaflet puts it at rest (regions aligned) — the
 *     one exception is showOnMap, which may pan (never zoom) to an off-screen row;
 *   - a ballot switch keeps the open place (falls back to the totals only for a
 *     place missing from the other ballot — reported, not failed);
 *   - table: on the totals it is scrolled to the top with no row highlighted;
 *     with a record of the shown unit, that record's row is highlighted and
 *     visible, and centred when the table is first shown after the record opened;
 *   - popup: the back arrow shows iff a record is shown; the overview lists every
 *     candidate of the ballot under an «Общо» title; when expanded it is
 *     anchored to its title bar, stays inside the map, and shows exactly 4 full
 *     rows on mobile / at most 30% of the viewport on desktop;
 *   - bars: no horizontal overflow, map tab filter bar one row, table tab first
 *     row + search/chips row; nothing cut off;
 *   - the regions are actually drawn (choropleth canvas has painted pixels);
 *   - the URL never gains a `candidates` filter (the walk never edits columns);
 *   - no new console errors.
 * Widths alternate the boot tab (table, map, table, …) so the first switch to
 * a map that was laid out under the table is covered too.
 * `region` is skipped (reported, not failed) where no plain canvas feature is
 * on screen — e.g. settlement dots shown only as clusters, whose click zooms.
 */
import { readFileSync } from 'node:fs';
import {
  ORCA, MOBILE_MAX, orca, orcaAvailable, assertServed, evalJson, settle, loadAt,
  probeBars, probeMap, probePopup,
} from './lib/browser.mjs';

const args = process.argv.slice(2);
const KEEP = args.includes('--keep');
const VERBOSE = args.includes('--verbose'); // one line per step with its timing
const BASE = (args.find((a) => !a.startsWith('--')) ?? 'http://localhost:8000').replace(/\/$/, '');
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const WIDTHS = (opt('widths') ?? '393,800,1280').split(',').map(Number).filter(Boolean);
const MAX_STEPS = Number(opt('max-steps') ?? 2000);
const HEIGHT = 800;
const SMOKE = args.includes('--smoke');
// From the map tab on ballot 1 / districts / choropleth / totals (a table-tab
// boot first switches to the map). Each entry must be applicable in the state
// the model predicts — a mismatch fails the tour.
const SMOKE_TOUR = [
  'toggle', 'toggle',          // popup closed ↔ open, map must not move
  'region', 'ballot',          // open a district; ballot switch keeps it (new numbers)
  'tab', 'showOnMap',          // table: its row centred; a row's map button → map, record
  'toggle', 'ballot',          // collapse; ballot switch keeps the record AND the collapsed popup
  'back', 'tab',               // back to totals; table scrolled to the top, no highlight
  'unit', 'tab',               // settlements (on the table), back to the map
  'mode', 'region', 'mode',    // dots (a settlement dot, if one is clickable), back to polygons
  'region', 'tab', 'tab',      // a settlement record; its table row centred; back to the map
  'unit',                      // unit switch with a record open → totals, table cleared
  'region', 'empty',           // a district record; empty map → totals
  'ballot', 'tab', 'unit',     // switches from the totals; table top; unit on the table tab
];

// candidates per ballot, for the overview check
const CANDIDATES = Object.fromEntries([1, 2].map((b) => {
  const meta = JSON.parse(readFileSync(new URL(`../data/ballot${b}/meta.json`, import.meta.url), 'utf8'));
  return [b, meta.candidates.length];
}));

// ---- model -----------------------------------------------------------------

const flip = (v, a, b) => (v === a ? b : a);
const key = (s) => `${s.tab}/b${s.ballot}/${s.unit}/${s.mode}/${s.expanded ? 'open' : 'closed'}/${s.content}`;
const onMap = (s) => s.tab === 'map';

const ACTIONS = {
  tab:    { on: () => true, next: (s) => ({ ...s, tab: flip(s.tab, 'map', 'table') }) },
  // the open place stays open with the other ballot's numbers (a place absent
  // from that ballot falls back to the totals — tolerated in the runner)
  ballot: { on: () => true, next: (s) => ({ ...s, ballot: 3 - s.ballot }) },
  // a unit switch shows the totals (records do not carry over between units)
  unit:   { on: () => true, next: (s) => ({ ...s, unit: flip(s.unit, 'districts', 'settlements'), content: 'overview' }) },
  mode:   { on: onMap, next: (s) => ({ ...s, mode: flip(s.mode, 'choropleth', 'dots') }) },
  toggle: { on: onMap, next: (s) => ({ ...s, expanded: !s.expanded }) },
  back:   { on: (s) => onMap(s) && s.content === 'record', next: (s) => ({ ...s, content: 'overview' }) },
  region: { on: onMap, next: (s) => ({ ...s, content: 'record', expanded: true }) },
  empty:  { on: onMap, next: (s) => ({ ...s, content: 'overview' }) },
  showOnMap: { on: (s) => s.tab === 'table', next: (s) => ({ ...s, tab: 'map', content: 'record', expanded: true }) },
};
const applicable = (s) => Object.keys(ACTIONS).filter((a) => ACTIONS[a].on(s));

/**
 * Shortest action path (in the model) from `s` to a state with an untested
 * edge, never routing through a `blocked` edge (one that had no target).
 */
function planTo(s, done, blocked) {
  const seen = new Set([key(s)]);
  const queue = [[s, []]];
  while (queue.length) {
    const [cur, path] = queue.shift();
    if (path.length && applicable(cur).some((a) => !done.has(`${key(cur)}|${a}`))) return path;
    for (const a of applicable(cur)) {
      if (blocked.has(`${key(cur)}|${a}`)) continue;
      const nxt = ACTIONS[a].next(cur);
      if (!seen.has(key(nxt))) { seen.add(key(nxt)); queue.push([nxt, [...path, a]]); }
    }
  }
  return null;
}

// ---- page-side helpers (serialised; no closures) -----------------------------

function probeState() {
  const act = (sel) => document.querySelector(`${sel} .seg-btn.active`);
  return {
    tab: document.querySelector('.tab.active').dataset.tab,
    ballot: Number(act('#ballot-mode').dataset.ballot),
    unit: act('#unit-mode').dataset.unit,
    mode: act('#map-mode').dataset.mode,
    expanded: !document.querySelector('#map-detail').classList.contains('collapsed'),
    content: document.querySelector('#detail-back').classList.contains('hidden') ? 'overview' : 'record',
  };
}

/** Table scroll + highlighted (selected) rows. */
function probeTable() {
  const wrap = document.querySelector('.table-wrap');
  const sel = [...document.querySelectorAll('#tbody tr.selected')];
  const out = { scrollTop: Math.round(wrap.scrollTop), selected: sel.length, selVisible: null, centreOff: null, clamped: null };
  if (sel.length && wrap.offsetParent !== null) {
    const head = document.querySelector('#thead').getBoundingClientRect().height;
    const w = wrap.getBoundingClientRect();
    const r = sel[0].getBoundingClientRect();
    const top = w.top + head, bottom = w.top + wrap.clientHeight;
    out.selVisible = r.top >= top - 1 && r.bottom <= bottom + 1;
    out.centreOff = Math.round(r.top + r.height / 2 - (top + (wrap.clientHeight - head) / 2));
    out.clamped = wrap.scrollTop <= 0 || wrap.scrollTop >= wrap.scrollHeight - wrap.clientHeight - 1;
  }
  return out;
}

/**
 * Perform one action in the page: find its screen point, then dispatch the
 * pointer/mouse/click sequence on the element really under that point.
 * Returns { error } when there is no target, { covered } when a control's
 * centre is covered by another element (the click then lands there, as a
 * user's would).
 */
function act({ kind, sel, mapKind }) {
  let x, y, el = null;
  if (kind === 'rowButton') {
    // the first row map button actually visible in the table's scroll area
    // (below the sticky header) — the table may be scrolled to a record's row
    const wrap = document.querySelector('.table-wrap').getBoundingClientRect();
    const top = wrap.top + document.querySelector('#thead').getBoundingClientRect().height;
    el = [...document.querySelectorAll('#tbody .row-map-btn')].find((b) => {
      const r = b.getBoundingClientRect();
      return r.top >= top && r.bottom <= wrap.bottom && r.left >= wrap.left && r.right <= wrap.right;
    });
    if (!el) return { error: 'no row map button visible in the table' };
    const r = el.getBoundingClientRect();
    x = r.left + r.width / 2; y = r.top + r.height / 2;
  } else if (kind === 'control') {
    el = document.querySelector(sel);
    if (!el || el.offsetParent === null) return { error: `${sel} is not visible` };
    const r = el.getBoundingClientRect();
    x = r.left + r.width / 2; y = r.top + r.height / 2;
  } else {
    // a point on the map: `feature` = inside a drawn region/marker, `empty` =
    // bare base map (fills are drawn at 0.75–0.8 opacity, alpha ≈ 191–204, so
    // > 150 means inside). Reads the vector canvas pixels; the element at the point
    // must be the canvas itself (not a cluster icon, a control, or the popup).
    // all vector canvases: polygons, and the dots' own renderer once used
    const canvases = [...document.querySelectorAll('.leaflet-overlay-pane canvas')].map((canvas) => ({
      canvas,
      r: canvas.getBoundingClientRect(),
      data: canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data,
    }));
    if (!canvases.length) return { error: 'no vector canvas' };
    const mr = document.querySelector('#map').getBoundingClientRect();
    const px4 = ({ canvas, r, data }, px, py) => {
      const ix = Math.floor(((px - r.left) * canvas.width) / r.width);
      const iy = Math.floor(((py - r.top) * canvas.height) / r.height);
      if (ix < 0 || iy < 0 || ix >= canvas.width || iy >= canvas.height) return [0, 0, 0, 0];
      const i = (iy * canvas.width + ix) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    };
    const alpha = (c, px, py) => px4(c, px, py)[3];
    // a clickable record is filled with its winner's (saturated) party colour;
    // the grey hatched «no polling section» areas are drawn too but only carry
    // a tooltip, so clicking them counts as an empty-map click — avoid them
    const coloured = (c, px, py) => {
      const [r, g, b, a] = px4(c, px, py);
      return a > 150 && Math.max(r, g, b) - Math.min(r, g, b) > 30;
    };
    const d = mapKind === 'feature' ? 3 : 6;
    const ok = (px, py) => [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d]].every(([dx, dy]) => {
      const hit = canvases.find((c) => c.canvas === document.elementFromPoint(px + dx, py + dy));
      if (!hit) return false; // a cluster icon, a control, the popup …
      // feature: drawn on the topmost canvas; empty: nothing drawn on any
      return mapKind === 'feature' ? coloured(hit, px + dx, py + dy) : canvases.every((c) => alpha(c, px + dx, py + dy) === 0);
    });
    const cx = mr.left + mr.width / 2, cy = mr.top + mr.height / 2;
    let best = null;
    for (let py = mr.top + 12; py < mr.bottom - 12; py += 9) {
      for (let px = mr.left + 12; px < mr.right - 12; px += 9) {
        const dist = (px - cx) ** 2 + (py - cy) ** 2;
        if (best && dist >= best.dist) continue;
        if (ok(px, py)) best = { px, py, dist };
      }
    }
    if (!best) return { error: `no ${mapKind} point on screen` };
    x = best.px; y = best.py;
  }
  const hit = document.elementFromPoint(x, y);
  if (!hit) return { error: `nothing at ${Math.round(x)},${Math.round(y)}` };
  const covered = el && !(hit === el || el.contains(hit)) ? (hit.id || String(hit.className) || hit.tagName) : null;
  const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse' };
  hit.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 }));
  hit.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
  hit.dispatchEvent(new PointerEvent('pointerup', o));
  hit.dispatchEvent(new MouseEvent('mouseup', o));
  hit.dispatchEvent(new MouseEvent('click', o));
  return { covered, x: Math.round(x), y: Math.round(y) };
}

// ---- runner ------------------------------------------------------------------

// One page round-trip returns everything the checks need.
const SNAPSHOT = `(() => {
  const probeState = ${probeState}; const probeBars = ${probeBars};
  const probeMap = ${probeMap}; const probePopup = ${probePopup}; const probeTable = ${probeTable};
  return { s: probeState(), b: probeBars(), m: probeMap(), p: probePopup(), t: probeTable(), url: location.search };
})()`;

const ACTION_ARGS = {
  tab: (s) => ({ kind: 'control', sel: `[data-tab="${flip(s.tab, 'map', 'table')}"]` }),
  ballot: (s) => ({ kind: 'control', sel: `#ballot-mode [data-ballot="${3 - s.ballot}"]` }),
  unit: (s) => ({ kind: 'control', sel: `#unit-mode [data-unit="${flip(s.unit, 'districts', 'settlements')}"]` }),
  mode: (s) => ({ kind: 'control', sel: `#map-mode [data-mode="${flip(s.mode, 'choropleth', 'dots')}"]` }),
  toggle: () => ({ kind: 'control', sel: '#detail-toggle' }),
  back: () => ({ kind: 'control', sel: '#detail-back' }),
  region: () => ({ kind: 'map', mapKind: 'feature' }),
  empty: () => ({ kind: 'map', mapKind: 'empty' }),
  showOnMap: () => ({ kind: 'rowButton' }),
};

function errorCount(page) {
  const r = orca('console', '--page', page, '--limit', '500');
  return (r.entries ?? []).filter((e) => e.level === 'error').length;
}

async function runWidth(page, w, bootOnTable) {
  const mobile = w <= MOBILE_MAX;
  const failures = [];
  const skipped = [];
  const fail = (step, msg) => failures.push(`${w}px step ${step}: ${msg}`);

  await loadAt(page, `${BASE}/?ballot=1${bootOnTable ? '&view=table' : ''}`, w, HEIGHT);
  const snapshot = () => evalJson(page, SNAPSHOT);
  // after the viewport change: real frames, so Leaflet applies the resize
  let snap = await settle(page, snapshot);
  // within the walk nothing should resize, and #map's box is measured
  // directly — poll on a short timer (frames are ≈1 fps in a background tab)
  const settleStep = () => settle(page, snapshot, { withFrames: false, interval: 120 });
  let state = snap.s;
  // the map's resting geometry, taken the first time the map is shown
  let baseline = snap.s.tab === 'map' ? snap.m : null;
  let recordUnit = null;     // unit of the record in the popup (its rows exist only in that table)
  let pendingCentre = false; // a record opened since the table was last shown
  const errors0 = errorCount(page);
  const done = new Set();
  const blocked = new Set(); // edges whose target was not on screen (never routed through)
  const visited = new Set([key(state)]);
  let steps = 0;

  const check = (step, s, { b: bars, m, p, t, url }, { action = null, allowPan = false } = {}) => {
    // the walk never edits the candidate columns, so the URL must not carry
    // any (a ballot switch used to leak the other ballot's columns into it)
    if (/[?&]candidates=/.test(url)) fail(step, `URL gained a candidate filter: ${url}`);
    if (bars.pageOverflow > 0) fail(step, `page overflows horizontally by ${bars.pageOverflow}px`);
    for (const [sel, b] of Object.entries(bars.bars)) {
      if (b.rows !== 1) fail(step, `${sel} first row wraps onto ${b.rows} rows`);
      if (b.overflow > 1) fail(step, `${sel} content overflows by ${b.overflow}px`);
      for (const c of b.cut) fail(step, `${sel} cut off: ${c}`);
    }
    if (s.tab === 'table') {
      if (bars.bars['.filters'].secondRowBelow !== true) fail(step, 'table: search/candidates not on their own row');
      if (s.content === 'overview') {
        if (t.scrollTop !== 0) fail(step, `totals shown but the table is scrolled to ${t.scrollTop}px (want top)`);
        if (t.selected) fail(step, `totals shown but ${t.selected} table row(s) highlighted`);
      } else if (recordUnit === s.unit) {
        if (!t.selected) fail(step, 'record shown but its table row is not highlighted');
        else if (!t.selVisible) fail(step, 'the record\'s table row is not scrolled into view');
        else if (action === 'tab' && pendingCentre && !t.clamped && Math.abs(t.centreOff) > 2) {
          fail(step, `the record's row is ${t.centreOff}px off the table's centre`);
        }
      }
      if (action === 'tab') pendingCentre = false;
      return;
    }
    if (bars.bars['.filters'].secondRowBelow !== null) fail(step, 'map tab shows the table controls');
    if (!baseline) baseline = m;
    if (s.mode === 'choropleth' && m.painted === 0) fail(step, 'map regions are not drawn (empty vector canvas)');
    if (m.drawOffsetError && (Math.abs(m.drawOffsetError[0]) > 1 || Math.abs(m.drawOffsetError[1]) > 1)) {
      fail(step, `regions drawn shifted by ${m.drawOffsetError} px against the base map`);
    }
    if (m.box !== baseline.box || (!allowPan && m.pane !== baseline.pane) || m.zoom !== baseline.zoom) {
      fail(step, `map moved: ${JSON.stringify({ box: baseline.box, pane: baseline.pane, zoom: baseline.zoom })} → ${JSON.stringify({ box: m.box, pane: m.pane, zoom: m.zoom })}`);
    }
    if (m.canvasOff && (Math.abs(m.canvasOff[0] - m.canvasWant[0]) > 1 || Math.abs(m.canvasOff[1] - m.canvasWant[1]) > 1)) {
      fail(step, `regions misaligned: canvas at ${m.canvasOff}, expected ${m.canvasWant}`);
    }
    if (p.record !== (s.content === 'record')) fail(step, `back arrow ${p.record ? 'shown' : 'hidden'} with content=${s.content}`);
    if (s.content === 'overview') {
      if (!p.title.startsWith('Общо')) fail(step, `overview title is «${p.title}»`);
      if (p.total !== CANDIDATES[s.ballot]) fail(step, `overview lists ${p.total} candidates, ballot ${s.ballot} has ${CANDIDATES[s.ballot]}`);
    }
    if (p.expanded) {
      if (p.anchoredGap !== 0) fail(step, `popup body not anchored to its title bar (gap ${p.anchoredGap}px)`);
      if (p.coversFilters || !p.insideMap) fail(step, 'expanded popup extends above the map');
      if (mobile) {
        const want = Math.min(4, p.total);
        if (p.full !== want || p.partial > 0) fail(step, `popup shows ${p.full} full + ${p.partial} partial rows (want ${want})`);
      } else if (p.heightPct > 31) {
        fail(step, `popup takes ${p.heightPct}% of the viewport (max 30%)`);
      }
    }
  };

  check(0, state, snap);
  let complete = false;
  const tour = SMOKE ? [...(state.tab === 'table' ? ['tab'] : []), ...SMOKE_TOUR] : null;
  while (steps < MAX_STEPS) {
    let action;
    if (tour) {
      action = tour.shift();
      if (!action) { complete = true; break; }
      if (!applicable(state).includes(action)) { fail(steps + 1, `smoke tour: «${action}» not available in ${key(state)}`); break; }
    } else {
      const untested = applicable(state).filter((a) => !done.has(`${key(state)}|${a}`));
      action = untested[0];
      if (!action) {
        const path = planTo(state, done, blocked);
        if (!path) { complete = true; break; }
        action = path[0];
      }
    }
    const edge = `${key(state)}|${action}`;
    const t0 = Date.now();
    const res = evalJson(page, `(${act})(${JSON.stringify(ACTION_ARGS[action](state))})`);
    if (res.error) {
      done.add(edge);
      if ((action === 'region' || action === 'empty') && !blocked.has(edge)) {
        blocked.add(edge);
        skipped.push(`${edge}: ${res.error}`);
        continue;
      }
      fail(steps + 1, `${edge}: ${res.error}`);
      break;
    }
    steps++;
    if (res.covered) fail(steps, `${edge}: control is covered by ${res.covered}`);
    const t1 = Date.now();
    snap = await settleStep();
    if (VERBOSE) console.log(`  ${w}px #${steps} ${edge}  act ${t1 - t0}ms  settle ${Date.now() - t1}ms`);
    const want = ACTIONS[action].next(state);
    done.add(edge);
    const fellBack = action === 'ballot' && want.content === 'record' && snap.s.content === 'overview' &&
      key({ ...snap.s, content: 'record' }) === key(want);
    if (fellBack) skipped.push(`${edge}: place not in the other ballot → totals`);
    else if (key(snap.s) !== key(want)) fail(steps, `${edge} → got ${key(snap.s)}, model says ${key(want)}`);
    if (action === 'region' || action === 'showOnMap') { recordUnit = state.unit; pendingCentre = true; }
    if (snap.s.content === 'overview') { recordUnit = null; pendingCentre = false; }
    state = snap.s;
    visited.add(key(state));
    check(steps, state, snap, { action, allowPan: action === 'showOnMap' });
    if (action === 'showOnMap') baseline = snap.m; // its pan (if any) is the new resting view
    if (failures.length > 40) { fail(steps, 'too many failures — stopping this width'); break; }
  }

  const newErrors = errorCount(page) - errors0;
  if (newErrors > 0) failures.push(`${w}px: ${newErrors} new console error(s)`);
  return { w, steps, edges: done.size, states: visited.size, skipped, failures, complete };
}

async function main() {
  if (!orcaAvailable()) {
    console.log(`SKIP ui-states: Orca CLI not available (${ORCA}).`);
    return 0;
  }
  await assertServed(BASE);
  const page = orca('tab', 'create', '--url', `${BASE}/?ballot=1`).browserPageId;
  const results = [];
  try {
    for (const w of WIDTHS) {
      const t0 = Date.now();
      const r = await runWidth(page, w, WIDTHS.indexOf(w) % 2 === 0);
      r.secs = Math.round((Date.now() - t0) / 1000);
      results.push(r);
      console.log(`${String(w).padStart(5)}px (boot on ${WIDTHS.indexOf(w) % 2 === 0 ? 'table' : 'map'})  ${r.states} states, ${r.edges} edges, ${r.steps} steps, ` +
        `${r.skipped.length} skipped, ${r.failures.length} failures  (${r.secs}s)${r.complete ? '' : '  INCOMPLETE (--max-steps)'}`);
    }
  } finally {
    if (!KEEP) {
      try { orca('tab', 'close', '--page', page); } catch { /* already closed */ }
    }
  }
  const skipped = results.flatMap((r) => r.skipped.map((s) => `${r.w}px ${s}`));
  if (skipped.length) console.log(`\nskipped (no clickable target on screen):\n  ${skipped.join('\n  ')}`);
  const failures = results.flatMap((r) => r.failures);
  if (failures.length) {
    console.error(`\nui-states FAILED (${failures.length}):\n  ${failures.join('\n  ')}`);
    return 1;
  }
  if (results.some((r) => !r.complete)) {
    console.log(`\nui-states INCOMPLETE: stopped at --max-steps=${MAX_STEPS} before covering every edge (no failures so far)`);
    return 1;
  }
  console.log(`\nui-states OK: ${WIDTHS.join(', ')}px — ${SMOKE ? 'smoke tour' : 'every action from every reachable state'}`);
  return 0;
}

process.exitCode = await main().catch((e) => {
  console.error(`ui-states error: ${e.message}`);
  return 1;
});
