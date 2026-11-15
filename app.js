/* app.js — vanilla-JS election results app (map + filterable table).
 * Loads the precomputed JSON from data/ and renders with Leaflet 2.0 + DOM.
 * No framework, no bundler. ESM module (Leaflet 2.0 importmap in index.html).
 */
import { LeafletMap, TileLayer, LayerGroup, CircleMarker, GeoJSON, Canvas, DomEvent } from 'leaflet';
import { MarkerClusterGroup } from './vendor/leaflet.markercluster/src/index.js';
import {
  esc,
  fmt,
  normEkatte,
  regionLabel,
  sumVotes,
  countOverallOf,
  candidateDisplayName,
  partyColorOf,
  defaultCandidates,
  orderedCandidates,
  filterRows,
  columnValue,
  sortRows,
  pieSlicesOf,
} from './app-core.js';

const $ = (sel) => document.querySelector(sel);

const state = {
  meta: null,
  districts: [],
  settlements: [],
  sections: [],
  geo: { districts: null, settlements: null },
  settlementsByEkatte: null, // Map normEkatte -> settlement record
  ballot: 2,                // which ballot is shown: 1 (first round) | 2 (final, default)
  tab: 'map',               // 'map' | 'table'
  unit: 'districts',        // 'districts' | 'settlements'
  mapMode: 'choropleth',    // 'choropleth' | 'dots'
  query: '',
  selectedCandidates: null, // Set of candidate/party list numbers shown as table columns
  defaultCandidates: null,  // Set of default candidate numbers (top 6 by votes)
  tableRow: {},            // current row unit name for detail
  sort: { col: 'valid', dir: -1 },
  popupExpanded: true,       // popup detail sheet open/closed
  popupMode: 'overview',     // 'overview' (national) | 'record'
  popupUserSet: false,        // true once the user toggled the popup manually
  loadedBallot: null,        // ballot whose data is in state (lags `ballot` while switching)
  selectionByBallot: {},     // ballot → its selected candidate columns (kept across switches)
  selectedKeys: [],          // table row keys of the record shown in the popup (highlighted)
  tableScroll: 'top',        // pending table scroll: 'top' | a row key | null (applied when the table shows)
};

// ---- theme ----------------------------------------------------------------

const THEME_KEY = 'theme';

// Toggle the palette: light/dark, persisted, and mirrored onto the switch.
// index.html already resolved the initial theme before first paint (stored
// choice → OS preference → light); this keeps the UI in sync and handles
// later clicks / OS changes.
function applyTheme(theme, persist) {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('#theme-switch .seg-btn').forEach((b) => {
    const on = b.dataset.themeValue === theme;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (e) {
      // storage blocked (private mode / tracking prevention) — theme still applies
    }
  }
  // the uncounted-settlement hatch is baked per palette, so rebuild it
  stripePattern = null;
  if (map) {
    renderMapLayers();
  }
}

function initTheme() {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light', false);
  document.querySelectorAll('#theme-switch .seg-btn').forEach((b) =>
    b.addEventListener('click', () => applyTheme(b.dataset.themeValue, true))
  );
  // follow the OS while the user has made no explicit choice
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  if (mq) {
    const onChange = (e) => {
      let stored = null;
      try {
        stored = localStorage.getItem(THEME_KEY);
      } catch (err) {
        // ignore
      }
      if (!stored) applyTheme(e.matches ? 'dark' : 'light', false);
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
}

// ---- data loading ----------------------------------------------------------

// Shared choropleth geometry: fetched once, reused across ballot switches
// (boundaries and the polled-section set are the same in both ballots).
async function loadGeometry() {
  const [geoDistricts, geoSettlements] = await Promise.all([
    fetch('./data/districts.geojson').then((r) => r.json()).catch(() => null),
    fetch('./data/settlements.geojson').then((r) => r.json()).catch(() => null),
  ]);
  state.geo.districts = geoDistricts;
  state.geo.settlements = geoSettlements;
}

// Result data for one ballot: re-fetches, re-derives everything downstream of
// the data, and re-renders. Never re-fetches the shared geometry and never
// re-fits / moves the map (the geography is identical across ballots).
async function loadBallot(b) {
  const [meta, districts, settlements, sections] = await Promise.all([
    fetch(`./data/ballot${b}/meta.json`).then((r) => r.json()),
    fetch(`./data/ballot${b}/districts.json`).then((r) => r.json()),
    fetch(`./data/ballot${b}/settlements.json`).then((r) => r.json()),
    fetch(`./data/ballot${b}/sections.json`).then((r) => r.json()),
  ]);
  state.meta = meta;
  state.districts = districts;
  state.settlements = settlements;
  state.sections = sections;
  state.settlementsByEkatte = new Map(
    settlements.map((s) => [normEkatte(s.ekatte), s])
  );

  // default selected candidates = top N by overall valid votes (see app-core)
  state.defaultCandidates = new Set(defaultCandidates(meta, districts));
  // The table's candidate columns are remembered per ballot: park the
  // previous ballot's selection and restore this ballot's (its default the
  // first time). A `candidates` URL param, applied next, still wins.
  const prev = state.loadedBallot;
  if (prev !== b) {
    if (prev != null && state.selectedCandidates) state.selectionByBallot[prev] = state.selectedCandidates;
    state.selectedCandidates = new Set(state.selectionByBallot[b] ?? state.defaultCandidates);
  }
  state.loadedBallot = b;

  // dynamic page title: the header reflects the shown ballot instead of the
  // former hardcoded «…тур 1» string
  const h1 = document.querySelector('.topbar h1');
  if (h1) h1.textContent = meta.election;

  loadStateFromUrl();
  // a sort by a candidate who does not stand in this ballot would silently
  // order by zeros — fall back to the default (valid votes, descending)
  const fixed = ['name', 'lead', 'sections', 'valid'];
  if (!fixed.includes(state.sort.col) && !meta.candidates.some((c) => c.partyId === state.sort.col)) {
    state.sort = { col: 'valid', dir: -1 };
  }
  syncControlsToState();
  renderChips();
  renderTable();
  if (map) renderMapLayers();
}

// Boot-time ballot resolution: URL param > stored choice > default (2, final).
// Later ballot changes always come from the switcher (or popstate via
// loadStateFromUrl), so storage is only consulted here.
function resolveInitialBallot() {
  state.ballot = 2;
  try {
    const stored = localStorage.getItem('ballot');
    if (stored === '1' || stored === '2') state.ballot = Number(stored);
  } catch (e) {
    // storage blocked — fall back to the default
  }
  const p = Number(new URLSearchParams(window.location.search).get('ballot'));
  if (p === 1 || p === 2) state.ballot = p; // URL wins
}

// Thin app-state wrappers around the pure helpers in app-core.js.
const countOverall = (partyId) => countOverallOf(state.districts, partyId);

// ---- url state sync --------------------------------------------------------

function loadStateFromUrl() {
  const params = new URLSearchParams(window.location.search);

  // Tab
  const view = params.get('view');
  if (view === 'map' || view === 'table') state.tab = view;

  // Ballot (numeric switch: 1 | 2; 2 = final = default, so absent means 2)
  const ballotParam = Number(params.get('ballot'));
  if (ballotParam === 1 || ballotParam === 2) state.ballot = ballotParam;

  // Unit
  const unit = params.get('unit');
  if (unit === 'districts' || unit === 'settlements') state.unit = unit;

  // Map Mode
  const mode = params.get('mode');
  if (mode === 'choropleth' || mode === 'dots') state.mapMode = mode;

  // Query search
  const q = params.get('q');
  if (q != null) state.query = q.trim();

  // Selected candidate columns
  const candidates = params.get('candidates') || params.get('parties');
  if (candidates != null) {
    const list = candidates.split(',').map((s) => s.trim()).filter((id) => state.meta.candidates.some((c) => c.partyId === id));
    // ids from another ballot won't survive the filter above — fall back to
    // this ballot's defaults instead of rendering with no columns at all
    state.selectedCandidates = new Set(list.length ? list : [...state.defaultCandidates]);
  } else if (!state.selectedCandidates) {
    state.selectedCandidates = new Set(state.defaultCandidates);
  }

  // Sort column & direction
  const sort = params.get('sort');
  if (sort) {
    const dir = params.get('dir') === 'asc' ? 1 : -1;
    state.sort = { col: sort, dir };
  }
}

function syncControlsToState() {
  // Sync tab active class + pressed state
  document.querySelectorAll('.tab').forEach((b) => {
    const on = b.dataset.tab === state.tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const isMap = state.tab === 'map';
  // The map view is never display:none — on the table tab it stays laid out
  // underneath (visibility: hidden, see style.css), so Leaflet never sees a
  // 0×0 container. The table tab's filter bar is taller (a second row for the
  // search box and candidate chips), which would shrink that hidden view; pin
  // its height while leaving the map tab so the map keeps its exact size and
  // pan/zoom across the switch.
  const mapView = $('#map-view');
  if (!isMap && mapView.classList.contains('active')) mapView.style.height = `${mapView.offsetHeight}px`;
  if (isMap) mapView.style.height = '';
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === state.tab + '-view'));
  $('.filters').classList.toggle('is-table', !isMap);
  $('#map-controls').classList.toggle('hidden', !isMap);
  $('#table-controls').classList.toggle('hidden', isMap);
  applyTableScroll(); // the table is laid out now (no-op on the map tab)
  // Back on the map: a no-op unless its size changed while the table was
  // showing (the page booted on the table, or the window was resized).
  // pan:false keeps the pixel position.
  if (isMap && map) {
    const before = map.getSize();
    map.invalidateSize({ pan: false });
    // Leaflet 2 (beta.1) quirk: a synchronous invalidateSize fires `moveend`
    // BEFORE `resize`, and the canvas renderer's resize handler resets the
    // canvas (clearing it and its drawing offset) after the moveend already
    // set that offset — later draws land shifted by the renderer padding + pane
    // offset. A second moveend lets the renderer re-apply its offset and
    // redraw every path. (Leaflet's own window-resize path debounces moveend,
    // so it is not affected.)
    if (!map.getSize().equals(before)) map.fire('moveend');
  }

  // Sync ballot switcher buttons
  document.querySelectorAll('#ballot-mode .seg-btn').forEach((b) => {
    const on = Number(b.dataset.ballot) === state.ballot;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });

  // Sync unit switch buttons
  document.querySelectorAll('#unit-mode .seg-btn').forEach((b) => {
    const on = b.dataset.unit === state.unit;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });

  // Sync map mode buttons
  document.querySelectorAll('#map-mode .seg-btn').forEach((b) => {
    const on = b.dataset.mode === state.mapMode;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });

  // Sync search input
  const searchInput = $('#search');
  if (searchInput) searchInput.value = state.query || '';
}

function updateUrl() {
  const params = new URLSearchParams();

  // Tab (default is map)
  if (state.tab !== 'map') params.set('view', state.tab);

  // Ballot (default is 2 = final; emit only the non-default one)
  if (state.ballot !== 2) params.set('ballot', String(state.ballot));

  // Unit (default is districts)
  if (state.unit !== 'districts') params.set('unit', state.unit);

  // Map mode (default is choropleth)
  if (state.mapMode !== 'choropleth') params.set('mode', state.mapMode);

  // Search query
  if (state.query) params.set('q', state.query);

  // Selected candidate columns (if different from default top 6). Skipped
  // while a ballot switch is loading: the selection still belongs to the
  // previous ballot and must not leak into the new one through the URL.
  if (state.selectedCandidates && state.loadedBallot === state.ballot) {
    const isDefault =
      state.defaultCandidates &&
      state.selectedCandidates.size === state.defaultCandidates.size &&
      [...state.selectedCandidates].every((id) => state.defaultCandidates.has(id));
    if (!isDefault) {
      params.set('candidates', getOrderedCandidates().join(','));
    }
  }

  // Sort column & direction (default is valid desc)
  if (state.sort.col !== 'valid' || state.sort.dir !== -1) {
    params.set('sort', state.sort.col);
    params.set('dir', state.sort.dir === 1 ? 'asc' : 'desc');
  }

  const qs = params.toString();
  const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, '', newUrl);
}

// ---- helpers ---------------------------------------------------------------

const candidateName = (id) => candidateDisplayName(state.meta, id);
const partyColor = (id) => partyColorOf(state.meta, id);
const getOrderedCandidates = () =>
  orderedCandidates(state.meta, state.districts, state.selectedCandidates || new Set());
const rows = () => (state.unit === 'districts' ? state.districts : state.settlements);
const rowName = (r) => r.name;
const rowKey = (r) => (state.unit === 'districts' ? `d:${r.name}` : `s:${r.ekatte}`);

// ---- tabs ------------------------------------------------------------------

document.querySelectorAll('.tab').forEach((btn) =>
  btn.addEventListener('click', () => showTab(btn.dataset.tab))
);
function showTab(name) {
  state.tab = name;
  updateUrl();
  syncControlsToState();
}

// ---- filters ---------------------------------------------------------------

document.querySelectorAll('#ballot-mode .seg-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const b = Number(btn.dataset.ballot);
    if (b === state.ballot || (b !== 1 && b !== 2)) return;
    state.ballot = b;
    try {
      localStorage.setItem('ballot', String(b));
    } catch (e) {
      // storage blocked — the choice still applies for this visit
    }
    updateUrl();
    syncControlsToState();
    const openKeys = state.popupMode === 'record' ? state.selectedKeys : null;
    await loadBallot(state.ballot);
    // the new ballot's candidate selection (and sort) are in place — write them to the URL
    updateUrl();
    // Keep the open place, now with this ballot's numbers (and its table row
    // highlighted); the popup stays open or closed as it was. A place that is
    // not in this ballot falls back to the national totals. The map never moves.
    const again = openKeys && recordForKeys(openKeys);
    if (again) openRecord(again, { expand: false });
    else openOverview();
  });
});

document.querySelectorAll('#unit-mode .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#unit-mode .seg-btn').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
    state.unit = btn.dataset.unit;
    state.sort = { col: 'valid', dir: -1 };
    updateUrl();
    renderTable();
    renderMapLayers(); // update map layers to the selected unit
    // A district / settlement record does not carry over to the other unit:
    // show the national totals (clears the table highlight, scrolls it to the
    // top); the popup stays open or closed and the map does not move.
    openOverview();
  });
});
$('#search').addEventListener('input', (e) => {
  state.query = e.target.value.trim();
  updateUrl();
  renderTable();
});

function renderChips() {
  const wrap = $('#party-chips');
  wrap.innerHTML = '';
  const ranked = [...state.meta.candidates]
    .map((cand) => [cand, countOverall(cand.partyId)])
    .filter(([, votes]) => votes > 0)
    .sort((a, b) => b[1] - a[1]);
  for (const [cand] of ranked) {
    const chip = document.createElement('button');
    chip.className = 'chip' + (state.selectedCandidates.has(cand.partyId) ? '' : ' off');
    chip.innerHTML = `<span class="dot" style="background:${partyColor(cand.partyId)}"></span>${candidateName(cand.partyId)}`;
    chip.addEventListener('click', () => {
      if (state.selectedCandidates.has(cand.partyId)) state.selectedCandidates.delete(cand.partyId);
      else state.selectedCandidates.add(cand.partyId);
      updateUrl();
      renderChips();
      renderTable();
    });
    wrap.appendChild(chip);
  }
}

// ---- table -----------------------------------------------------------------

function renderTable() {
  const visibleRows = sortRows(filterRows(rows(), state.query, state.meta), state.sort, state.meta);

  const candidateIds = getOrderedCandidates();
  const thead = $('#thead');
  const tbody = $('#tbody');

  const cols = [
    { key: 'name', label: state.unit === 'districts' ? 'Избирателен район' : 'Населено място', align: 'left', cls: 'col-name' },
    { key: 'lead', label: 'Победител', align: 'left', cls: 'col-lead' },
    { key: 'sections', label: 'Секции' },
    { key: 'valid', label: 'Действителни' },
    ...candidateIds.map((id) => ({ key: id, label: shortName(id), title: candidateName(id), p: true })),
  ];

  // cells of these columns are capped in CSS (.cell-text) so very long names
  // ("Обединено кралство …, Лондон") wrap instead of widening the table
  const cellClass = (col) => [col.align === 'left' ? 'col-align-left' : '', col.cls || ''].filter(Boolean).join(' ');

  thead.innerHTML = cols
    .map((col) => {
      const active = state.sort.col === col.key;
      const arrow = active ? (state.sort.dir < 0 ? ' ▾' : ' ▴') : '';
      const cls = cellClass(col);
      const alignClass = cls ? ` class="${cls}"` : '';
      const titleAttr = col.title ? ` title="${col.title.replace(/"/g, '&quot;')}"` : '';
      return `<th data-col="${col.key}"${alignClass}${titleAttr}>${col.label}${arrow}</th>`;
    })
    .join('');

  thead.querySelectorAll('th').forEach((th) =>
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (state.sort.col === col) state.sort.dir *= -1;
      else state.sort = { col, dir: -1 };
      updateUrl();
      renderTable();
    })
  );

  const getCellValue = (row, colKey) => columnValue(state.meta, row, colKey);

  tbody.innerHTML = visibleRows
    .map((row) => {
      const cells = cols.map((col) => {
        const cls = cellClass(col);
        const clsAttr = cls ? ` class="${cls}"` : '';
        // recolor the "Победител" cell with the winning party's color
        const leadStyle = col.key === 'lead' && row.lead ? ` style="color:${partyColor(row.lead.id)};font-weight:600"` : '';
        if (col.key === 'name') {
          // muted region in parentheses disambiguates same-named settlements
          const region = state.unit === 'settlements' ? regionLabel(row) : '';
          const regionSuffix = region ? ` <span class="row-region">(${esc(region)})</span>` : '';
          const full = esc(region ? `${row.name} (${region})` : row.name);
          const btn = `<button type="button" class="row-map-btn" data-key="${esc(rowKey(row))}" aria-label="Покажи на картата: ${full}" title="Покажи на картата">` +
            `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg></button>`;
          return `<td${clsAttr}><div class="name-cell">${btn}<span class="cell-text" title="${full}">${esc(row.name)}${regionSuffix}</span></div></td>`;
        }
        const cellValue = getCellValue(row, col.key);
        const text = typeof cellValue === 'number' ? fmt(cellValue) : cellValue;
        const body = col.cls ? `<span class="cell-text" title="${esc(cellValue)}">${text}</span>` : text;
        return `<td${clsAttr}${leadStyle}>${body}</td>`;
      });
      const sel = state.selectedKeys.includes(rowKey(row)) ? ' class="selected"' : '';
      return `<tr data-key="${esc(rowKey(row))}"${sel}>${cells.join('')}</tr>`;
    })
    .join('') || '<tr><td colspan="9" class="muted">Няма резултати.</td></tr>';

  // the map button before each name shows that row on the map
  tbody.querySelectorAll('.row-map-btn').forEach((btn) =>
    btn.addEventListener('click', () => showOnMap(btn.dataset.key))
  );
}

// The «София (град)» polygon covers districts 23–25: one popup record summed
// over them, remembering its table rows.
function mergeDistricts(recs) {
  const { votes, valid } = sumVotes(recs);
  return {
    name: 'София (град) — 23, 24, 25 ИР', votes, valid, sections: recs.reduce((n, r) => n + r.sections, 0),
    rowKeys: recs.map((r) => `d:${r.name}`),
  };
}

// The record for table row keys in the CURRENT ballot's data (null when the
// place is not in it): how a ballot switch re-finds the open place.
function recordForKeys(keys) {
  if (keys.length > 1) {
    const recs = keys.map((k) => state.districts.find((d) => `d:${d.name}` === k)).filter(Boolean);
    return recs.length === keys.length ? mergeDistricts(recs) : null;
  }
  const [k] = keys;
  if (k.startsWith('d:')) return state.districts.find((d) => `d:${d.name}` === k) || null;
  return state.settlements.find((x) => `s:${x.ekatte}` === k) || null;
}

// Table rows of a popup record: a district / settlement row, or the three
// Sofia districts behind the merged «София (град)» polygon.
function recordKeys(r) {
  if (r.rowKeys) return r.rowKeys;
  return [r.ekatte ? `s:${r.ekatte}` : `d:${r.name}`];
}

// Mark the selected record's rows without re-rendering the table.
function markSelectedRows() {
  $('#tbody').querySelectorAll('tr[data-key]').forEach((tr) =>
    tr.classList.toggle('selected', state.selectedKeys.includes(tr.dataset.key)));
}

// Apply the pending table scroll (only possible while the table is shown):
// 'top' → back to the first row; a row key → that row centred in the
// scrollable area below the sticky header. A key whose row is not in the
// current table (other unit, filtered out) leaves the scroll as it is.
function applyTableScroll() {
  if (state.tab !== 'table' || state.tableScroll == null) return;
  const wrap = $('.table-wrap');
  const target = state.tableScroll;
  state.tableScroll = null;
  if (target === 'top') {
    wrap.scrollTop = 0;
    return;
  }
  const tr = $('#tbody').querySelector(`tr[data-key="${CSS.escape(target)}"]`);
  if (!tr) return;
  const head = $('#thead').getBoundingClientRect().height;
  const w = wrap.getBoundingClientRect();
  const r = tr.getBoundingClientRect();
  const visibleCentre = w.top + head + (wrap.clientHeight - head) / 2;
  wrap.scrollTop += r.top + r.height / 2 - visibleCentre;
}

// «Show on map» from a table row: open its record in the popup and switch to
// the map. The map pans to the place only when it is off-screen (zoom kept) —
// the one deliberate map move, since the user asked to see that row.
function showOnMap(key) {
  const record = rows().find((x) => rowKey(x) === key);
  if (!record) return;
  openRecord(record);
  showTab('map');
  if (map && record.lat != null && record.lon != null && !map.getBounds().contains([record.lat, record.lon])) {
    map.panTo([record.lat, record.lon], { animate: false });
  }
}

function shortName(id) {
  const n = candidateName(id);
  return n.length > 24 ? n.slice(0, 22) + '…' : n;
}

// ---- status ----------------------------------------------------------------

// Show a transient status/error message only while it has content; hidden
// otherwise (replaces the old always-visible footer stats line).
function setStatus(msg) {
  const el = $('#status');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

// ---- map -------------------------------------------------------------------

let map = null;

// Dots get a generous click/tap target beyond their drawn radius, so small
// settlements are easy to hit (more on touch screens). Done per marker, not
// with the canvas renderer's `tolerance`: that would also widen polygon
// borders, letting a click near a border land on the neighbouring region; and
// a second canvas renderer for the dots would sit on top and swallow polygon
// clicks. Overrides Leaflet's hit-test hook `_clickTolerance` (Path); the
// pointer type is read per hit test, so hybrid touch/mouse devices get the
// right target as they switch.
const coarsePointer = window.matchMedia('(pointer: coarse)');
class Dot extends CircleMarker {
  _clickTolerance() {
    return super._clickTolerance() + (coarsePointer.matches ? 8 : 3);
  }
}

// A district marker drawn as a vote-composition pie instead of a solid
// winner-coloured dot. It inherits the marker's position, turnout-scaled
// radius, white ring, hover tooltip, circular hit-testing and click behaviour
// from Dot — only the canvas path is different, so nothing downstream (hit
// testing, `_pxBounds`, the tooltip binding, the click handler) changes.
//
// The class is the only place in the app that reaches into the Leaflet canvas
// renderer's internals (`_ctx`, `_drawing`, `_point`, `_pxRadius`). It is
// confined to `_updatePath` here, so a future Leaflet upgrade that renames those
// fields (the importmap pins 2.0.0-beta.1 today) would be a local change to
// this one class — the fallback being a divIcon/SVG pie, per the design.
class PieDot extends Dot {
  // `slices` is the ordered [{ id, votes, share }] list from pieSlicesOf; a
  // null `id` marks the aggregated «Други» (others) slice.
  constructor(latlng, slices, options) {
    super(latlng, options);
    this._slices = slices;
  }

  _updatePath() {
    // With no slices (no candidate won any vote) fall back to the inherited
    // solid-circle drawing, so a pie never appears as a blank hole.
    if (!this._slices || this._slices.length === 0) { super._updatePath(); return; }
    // Mirror the renderer's own guards: skip while it isn't drawing, or when the
    // marker lies outside the renderer's visible bounds (matches `_updateCircle`).
    const renderer = this._renderer;
    if (!renderer || !renderer._drawing || this._empty()) return;
    const ctx = renderer._ctx;
    const { x, y } = this._point;
    const r = Math.max(Math.round(this._pxRadius), 1);
    const colors = this._sliceColors();

    ctx.save();

    // Fill one wedge per slice, starting at 12 o'clock and sweeping
    // counter-clockwise, so the leading / largest slice sits on the left.
    // Shares sum to 1, so the wedges fill the whole circle with no gap.
    // Wedges are drawn as lineTo polygon approximations rather than ctx.arc:
    // some canvas implementations (e.g. Orca's embedded browser) mis-render
    // partial-arc fills and drop arc strokes entirely, while polylines render
    // identically everywhere. At these marker radii (≤ 28 px) a 6°-per-
    // segment approximation deviates < 0.15 px from a true arc — invisible.
    const SEG = Math.PI / 30; // ≈ 6° per segment
    ctx.globalAlpha = this.options.fillOpacity;
    let angle = -Math.PI / 2;
    for (let i = 0; i < this._slices.length; i++) {
      const end = angle - this._slices[i].share * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let a = angle; a > end; a -= SEG) {
        ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      ctx.lineTo(x + r * Math.cos(end), y + r * Math.sin(end));
      ctx.closePath();
      ctx.fillStyle = colors[i];
      ctx.fill();
      angle = end;
    }

    // Thin white separators along each slice boundary (the internal boundaries
    // plus the wrap-around), so adjacent similar colours — the palette gives
    // several minor candidates greys — stay readable, and seams between wedges
    // don't read as extra slices. Skipped for a single slice (a lone wedge
    // needs no internal line).
    if (this._slices.length > 1) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      let sep = -Math.PI / 2;
      for (const slice of this._slices) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + r * Math.cos(sep), y + r * Math.sin(sep));
        ctx.stroke();
        sep -= slice.share * Math.PI * 2;
      }
    }

    // The existing white ring around the marker (same colour/weight/opacity the
    // solid dot would have had), so the marker's outline is unchanged. Drawn as
    // a polygon for the same canvas-arc-compatibility reason as the wedges.
    if (this.options.weight !== 0) {
      ctx.globalAlpha = this.options.opacity;
      ctx.strokeStyle = this.options.color || '#ffffff';
      ctx.lineWidth = this.options.weight;
      ctx.beginPath();
      const RING_SEG = 48;
      for (let i = 0; i <= RING_SEG; i++) {
        const a = (i / RING_SEG) * Math.PI * 2;
        const px = x + r * Math.cos(a);
        const py = y + r * Math.sin(a);
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    ctx.restore();
  }

  // Candidate slices use the same per-candidate palette as the popup/table/
  // polygons (partyColorOf via the app.js wrapper); the «Други» slice (id null)
  // uses a theme-aware neutral grey outside the candidate palette, so it reads
  // as "everything else" rather than a party.
  _sliceColors() {
    return this._slices.map((s) => (s.id == null ? otherSliceColor() : partyColor(s.id)));
  }
}
let fillLayer = null;   // choropleth (GeoJSON polygons)
let markerLayer = null; // circle markers / clusters
let basemap = null;

function createBasemap() {
  basemap = new TileLayer(
    'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    {
      maxZoom: 18,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }
  ).addTo(map);
}

function initMap() {
  map = new LeafletMap('map', { renderer: new Canvas() });
  createBasemap();
  renderMapLayers();

  document.querySelectorAll('#map-mode .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#map-mode .seg-btn').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      state.mapMode = btn.dataset.mode;
      updateUrl();
      renderMapLayers();
    });
  });

  // Clicking empty map area returns to the national overview. Region,
  // settlement and marker clicks stop propagation, so they never reach here.
  map.on('click', () => { if (!mapClickSuppressed) openOverview(); });
}



// Choropleth: color polygons by the winner(s) of the joined rows.
function renderChoropleth(layer) {
  for (const f of state.geo.districts.features) {
    const recs = f.properties.districts
      .map((name) => state.districts.find((d) => d.name === name))
      .filter(Boolean);
    if (!recs.length) continue;
    const merged = recs.length === 1 ? recs[0] : mergeDistricts(recs);
    const leadId = Object.entries(merged.votes).sort((a, b) => b[1] - a[1])[0][0];
    new GeoJSON(f, {
      style: { color: '#ffffff', weight: 1, fillColor: partyColor(leadId), fillOpacity: 0.8 },
    })
      // «name — winner», like every other hover text (the merged Sofia polygon
      // names the winner over districts 23–25 together, as it is coloured)
      .bindTooltip(`${rowName(merged)} — ${candidateName(leadId)}`)
      .on('click', (e) => { openRecord(merged); DomEvent.stopPropagation(e); })
      .addTo(layer);
  }
}

// Reusable diagonal grey hatch pattern for cadastral territories with no polled
// section (preferCanvas lets us pass a CanvasPattern as the fill).
let stripePattern = null;
function getStripePattern() {
  if (stripePattern) return stripePattern;
  const dark = document.documentElement.dataset.theme === 'dark';
  const canvas = document.createElement('canvas');
  canvas.width = 12;
  canvas.height = 12;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = dark ? 'rgba(20,23,28,0.65)' : 'rgba(233,236,240,0.55)';
  ctx.fillRect(0, 0, 12, 12);
  ctx.strokeStyle = dark ? '#6b7686' : '#8d949c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, 12);
  ctx.lineTo(12, 0);
  ctx.stroke();
  stripePattern = ctx.createPattern(canvas, 'repeat');
  return stripePattern;
}

// Neutral colour for the district pie's «Други» (others) slice. It is read from
// the current theme at draw time (so a theme switch — which re-renders via
// applyTheme → renderMapLayers → renderDistrictPoints — picks up the right
// value), and sits clearly outside the candidate grey range (the candidate
// palette greys are hsl(0,0%,45–70%)) so it never collides with a party colour.
// A light grey in the light theme, a dark grey in the dark theme.
function otherSliceColor() {
  return document.documentElement.dataset.theme === 'dark' ? '#565b63' : '#dfe3e8';
}

function settlementChoropleth(layer) {
  for (const f of state.geo.settlements.features) {
    if (f.properties.uncounted) {
      new GeoJSON(f, {
        style: { color: '#b7bdc4', weight: 0.6, fillColor: getStripePattern(), fillOpacity: 0.85, stroke: false },
      })
        .bindTooltip('Землище без образувана секция')
        .addTo(layer);
      continue;
    }
    const record = state.settlementsByEkatte.get(normEkatte(f.properties.ekatte));
    if (!record || !record.lead || !record.valid) continue;
    new GeoJSON(f, {
      style: { color: '#ffffff', weight: 0.6, fillColor: partyColor(record.lead.id), fillOpacity: 0.75, stroke: false },
    })
      .bindTooltip(`${record.name} — ${candidateName(record.lead.id)}`)
      .on('click', (e) => { openRecord(record); DomEvent.stopPropagation(e); })
      .addTo(layer);
  }
}

function renderMapLayers() {
  if (fillLayer) map.removeLayer(fillLayer);
  if (markerLayer) map.removeLayer(markerLayer);
  fillLayer = new LayerGroup().addTo(map);
  markerLayer = new LayerGroup().addTo(map);

  if (state.unit === 'districts') {
    if (state.mapMode === 'choropleth') {
      if (state.geo.districts) renderChoropleth(fillLayer);
    } else {
      renderDistrictPoints(markerLayer);
    }
  } else {
    if (state.mapMode === 'choropleth') {
      if (state.geo.settlements) settlementChoropleth(fillLayer);
    } else {
      renderSettlementPoints(markerLayer);
    }
  }
}

function renderDistrictPoints(layer) {
  const maxValid = Math.max(...state.districts.map((d) => d.valid));
  for (const d of state.districts) {
    if (!d.lead) continue;
    const radius = 6 + 22 * Math.sqrt(d.valid / maxValid);
    // A district marker is a vote-composition pie of its top-three candidates
    // plus a neutral «Други» slice for the rest (ballot 2's two candidates
    // simply yield a two-slice split, no remainder). The turnout-scaled
    // radius, white ring, hover tooltip and click-to-open-record behaviour
    // are all inherited by PieDot from Dot and stay exactly as before.
    new PieDot([d.lat, d.lon], pieSlicesOf(d.votes), {
      radius,
      color: '#ffffff',
      weight: 1.5,
      fillColor: partyColor(d.lead.id),
      fillOpacity: 0.9,
    })
      .bindTooltip(`${d.name} — ${candidateName(d.lead.id)}`)
      .on('click', (e) => { openRecord(d); DomEvent.stopPropagation(e); })
      .addTo(layer);
  }
}

function renderSettlementPoints(layer) {
  const cluster = new MarkerClusterGroup({
    maxClusterRadius: 38,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    polygonOptions: { weight: 0.5, color: '#fff' },
  });
  const withVotes = state.settlements.filter((s) => s.lead && s.valid > 0);
  const maxValid = Math.max(...withVotes.map((s) => s.valid));
  for (const s of withVotes) {
    // ≥ 5px radius so even the smallest village is a visible, clickable dot
    const radius = 5 + 9 * Math.sqrt(s.valid / maxValid);
    new Dot([s.lat, s.lon], {
      radius,
      color: '#ffffff',
      weight: 0.9,
      fillColor: partyColor(s.lead.id),
      fillOpacity: 0.85,
    })
      .bindTooltip(`${s.name} — ${candidateName(s.lead.id)}`)
      .on('click', (e) => { openRecord(s); DomEvent.stopPropagation(e); })
      .addTo(cluster);
  }
  layer.addLayer(cluster);
}

// Suppress a map-background click that fires in the same event as a feature
// click, so a record is not immediately reset back to the overview.
let mapClickSuppressed = false;

// `expand: false` refreshes the record without opening or closing the popup
// (used when a ballot switch re-opens the same place with the new numbers).
function openRecord(r, { expand = true } = {}) {
  if (!r) return;
  state.popupMode = 'record';
  state.selectedKeys = recordKeys(r);
  state.tableScroll = state.selectedKeys[0];
  markSelectedRows();
  applyTableScroll();
  mapClickSuppressed = true;
  setTimeout(() => { mapClickSuppressed = false; }, 0);
  const reg = regionLabel(r);
  const regTxt = reg ? ` (${reg})` : '';
  $('#detail-title').textContent = `${r.name}${regTxt} · ${fmt(r.sections)} секции · ${fmt(r.valid)} действителни гласа`;
  $('#detail-back').classList.remove('hidden');
  const voteEntries = Object.entries(r.votes);
  const max = voteEntries.length ? Math.max(...voteEntries.map(([, v]) => v)) : 1;
  $('#map-detail-body').innerHTML = candidateRowsHtml(r.votes, max);
  if (expand) setPopupExpanded(true);
}

// Shared per-candidate row markup (swatch + ellipsised name + amount + bar),
// used by both the national overview and a single record. `maxvalue` scales
// the bars; `shareOf` (optional) appends the candidate's share of that total.
function candidateRowsHtml(votes, maxvalue, shareOf) {
  return Object.entries(votes)
    .sort((a, b) => b[1] - a[1])
    .map(([pid, v]) => {
      const share = shareOf ? ` · ${(100 * v / shareOf).toFixed(1)}%` : '';
      return `<div class="row"><span class="sw" style="background:${partyColor(pid)}"></span>` +
        `<span class="cname" title="${esc(candidateName(pid))}">${esc(candidateName(pid))}</span>` +
        `<span class="amt">${fmt(v)}${share}</span></div>` +
        `<div style="height:4px;background:var(--border)"><div style="height:4px;width:${(100 * v / maxvalue).toFixed(1)}%;background:${partyColor(pid)}"></div></div>`;
    })
    .join('');
}

// National overview: the legend itself, with each candidate's share of the
// whole country. Replaces the removed floating legend and footer stats.
function openOverview() {
  state.popupMode = 'overview';
  state.selectedKeys = [];
  state.tableScroll = 'top';
  markSelectedRows();
  applyTableScroll();
  const stats = state.meta.stats;
  $('#detail-title').textContent = `Общо · ${fmt(stats.countedSections)} секции · ${fmt(stats.totalValid)} действителни гласа`;
  $('#detail-back').classList.add('hidden');
  const votes = {};
  for (const c of state.meta.candidates) votes[c.partyId] = countOverall(c.partyId);
  const max = Math.max(...Object.values(votes), 1);
  $('#map-detail-body').innerHTML = candidateRowsHtml(votes, max, stats.totalValid);
}

// Flatten a GeoJSON geometry's [lng, lat] coordinates into `out`.
function collectCoords(geom, out) {
  if (!geom) return;
  if (Array.isArray(geom)) {
    if (geom.length >= 2 && typeof geom[0] === 'number') {
      out.push(geom);
    } else {
      for (const g of geom) collectCoords(g, out);
    }
  }
}

// Fit the map so the whole country is visible (padding for the open popup).
function fitMapToCountry() {
  if (!map) return;
  let coords = [];
  if (state.geo.districts && state.geo.districts.features) {
    for (const f of state.geo.districts.features) collectCoords(f.geometry, coords);
  }
  if (!coords.length) coords = state.districts.map((d) => [d.lon, d.lat]);
  if (!coords.length) return;
  const lats = coords.map((c) => c[1]);
  const lngs = coords.map((c) => c[0]);
  map.fitBounds(
    [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
    { padding: [12, 12], maxZoom: 8, animate: false }
  );
}

// Expand/collapse the popup. The detail body is an overlay drawn on top of
// the map (see style.css), so toggling it never resizes the map container and
// never moves or zooms the map — the user's pan/zoom is left untouched.
function setPopupExpanded(expanded) {
  state.popupExpanded = expanded;
  $('#map-detail').classList.toggle('collapsed', !expanded);
  const tg = $('#detail-toggle');
  tg.setAttribute('aria-expanded', String(expanded));
  tg.setAttribute('aria-label', expanded ? 'Скриване на разбивката' : 'Показване на разбивката');
}

// Title-bar controls: the title toggles the sheet; the back arrow returns to
// the national overview from a record.
$('#detail-toggle').addEventListener('click', () => {
  state.popupUserSet = true;
  setPopupExpanded(!state.popupExpanded);
});
$('#detail-back').addEventListener('click', () => openOverview());

// Back / forward navigation
window.addEventListener('popstate', async () => {
  if (!state.meta) return;
  const prevBallot = state.ballot;
  loadStateFromUrl();
  syncControlsToState();
  if (state.ballot !== prevBallot) {
    // the ballot changed via history navigation — load its data
    await loadBallot(state.ballot);
    openOverview();
    return;
  }
  renderChips();
  renderTable();
  if (map) renderMapLayers();
});

// ---- boot ------------------------------------------------------------------

(async () => {
  initTheme();
  setStatus('Зареждане на данни…');
  try {
    resolveInitialBallot();
    await loadGeometry();
    await loadBallot(state.ballot);
    setStatus('');
    initMap();
    // Per-breakpoint default: expanded on desktop, collapsed on mobile. The
    // collapsed bar still carries the national summary to invite a tap.
    const isMobile = window.matchMedia('(max-width: 700px)').matches;
    state.popupExpanded = !isMobile;
    openOverview();
    // Fit once on boot (the only automatic fit): setPopupExpanded never
    // touches the map, so without this the map would have no view at all.
    setPopupExpanded(!isMobile);
    fitMapToCountry();
  } catch (err) {
    setStatus('Грешка при зареждане на данните. Стартирай `node scripts/serve.mjs` и отвори през http://localhost:8000 (не през file://).');
    console.error(err);
  }
})();

// Re-apply the per-breakpoint default when crossing the mobile breakpoint,
// but only until the user has toggled the popup manually (per design).
const mobileMq = window.matchMedia('(max-width: 700px)');
const onBreakpoint = (e) => {
  if (state.popupUserSet || !state.meta) return;
  setPopupExpanded(!e.matches);
};
if (mobileMq.addEventListener) mobileMq.addEventListener('change', onBreakpoint);
else if (mobileMq.addListener) mobileMq.addListener(onBreakpoint);
