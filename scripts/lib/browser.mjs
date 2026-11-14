/**
 * Shared helpers for the browser checks (ui-check.mjs, ui-states.mjs): drive
 * Orca's built-in browser through the `orca` CLI and probe the page.
 * Zero dependencies. The CLI is $ORCA_CLI_COMMAND, else `orca`.
 */
import { execFileSync } from 'node:child_process';

export const ORCA = process.env.ORCA_CLI_COMMAND || 'orca';
export const MOBILE_MAX = 700;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run an orca command with --json; returns `result`, throws on failure. */
export function orca(...cmd) {
  let out;
  try {
    out = execFileSync(ORCA, [...cmd, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const msg = (e.stdout || '') + (e.stderr || '') || e.message;
    throw new Error(`orca ${cmd[0]} failed: ${msg.trim().slice(0, 300)}`);
  }
  if (!out.trim()) throw new Error(`orca ${cmd.join(' ').slice(0, 80)}: empty output`);
  const res = JSON.parse(out);
  if (!res.ok) throw new Error(`orca ${cmd[0]}: ${JSON.stringify(res.error ?? res).slice(0, 300)}`);
  return res.result;
}

/** True when the Orca CLI can be run at all. */
export function orcaAvailable() {
  try {
    execFileSync(ORCA, ['--help'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Fail fast with a hint when the site is not being served. */
export async function assertServed(base) {
  try {
    const r = await fetch(base + '/');
    if (!r.ok) throw new Error(String(r.status));
  } catch (e) {
    throw new Error(`${base} is not reachable (${e.message}). Start it with: node scripts/serve.mjs`);
  }
}

/** Run a page-side function with a JSON arg; returns its JSON-able result. */
export function inPage(page, fn, arg = null) {
  const expr = `JSON.stringify((${fn.toString()})(${JSON.stringify(arg)}))`;
  const r = orca('eval', '--page', page, '--expression', expr);
  const v = r && typeof r === 'object' && 'result' in r ? r.result : r;
  // an action returning undefined comes back empty
  return typeof v === 'string' && v !== '' ? JSON.parse(v) : (v ?? null);
}

/**
 * Step through a few real rendering frames. Frames deliver ResizeObserver
 * callbacks and Leaflet's resize handling; a background tab may not produce
 * them on its own.
 */
export function frames(page, n = 4) {
  orca('eval', '--page', page, '--expression',
    `new Promise((r) => { let n = ${n}; const f = () => (--n ? requestAnimationFrame(f) : r(1)); requestAnimationFrame(f); })`);
}

/** Evaluate an expression in the page and parse its JSON-stringified value. */
export function evalJson(page, expr) {
  const r = orca('eval', '--page', page, '--expression', `JSON.stringify(${expr})`);
  const v = r && typeof r === 'object' && 'result' in r ? r.result : r;
  return typeof v === 'string' && v !== '' ? JSON.parse(v) : (v ?? null);
}

/**
 * Wait until `probe()` returns the same JSON twice in a row. With
 * `withFrames` (after a viewport change) it also steps real frames each time —
 * slow in a background tab (≈1 fps), so state walks poll on a timer instead.
 */
export async function settle(page, probe, { withFrames = true, interval = 250, tries = 20 } = {}) {
  let prev = null;
  for (let i = 0; i < tries; i++) {
    if (withFrames) frames(page);
    await sleep(interval);
    const cur = JSON.stringify(probe());
    if (cur === prev) return JSON.parse(cur);
    prev = cur;
  }
  return JSON.parse(prev);
}

/**
 * Load `url` at a given viewport (mobile emulation ≤ MOBILE_MAX) and wait
 * until the app has booted (the map's vector canvas exists). Polls for
 * presence: `orca wait --selector` waits for visibility, and on a table-tab
 * boot the map is laid out but deliberately invisible.
 */
export async function loadAt(page, url, width, height) {
  orca('goto', '--page', page, '--url', url);
  const vp = ['viewport', '--page', page, '--width', String(width), '--height', String(height), '--scale', '1'];
  orca(...vp, ...(width <= MOBILE_MAX ? ['--mobile'] : []));
  for (let i = 0; i < 100; i++) {
    if (evalJson(page, "!!document.querySelector('.leaflet-overlay-pane canvas')")) return;
    await sleep(250);
  }
  throw new Error(`${url}: the app did not boot within 25s (no map canvas)`);
}

/** A real pointer click at viewport CSS coordinates (current tab). */
export function realClick(x, y) {
  orca('mouse', 'move', '--x', String(Math.round(x)), '--y', String(Math.round(y)));
  orca('mouse', 'down');
  orca('mouse', 'up');
}

// ---- page-side probes (serialised into the page; no closures) -------------

/** Top bar + filter bar layout: rows, overflow, cut-off controls. */
export function probeBars() {
  const vw = window.innerWidth;
  const visible = (e) => e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden';
  const out = { pageOverflow: document.documentElement.scrollWidth - vw, bars: {} };
  for (const sel of ['.topbar', '.filters']) {
    const bar = document.querySelector(sel);
    const br = bar.getBoundingClientRect();
    const all = [...bar.children].filter(visible);
    const second = all.find((k) => k.id === 'table-controls') || null;
    const kids = all.filter((k) => k !== second);
    // rows = groups of children whose vertical extents overlap (centred items
    // of different heights have different tops but still share a row)
    const spans = kids.map((k) => k.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    let rows = 0, rowBottom = -Infinity;
    for (const r of spans) {
      if (r.top >= rowBottom - 1) { rows++; rowBottom = r.bottom; } else rowBottom = Math.max(rowBottom, r.bottom);
    }
    const cut = [];
    for (const el of bar.querySelectorAll('button, input, select, h1, .chip')) {
      if (!visible(el)) continue;
      // chips live in a scroller: they may be scrolled out, not cut
      if (el.classList.contains('chip')) continue;
      const r = el.getBoundingClientRect();
      const name = el.id || el.getAttribute('aria-label') || el.dataset.tab || el.textContent.trim().slice(0, 20);
      if (r.left < br.left - 0.5 || r.right > br.right + 0.5 || r.right > vw + 0.5 || r.left < -0.5) {
        cut.push(`${name} [${Math.round(r.left)}..${Math.round(r.right)}] outside bar [${Math.round(br.left)}..${Math.round(br.right)}]`);
      }
      const label = el.querySelector('.seg-label');
      if (label && visible(label) && label.scrollWidth > label.clientWidth + 1) cut.push(`${name}: label truncated`);
    }
    out.bars[sel] = {
      rows,
      // table tab: the search/chips group must start below the first row
      secondRowBelow: second ? second.getBoundingClientRect().top >= Math.max(...kids.map((k) => k.getBoundingClientRect().bottom)) - 0.5 : null,
      height: Math.round(br.height),
      overflow: bar.scrollWidth - bar.clientWidth,
      cut,
    };
  }
  return out;
}

/**
 * Map geometry: container box, pane offset, tile zoom, and the vector canvas
 * offset relative to the container (Leaflet's canvas renderer sits at
 * −padding × size, padding 0.1, whenever the map is at rest — a different
 * offset means the regions are drawn out of line with the tiles).
 */
export function probeMap() {
  const el = document.querySelector('#map');
  const m = el.getBoundingClientRect();
  const pane = document.querySelector('.leaflet-map-pane');
  let zoom = null, best = -Infinity;
  for (const lvl of document.querySelectorAll('.leaflet-tile-container')) {
    const z = Number(lvl.style.zIndex || 0);
    const img = lvl.querySelector('img.leaflet-tile');
    const mm = img && /\/(\d+)\/\d+\/\d+\.png/.exec(img.src);
    if (mm && z > best) { best = z; zoom = Number(mm[1]); }
  }
  // Every vector canvas (polygons, and the dots' own renderer once used).
  // Leaflet's canvas renderer sits at −padding × size (padding 0.1) when the
  // map is at rest; its drawing offset must undo the canvas element's own
  // translation (it draws in layer coordinates) — a mismatch means the shapes
  // are painted shifted against the base map even though the canvas sits right.
  const want = [-Math.round(m.width * 0.1), -Math.round(m.height * 0.1)];
  let canvasOff = null, painted = null, drawOffsetError = null;
  for (const canvas of document.querySelectorAll('.leaflet-overlay-pane canvas')) {
    if (m.width <= 0) break;
    const c = canvas.getBoundingClientRect();
    const off = [Math.round(c.left - m.left), Math.round(c.top - m.top)];
    // report the canvas furthest from where it should be
    if (!canvasOff || Math.abs(off[0] - want[0]) + Math.abs(off[1] - want[1]) >
        Math.abs(canvasOff[0] - want[0]) + Math.abs(canvasOff[1] - want[1])) canvasOff = off;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const t = ctx.getTransform();
    const mt = /translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/.exec(canvas.style.transform);
    if (mt) {
      const sc = canvas.width / c.width; // devicePixelRatio as Leaflet applied it
      const err = [Math.round(t.e + Number(mt[1]) * sc), Math.round(t.f + Number(mt[2]) * sc)];
      if (!drawOffsetError || Math.abs(err[0]) + Math.abs(err[1]) > Math.abs(drawOffsetError[0]) + Math.abs(drawOffsetError[1])) drawOffsetError = err;
    }
    // sampled count of drawn (non-transparent) pixels: 0 = nothing drawn
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    painted = painted || 0;
    for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) painted++;
  }
  return {
    box: [m.left, m.top, m.width, m.height].map(Math.round).join(','),
    pane: pane ? pane.style.transform : null,
    zoom,
    canvasOff,
    painted,
    drawOffsetError, // [0,0] = paths drawn where the canvas is
    canvasWant: want,
  };
}

/** The detail popup: state, rows (fully / partly visible), anchoring, size. */
export function probePopup() {
  const detail = document.querySelector('#map-detail');
  const body = document.querySelector('#map-detail-body');
  const bar = document.querySelector('.detail-titlebar').getBoundingClientRect();
  const b = body.getBoundingClientRect();
  const map = document.querySelector('#map').getBoundingClientRect();
  const filters = document.querySelector('.filters').getBoundingClientRect();
  const rows = [...body.querySelectorAll('.row')];
  let full = 0, partial = 0;
  const top = b.top + body.clientTop, bottom = top + body.clientHeight;
  for (const r of rows) {
    const rr = r.getBoundingClientRect();
    const barEl = r.nextElementSibling; // the 4px share bar under each row
    const rb = barEl ? barEl.getBoundingClientRect().bottom : rr.bottom;
    if (rr.top >= top - 0.5 && rb <= bottom + 0.5) full++;
    else if (rb > top && rr.top < bottom) partial++;
  }
  return {
    expanded: !detail.classList.contains('collapsed'),
    record: !document.querySelector('#detail-back').classList.contains('hidden'),
    title: document.querySelector('#detail-title').textContent,
    total: rows.length,
    full, partial,
    anchoredGap: Math.round(bar.top - b.bottom), // 0 = body sits right on the title bar
    coversFilters: b.top < filters.bottom - 0.5,
    insideMap: b.top >= map.top - 0.5,
    heightPct: Math.round((100 * b.height) / window.innerHeight),
  };
}
