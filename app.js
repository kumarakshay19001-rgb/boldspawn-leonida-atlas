/* BOLDSPAWN Leonida Atlas — original BOLDSPAWN code.
   Data: Open GTA 6 Map (fbritoferreira), GTA VI Landmarks Data (gtadb.org), GTA6Help — all CC BY 4.0, merged and modified.
   See credits.html for full attribution and the list of changes. */
(() => {
  'use strict';
  const STORE = 'boldspawn-leonida-atlas-v2';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const MOBILE = () => window.matchMedia('(max-width: 820px)').matches;

  const STATUS = {
    community: { label: 'COMMUNITY-REPORTED', cls: 'community', note: 'Reported by the community. Not confirmed by Rockstar. Verify in game.' },
    press: { label: 'PRESS-REPORTED', cls: 'community', note: 'Reported by press coverage. Not confirmed by Rockstar.' },
    unverified: { label: 'UNVERIFIED', cls: 'warn', note: 'The source marks this as unconfirmed or unverified.' },
    'approx-screenshot': { label: 'APPROXIMATE POSITION', cls: 'warn', note: 'Position worked out from published guide map screenshots; accurate to about a city block.' },
    'approx-description': { label: 'APPROXIMATE POSITION', cls: 'warn', note: 'Position placed from a written description; approximate.' },
  };
  const SOURCE_CREDIT = [
    { name: 'Open GTA 6 Map', by: 'fbritoferreira', url: 'https://github.com/fbritoferreira/gta6', ref: (it) => `https://gta6.fbritoferreira.com/?id=${encodeURIComponent(it.id)}` },
    { name: 'GTA VI Landmarks Data', by: 'gtadb.org', url: 'https://map.gtadb.org', ref: () => 'https://map.gtadb.org' },
    { name: 'GTA6Help', by: 'gta6help.com', url: 'https://gta6help.com/map/data/', ref: (it) => it.ref || 'https://gta6help.com/map/' },
  ];

  const state = {
    items: [], byId: new Map(), kinds: [], groups: [], meta: null,
    active: new Set(), query: '', tab: 'discover', style: 'day',
    saved: new Set(), found: new Set(), notes: {}, hideFound: false, onlyPhotos: false, inView: false, route: null, firstVisit: true, showUltimate: true,
    filtered: [], selected: null, map: null, tiles: null, canvasLayer: null, selMarker: null, districtLayer: null, labelLayer: null,
  };

  /* ---------- storage ---------- */
  function loadLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE) || '{}');
      state.saved = new Set(d.saved || []); state.found = new Set(d.found || []);
      if (d.mapStyle === 'night') state.style = 'night'; // light map is the default since 21 Dec
      if (typeof d.hideFound === 'boolean') state.hideFound = d.hideFound;
      if (typeof d.showUltimate === 'boolean') state.showUltimate = d.showUltimate;
      if (Array.isArray(d.off)) { state._off = new Set(d.off); state.firstVisit = false; }
      if (d.notes && typeof d.notes === 'object') state.notes = d.notes;
    } catch { /* storage unavailable */ }
  }
  function saveLocal() {
    try {
      const off = state.kinds.filter((k, i) => !state.active.has(i)).map((k) => k.key);
      localStorage.setItem(STORE, JSON.stringify({ v: 2, saved: [...state.saved], found: [...state.found], notes: state.notes, mapStyle: state.style, hideFound: state.hideFound, showUltimate: state.showUltimate, off }));
    } catch { toast('Could not save on this device (storage blocked)'); }
  }

  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2300); }

  /* ---------- map ---------- */
  const TileLayer = L.TileLayer.extend({
    getTileUrl(c) {
      const z = this._getZoomForUrl();
      const dir = z < 0 ? 'tiles-low' : 'tiles';
      return `${dir}/${state.style}/${z}/${z},${c.y},${c.x}.webp`;
    },
  });
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const ATTR = '<a href="https://github.com/fbritoferreira/gta6" target="_blank" rel="noopener">Open GTA 6 Map</a> · <a href="https://map.gtadb.org" target="_blank" rel="noopener">gtadb.org</a> · <a href="https://gta6help.com/map/data/" target="_blank" rel="noopener">GTA6Help</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, modified · <a href="credits.html">Credits</a>';

  function initMap() {
    const map = L.map('map', {
      crs: L.CRS.Simple, minZoom: -2, maxZoom: 7, zoomSnap: 0.5, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
      zoomControl: false, attributionControl: false, maxBounds: [[-1224, -200], [200, 1224]], maxBoundsViscosity: 0.8,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.attribution({ position: 'bottomright', prefix: '<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>' }).addAttribution(ATTR).addTo(map);
    state.tiles = new TileLayer('', { tileSize: 256, minZoom: -2, maxZoom: 7, minNativeZoom: -2, maxNativeZoom: 5, noWrap: true, errorTileUrl: BLANK, bounds: [[-1024, 0], [0, 1024]], keepBuffer: 3 }).addTo(map);
    let errs = 0;
    state.tiles.on('tileerror', () => { errs++; });
    state.tiles.on('load', () => { errs = 0; });
    state.map = map;
    $('map').classList.toggle('day', state.style === 'day');
    $('styleLabel').textContent = state.style === 'day' ? 'NIGHT MAP' : 'DAY MAP';
    if (MOBILE()) map.setView([-505, 470], 0.5); else map.fitBounds([[-760, 150], [-230, 760]]);
  }

  /* Custom canvas layer: draws all filtered markers in one pass; fast with 16k points. */
  const PointLayer = L.Layer.extend({
    onAdd(map) {
      this._map = map;
      const c = (this._canvas = L.DomUtil.create('canvas', 'atlas-canvas leaflet-zoom-hide'));
      map.getPanes().overlayPane.appendChild(c);
      map.on('move zoom resize viewreset', this._schedule, this);
      map.on('zoomstart', () => (c.style.visibility = 'hidden'));
      map.on('zoomend', () => { c.style.visibility = ''; this._schedule(); });
      this._reset();
    },
    onRemove(map) { L.DomUtil.remove(this._canvas); map.off('move zoom resize viewreset', this._schedule, this); },
    redraw() { this._schedule(); },
    _schedule() { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this._reset(); }); },
    _reset() {
      const map = this._map, size = map.getSize(), dpr = window.devicePixelRatio || 1, c = this._canvas;
      const tl = map.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(c, tl);
      if (c.width !== size.x * dpr || c.height !== size.y * dpr) { c.width = size.x * dpr; c.height = size.y * dpr; c.style.width = size.x + 'px'; c.style.height = size.y + 'px'; }
      const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size.x, size.y);
      const z = map.getZoom(), r = Math.max(1.5, Math.min(7, 1.5 + (z + 2) * 0.7)), pad = 12;
      const scale = Math.pow(2, z), origin = map.getPixelOrigin(), pane = map._getMapPanePos();
      // container point = latlng * scale - origin + panePos ; latlng: [-y, x] => pixel x = x*scale, y = y*scale
      const ox = -origin.x + pane.x, oy = -origin.y + pane.y;
      const vis = (this._visible = []); this._clusters = [];
      const list = state.filtered;
      if (z < 1.5) { // cluster mode: grid aggregation with counts
        const cell = 64, cells = new Map();
        for (let i = 0; i < list.length; i++) {
          const it = list[i], px = it.x * scale + ox, py = it.y * scale + oy;
          if (px < -cell || py < -cell || px > size.x + cell || py > size.y + cell) continue;
          const key = Math.floor(px / cell) + ':' + Math.floor(py / cell);
          let c = cells.get(key); if (!c) { c = { n: 0, sx: 0, sy: 0, kinds: new Map() }; cells.set(key, c); }
          c.n++; c.sx += px; c.sy += py; c.kinds.set(it.color, (c.kinds.get(it.color) || 0) + 1);
        }
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const c of cells.values()) {
          const cx = c.sx / c.n, cy = c.sy / c.n;
          if (c.n === 1) { ctx.fillStyle = [...c.kinds.keys()][0]; ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, 6.2832); ctx.fill(); this._clusters.push({ x: cx, y: cy, n: 1, rad: 6 }); continue; }
          const rad = Math.min(21, 9 + Math.sqrt(c.n) * 0.9);
          let dom = '#c6ff3d', best = 0; for (const [col, n] of c.kinds) if (n > best) { best = n; dom = col; }
          ctx.fillStyle = 'rgba(12,16,13,.86)'; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, 6.2832); ctx.fill();
          ctx.strokeStyle = dom; ctx.lineWidth = 2.5; ctx.stroke();
          ctx.fillStyle = '#edf2ed'; ctx.font = `700 ${c.n > 999 ? 11 : 12}px "Barlow Condensed", sans-serif`;
          ctx.fillText(c.n > 999 ? (c.n / 1000).toFixed(1) + 'k' : String(c.n), cx, cy + 0.5);
          this._clusters.push({ x: cx, y: cy, n: c.n, rad });
        }
        this._r = 4; this._mode = 'cluster';
        $('visibleCount').textContent = fmt(state.filtered.length);
        return;
      }
      this._mode = z >= 3.5 ? 'icon' : 'dot';
      // draw dim ones first (found), then normal, then saved on top
      const passes = [[], [], []];
      for (let i = 0; i < list.length; i++) {
        const it = list[i], px = it.x * scale + ox, py = it.y * scale + oy;
        if (px < -pad || py < -pad || px > size.x + pad || py > size.y + pad) continue;
        it._px = px; it._py = py; vis.push(it);
        passes[state.found.has(it.id) ? 0 : state.saved.has(it.id) ? 2 : 1].push(it);
      }
      if (this._mode === 'icon' && vis.length < 2500) {
        const R = z >= 5 ? 11 : 9; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `${R + 1}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        const pin = (it, alpha, ring) => {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = 'rgba(10,13,11,.92)'; ctx.beginPath(); ctx.arc(it._px, it._py, R, 0, 6.2832); ctx.fill();
          ctx.strokeStyle = ring || it.color; ctx.lineWidth = ring ? 3 : 2.2; ctx.stroke();
          if (it.kind.icon) ctx.fillText(it.kind.icon, it._px, it._py + 1); else { ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(it._px, it._py, R * 0.45, 0, 6.2832); ctx.fill(); }
          ctx.globalAlpha = 1;
        };
        for (const it of passes[1]) pin(it, 1);
        for (const it of passes[0]) { pin(it, 0.42); ctx.fillStyle = '#c6ff3d'; ctx.beginPath(); ctx.arc(it._px + R * 0.7, it._py - R * 0.7, 5, 0, 6.2832); ctx.fill(); ctx.strokeStyle = '#0d130a'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(it._px + R * 0.7 - 2.5, it._py - R * 0.7); ctx.lineTo(it._px + R * 0.7 - 0.6, it._py - R * 0.7 + 2); ctx.lineTo(it._px + R * 0.7 + 2.6, it._py - R * 0.7 - 2); ctx.stroke(); }
        for (const it of passes[2]) pin(it, 1, '#c6ff3d');
        this._r = R; $('visibleCount').textContent = fmt(state.filtered.length); return;
      }
      ctx.lineWidth = 1.2;
      for (const it of passes[0]) { ctx.globalAlpha = 0.38; ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(it._px, it._py, r * 0.75, 0, 6.2832); ctx.fill(); }
      ctx.globalAlpha = 1;
      const big = z >= 2;
      for (const it of passes[1]) {
        ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(it._px, it._py, r, 0, 6.2832); ctx.fill();
        if (big) { ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.stroke(); }
      }
      for (const it of passes[2]) {
        ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(it._px, it._py, r + 1, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = '#c6ff3d'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(it._px, it._py, r + 4, 0, 6.2832); ctx.stroke(); ctx.lineWidth = 1.2;
      }
      if (z >= 3) { // checkmarks on found
        ctx.strokeStyle = '#c6ff3d'; ctx.lineWidth = 1.6;
        for (const it of passes[0]) { ctx.beginPath(); ctx.moveTo(it._px - 3, it._py); ctx.lineTo(it._px - 1, it._py + 2.5); ctx.lineTo(it._px + 3.5, it._py - 3); ctx.stroke(); }
      }
      this._r = r;
      $('visibleCount').textContent = fmt(state.filtered.length);
    },
    hitCluster(pt) {
      if (this._mode !== 'cluster') return null;
      for (const c of this._clusters) if (Math.hypot(c.x - pt.x, c.y - pt.y) <= c.rad + 3) return c;
      return null;
    },
    hit(pt) {
      if (this._mode === 'cluster') return null;
      const r = Math.max(this._r + 5, MOBILE() ? 16 : 10); let best = null, bd = r * r;
      for (const it of this._visible || []) { const dx = it._px - pt.x, dy = it._py - pt.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = it; } }
      return best;
    },
  });

  function initPointEvents() {
    const map = state.map, layer = state.canvasLayer, el = map.getContainer();
    map.on('click', (e) => {
      const c = layer.hitCluster(e.containerPoint);
      if (c) { map.setView(map.containerPointToLatLng([c.x, c.y]), Math.min(map.getZoom() + 2, 3.5)); return; }
      const it = layer.hit(e.containerPoint); if (it) select(it, { pan: false });
    });
    const tip = $('hoverTip'); let raf = 0, last;
    map.on('mousemove', (e) => { last = e.containerPoint; if (raf) return; raf = requestAnimationFrame(() => {
      raf = 0; const c = layer.hitCluster(last); const it = c ? null : layer.hit(last);
      el.style.cursor = it || c ? 'pointer' : '';
      if (it) { tip.innerHTML = `<b>${esc(it.name)}</b><span>${esc(it.kind.icon || '')} ${esc(it.kind.name)}${state.found.has(it.id) ? ' · ✓ found' : ''}</span>`; tip.style.transform = `translate(${last.x + 14}px, ${last.y + 12}px)`; tip.hidden = false; }
      else if (c && c.n > 1) { tip.innerHTML = `<b>${fmt(c.n)} locations</b><span>Click to zoom in</span>`; tip.style.transform = `translate(${last.x + 14}px, ${last.y + 12}px)`; tip.hidden = false; }
      else tip.hidden = true;
    }); });
    map.on('mouseout movestart', () => (tip.hidden = true));
  }

  /* ---------- data ---------- */
  async function loadData() {
    const res = await fetch('data/atlas.json');
    if (!res.ok) throw new Error('atlas data ' + res.status);
    const d = await res.json();
    state.meta = d.meta; state.groups = d.groups; state.kinds = d.kinds;
    state.items = d.rows.map((r) => {
      const k = d.kinds[r[1]];
      return { id: r[0], k: r[1], kind: k, x: r[2], y: r[3], name: r[4], type: r[5], desc: r[6], area: r[7], real: r[8], src: r[9], status: d.meta.status[r[10]], ultimate: !!r[11], ref: r[12], photo: !!r[13], geo: r[14] || null, color: k.colour,
        _s: `${r[4]} ${r[5]} ${r[7]} ${r[8]} ${k.name} ${r[6]}`.toLowerCase() };
    });
    state.items.forEach((it) => state.byId.set(it.id, it));
    const DEFAULT_OFF = new Set(['Places', 'Landmarks']);
    state.kinds.forEach((k, i) => { if (state._off ? !state._off.has(k.key) : !DEFAULT_OFF.has(k.group)) state.active.add(i); });
    $('totalCount').textContent = fmt(state.items.length);
    const toFind = state.items.filter((it) => it.kind.trackable).length;
    state.toFind = toFind;
    $('topCount').textContent = fmt(toFind) + ' THINGS TO FIND';
    $('search').placeholder = 'Search places, collectibles, districts…';
  }

  async function loadDistricts() {
    try {
      const [dRes, lRes] = await Promise.all([fetch('data/districts.json'), fetch('data/labels.json')]);
      const districts = await dRes.json(), labels = await lRes.json();
      state.districtLayer = L.layerGroup(districts.map((d) => L.polygon(d.rings.map((ring) => ring.map(([x, y]) => [-y, x])), { color: '#c6ff3d', weight: 1.2, opacity: 0.7, fillOpacity: 0.04, interactive: false })));
      state.labelLayer = L.layerGroup(labels.map((l) => L.marker([-l.y, l.x], { interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<div class="district-label">${esc(l.name)}</div>`, iconSize: [0, 0] }) })));
      const sync = () => {
        const z = state.map.getZoom(); const show = z <= 2.5;
        if (show && !state.map.hasLayer(state.labelLayer)) state.labelLayer.addTo(state.map);
        if (!show && state.map.hasLayer(state.labelLayer)) state.map.removeLayer(state.labelLayer);
        if (!show) return;
        const placed = [];
        state.labelLayer.eachLayer((m) => { const el = m.getElement(); if (!el) return; const p = state.map.latLngToContainerPoint(m.getLatLng()); const w = (el.textContent.length * 11) / 2 + 6; const box = [p.x - w, p.y - 10, p.x + w, p.y + 10]; const hit = placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]); el.style.display = hit ? 'none' : ''; if (!hit) placed.push(box); });
      };
      state.map.on('zoomend moveend', sync); sync();
      loadAreas();
    } catch (e) { console.warn('districts', e); }
  }


  /* Neighbourhood labels (Vespucci Island, Little Cuba…): shown from zoom 2.5, bigger areas first, no overlaps. */
  async function loadAreas() {
    try {
      const areas = await (await fetch('data/areas.json')).json();
      const layer = L.layerGroup().addTo(state.map);
      const labels = areas.map((a) => {
        const m = L.marker([-a.y, a.x], { interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<div class="area-label">${esc(a.name)}</div>`, iconSize: [0, 0] }) });
        m.addTo(layer); return { a, m, w: a.name.length * 6.6 + 14, h: 16 };
      });
      state.areaLabels = labels;
      try {
        const regions = await (await fetch('data/labels.json')).json();
        const opt = (n, x, y, z) => `<option value="${x},${y},${z}">${esc(n)}</option>`;
        $('areaJump').innerHTML = '<option value="">Jump to an area…</option><optgroup label="Regions">' + regions.slice().sort((a, b) => a.name.localeCompare(b.name)).map((r) => opt(r.name, r.x, r.y, 2.5)).join('') + '</optgroup><optgroup label="Neighbourhoods & islands">' + areas.slice().sort((a, b) => a.name.localeCompare(b.name)).map((a) => opt(a.name, a.x, a.y, 4.5)).join('') + '</optgroup>';
      } catch { /* menu optional */ }
      const sync = () => {
        const z = state.map.getZoom(), placed = [];
        for (const l of labels) {
          const el = l.m.getElement(); if (!el) continue;
          let show = z >= 2.5 && (z >= 3.5 || l.a.n >= 15);
          if (show) {
            const p = state.map.latLngToContainerPoint(l.m.getLatLng());
            const box = [p.x - l.w / 2, p.y - l.h / 2, p.x + l.w / 2, p.y + l.h / 2];
            if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) show = false; else placed.push(box);
          }
          el.style.display = show ? '' : 'none';
        }
      };
      state.map.on('zoomend moveend', sync); sync();
    } catch (e) { console.warn('areas', e); }
  }

  /* ---------- filtering & search ---------- */
  function scoreOf(it, terms, q) {
    const n = it.name.toLowerCase();
    let s = 0;
    if (n === q) s += 100; else if (n.startsWith(q)) s += 60; else if (n.includes(q)) s += 35;
    for (const t of terms) { if (!it._s.includes(t)) return -1; if (n.includes(t)) s += 8; }
    if (it.name.startsWith('Unnamed')) s -= 20;
    return s;
  }
  function applyFilters() {
    const q = state.query.trim().toLowerCase(), terms = q.split(/\s+/).filter(Boolean);
    let arr = [];
    const rk = state.route && state.routeFocus ? state.route.order[0].k : -1;
    for (const it of state.items) {
      if (rk >= 0) { if (it.k !== rk) continue; }
      else if (!state.active.has(it.k)) continue;
      if (state.hideFound && state.found.has(it.id)) continue;
      if (!state.showUltimate && it.ultimate) continue;
      if (state.onlyPhotos && !it.photo) continue;
      if (terms.length) { const s = scoreOf(it, terms, q); if (s < 0) continue; it._score = s; }
      arr.push(it);
    }
    if (terms.length) arr.sort((a, b) => b._score - a._score || a.name.localeCompare(b.name));
    state.filtered = arr;
  }
  function render() { applyFilters(); state.canvasLayer && state.canvasLayer.redraw(); renderResults(); updateStats(); }

  function itemRow(it) {
    const flags = (state.found.has(it.id) ? '<span class="result-flag">✓</span>' : '') + (state.saved.has(it.id) ? '<span class="result-flag">★</span>' : '') + (state.notes[it.id] ? '<span class="result-flag" title="Has a note">✎</span>' : '') + (it.photo ? '<span class="result-flag photo-flag" title="Has a photo">📷</span>' : '');
    return `<button class="result-item" data-id="${esc(it.id)}" style="--dot:${esc(it.color)}"><i class="result-dot"></i><span class="result-copy"><b>${esc(it.name)}</b><small>${esc(it.type || it.kind.name)}${it.area ? ' · ' + esc(it.area) : ''}</small></span>${flags}<span class="result-arrow">›</span></button>`;
  }
  function bindRows(root) { root.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => { const it = state.byId.get(b.dataset.id); if (it) { select(it, { pan: true }); if (MOBILE()) setSheet(false); } })); }
  function renderResults() {
    const LIMIT = 150, arr = state.filtered;
    $('resultHeading').textContent = state.query ? 'SEARCH RESULTS' : 'ON THE MAP';
    $('resultCount').textContent = `${fmt(arr.length)} MATCHES`;
    if (!arr.length) { $('resultCount').textContent = '0 MATCHES'; $('results').innerHTML = '<div class="empty-state">Nothing matches. Try another search, or switch more categories on.</div>'; return; }
    let list = arr;
    if (!state.query) list = arr.filter((it) => !it.name.startsWith('Unnamed'));
    if (state.inView && state.map) { const b = state.map.getBounds(); list = list.filter((it) => b.contains([-it.y, it.x])); }
    $('resultCount').textContent = `${fmt(list.length)} ${state.inView ? 'IN VIEW' : 'MATCHES'}`;
    $('results').innerHTML = list.slice(0, LIMIT).map(itemRow).join('') + (list.length > LIMIT ? `<div class="more-note">Showing ${LIMIT} of ${fmt(list.length)}. Search or zoom the map to narrow it down.</div>` : '');
    bindRows($('results'));
  }

  function buildLayers() {
    const counts = new Map();
    state.items.forEach((it) => counts.set(it.k, (counts.get(it.k) || 0) + 1));
    state.kindCounts = counts;
    const html = state.groups.map((g) => {
      const ks = state.kinds.map((k, i) => ({ k, i })).filter(({ k, i }) => k.group === g && counts.get(i));
      if (!ks.length) return '';
      const total = ks.reduce((s, { i }) => s + counts.get(i), 0);
      const open = state.openGroups ? state.openGroups.has(g) : g === 'Collectibles';
      return `<div class="group${open ? ' open' : ''}" data-group="${esc(g)}">
        <div class="group-row">
          <button class="group-head" aria-expanded="${open}"><span class="caret">›</span>${esc(g.toUpperCase())} <small class="gcount">${fmt(total)}</small></button>
          <button class="eye" title="Show or hide all ${esc(g)}" aria-label="Show or hide all ${esc(g)}"></button>
        </div>
        <div class="chips">${ks.map(({ k, i }) => `<button class="chip${state.active.has(i) ? ' on' : ''}" data-k="${i}" style="--dot:${esc(k.colour)}" aria-pressed="${state.active.has(i)}"><i></i><span>${esc(k.icon ? k.icon + ' ' : '')}${esc(k.name)}</span><span class="n"${k.total ? ` title="${fmt(k.total)} in the game (confirmed by two sources); ${fmt(counts.get(i))} mapped"` : ''}>${k.total && counts.get(i) < k.total ? fmt(counts.get(i)) + '/' + fmt(k.total) : fmt(counts.get(i))}</span></button>`).join('')}</div>
      </div>`;
    }).join('');
    $('layers').innerHTML = html;
    $('layers').querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.k; state.active.has(i) ? state.active.delete(i) : state.active.add(i); syncChips(); saveLocal(); render(); }));
    $('layers').querySelectorAll('.group').forEach((gEl) => {
      const g = gEl.dataset.group;
      gEl.querySelector('.group-head').addEventListener('click', () => { const open = !gEl.classList.contains('open'); gEl.classList.toggle('open', open); gEl.querySelector('.group-head').setAttribute('aria-expanded', open); });
      gEl.querySelector('.eye').addEventListener('click', () => {
        const idx = state.kinds.map((k, i) => (k.group === g ? i : -1)).filter((i) => i >= 0);
        const anyOn = idx.some((i) => state.active.has(i)); idx.forEach((i) => (anyOn ? state.active.delete(i) : state.active.add(i)));
        syncChips(); saveLocal(); render();
      });
    });
    syncChips();
  }
  function syncChips() {
    document.querySelectorAll('.chip').forEach((b) => { const on = state.active.has(+b.dataset.k); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    document.querySelectorAll('.group').forEach((gEl) => {
      const idx = state.kinds.map((k, i) => (k.group === gEl.dataset.group ? i : -1)).filter((i) => i >= 0 && state.kindCounts && state.kindCounts.get(i));
      const on = idx.filter((i) => state.active.has(i)).length;
      const eye = gEl.querySelector('.eye'); eye.classList.toggle('off', on === 0); eye.classList.toggle('part', on > 0 && on < idx.length);
      eye.textContent = on === 0 ? 'HIDDEN' : on < idx.length ? `${on}/${idx.length} ON` : 'SHOWN';
    });
    const hiddenGroups = state.groups.filter((g) => { const idx = state.kinds.map((k, i) => (k.group === g ? i : -1)).filter((i) => i >= 0); return idx.length && idx.every((i) => !state.active.has(i)); });
    const hint = $('mapHint');
    if (hint) { if (hiddenGroups.length && !state.hintDismissed) { $('hintText').textContent = `${hiddenGroups.join(' & ')} ${hiddenGroups.length > 1 ? 'are' : 'is'} hidden.`; hint.hidden = false; } else hint.hidden = true; }
  }

  /* ---------- detail ---------- */
  function parseFacts(desc) {
    // upstream convention: "Free text; Label: value; Label: value"
    const parts = String(desc || '').split(/;\s+/), facts = [], text = [];
    parts.forEach((p, i) => { const m = i > 0 && p.match(/^([A-Z][A-Za-z ]{1,24}):\s*(.+)$/); if (m) facts.push([m[1], m[2]]); else text.push(p); });
    return { text: text.join('; ').trim(), facts };
  }
  function select(it, { pan = true, zoom } = {}) {
    state.selected = it;
    const k = it.kind;
    $('detailIcon').textContent = k.icon || '';
    $('detailKind').textContent = k.name.toUpperCase();
    $('detailName').textContent = it.name;
    $('detailMeta').textContent = [it.type && it.type !== k.name ? it.type : '', it.area].filter(Boolean).join(' · ') || 'Leonida';
    const st = STATUS[it.status] || STATUS.community;
    $('detailBadges').innerHTML = `<span class="badge ${st.cls}" title="${esc(st.note)}">${st.label}</span>` + (it.ultimate ? '<span class="badge ult">ULTIMATE EDITION</span>' : '') + (state.found.has(it.id) ? '<span class="badge found">✓ FOUND</span>' : '');
    const { text, facts } = parseFacts(it.desc);
    $('detailFacts').innerHTML = facts.length ? '<dl class="facts">' + facts.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('') + '</dl>' : '';
    $('detailFacts').classList.toggle('hidden', !facts.length);
    $('detailDescription').textContent = text || (it.src === 1 ? 'Mapped building from GTA VI Landmarks Data.' : 'No community notes for this location yet.');
    $('detailReal').classList.toggle('hidden', !it.real);
    $('detailRealText').textContent = it.real || '';
    $('savePlace').textContent = state.saved.has(it.id) ? '★ SAVED' : '☆ SAVE';
    $('savePlace').classList.toggle('on', state.saved.has(it.id));
    $('markFound').textContent = state.found.has(it.id) ? '✓ FOUND' : 'MARK FOUND';
    $('markFound').classList.toggle('on', state.found.has(it.id));
    const s = SOURCE_CREDIT[it.src];
    $('detailSource').innerHTML = `${esc(st.note)}<br>Source: <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a> (${esc(s.by)}), <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, modified. ` +
      `<a href="${esc(s.ref(it))}" target="_blank" rel="noopener">View at source ↗</a>` +
      (it.photo ? '' : `<br><span>No photo with permitted reuse for this spot yet.</span>`);
    $('detailNote').value = state.notes[it.id] || '';
    const ph = $('detailPhoto');
    if (it.photo) { ph.hidden = false; ph.querySelector('img').src = `photos/${encodeURIComponent(it.id)}.webp`; ph.querySelector('img').alt = `In-game view of ${it.name}`; }
    else { ph.hidden = true; ph.querySelector('img').removeAttribute('src'); }
    const fl = $('detailFlorida');
    if (it.geo) { fl.hidden = false; fl.href = `https://www.google.com/maps/search/?api=1&query=${it.geo[0]},${it.geo[1]}`; } else fl.hidden = true;
    $('detail').classList.remove('hidden');
    const ll = [-it.y, it.x];
    if (!state.selMarker) state.selMarker = L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: '<div class="sel-ring"></div>', iconSize: [0, 0] }) }).addTo(state.map);
    else state.selMarker.setLatLng(ll);
    if (pan) {
      const z = zoom ?? Math.max(state.map.getZoom(), 3);
      state.map.setView(ll, z, { animate: false });
      if (MOBILE()) state.map.panBy([0, state.map.getSize().y * 0.25], { animate: false });
    }
    const url = new URL(location.href); url.searchParams.set('id', it.id); history.replaceState(null, '', url);
    document.title = `${it.name} · Leonida Atlas · BOLDSPAWN`;
  }
  function closeDetail() {
    $('detail').classList.add('hidden'); state.selected = null;
    if (state.selMarker) { state.map.removeLayer(state.selMarker); state.selMarker = null; }
    const url = new URL(location.href); url.searchParams.delete('id'); history.replaceState(null, '', url);
    document.title = 'Leonida Atlas · BOLDSPAWN';
  }

  /* ---------- progress ---------- */
  function updateStats() {
    $('foundCount').textContent = fmt(state.found.size);
    $('savedCount').textContent = fmt(state.saved.size);
    let tot = 0, got = 0; const per = new Map();
    for (const it of state.items) {
      if (!it.kind.trackable) continue;
      const p = per.get(it.k) || { t: 0, f: 0 }; p.t++; if (state.found.has(it.id)) p.f++; per.set(it.k, p);
      if (it.kind.completion) { tot++; if (state.found.has(it.id)) got++; }
    }
    per.forEach((p, k) => { const t = state.kinds[k].total; if (t && t > p.t) { if (state.kinds[k].completion) tot += t - p.t; p.t = t; } });
    const pct = tot ? (got / tot) * 100 : 0;
    $('progressPct').textContent = (pct === 0 || pct >= 10 ? Math.floor(pct) : pct < 0.1 ? '<0.1' : pct.toFixed(1)) + '%';
    $('progressRing').style.setProperty('--progress', pct + '%');
    $('progressLine').textContent = `${fmt(got)} of ${fmt(tot)}`;
    $('progressAll').textContent = `${fmt(state.found.size)} FOUND OVERALL`;
    if (state.tab === 'progress') {
      const rows = [...per.entries()].sort((a, b) => (state.kinds[b[0]].completion - state.kinds[a[0]].completion) || b[1].f / b[1].t - a[1].f / a[1].t || state.kinds[a[0]].name.localeCompare(state.kinds[b[0]].name));
      $('progressList').innerHTML = rows.map(([i, p]) => { const k = state.kinds[i]; return `<div class="prow" style="--dot:${esc(k.colour)}"><span>${esc(k.icon)} ${esc(k.name)}${k.completion ? ' <span class="result-flag">100%</span>' : ''}</span><small>${fmt(p.f)} / ${fmt(p.t)}</small><div class="bar"><i style="width:${(p.f / p.t) * 100}%"></i></div></div>`; }).join('');
    }
  }
  function renderSaved() {
    const arr = [...new Set([...state.saved, ...Object.keys(state.notes)])].map((id) => state.byId.get(id)).filter(Boolean);
    $('savedList').innerHTML = arr.length ? arr.map(itemRow).join('') : '<div class="empty-state">No saved places or notes yet. Open any marker and tap ☆ Save, or write a note.</div>';
    bindRows($('savedList'));
  }
  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    ['discover', 'route', 'saved', 'progress'].forEach((t) => $(t + 'Panel').classList.toggle('hidden', t !== tab));
    if (tab === 'saved') renderSaved();
    if (tab === 'progress') updateStats();
  }

  function exportBackup() {
    const payload = { product: 'BOLDSPAWN Leonida Atlas', version: 2, exportedAt: new Date().toISOString(), saved: [...state.saved], found: [...state.found], notes: state.notes };
    const a = document.createElement('a'); const u = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    a.href = u; a.download = 'boldspawn-leonida-progress.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  }


  /* ---------- Collection Run: shortest route through what you haven't found ---------- */
  const UNIT_M = 32; // 1 map unit = 32 game metres (32,768 m / 1,024 units)
  function planRoute() {
    const k = +$('routeKind').value, scope = $('routeScope').value, skipFound = $('routeSkip').checked;
    const b = state.map.getBounds();
    let pts = state.items.filter((it) => it.k === k && (!skipFound || !state.found.has(it.id)) && (scope === 'all' || b.contains([-it.y, it.x])));
    if (!pts.length) { $('routeOut').innerHTML = '<div class="empty-state">Nothing left to collect here. Try the whole map, or another category.</div>'; clearRoute(true); return; }
    const MAX = 400;
    if (pts.length > MAX) { $('routeOut').innerHTML = `<div class="empty-state">${fmt(pts.length)} stops is too many for one run. Zoom into an area and choose "In current view".</div>`; clearRoute(true); return; }
    const c = state.selected && pts.includes(state.selected) ? { x: state.selected.x, y: state.selected.y } : (() => { const m = state.map.getCenter(); return { x: m.lng, y: -m.lat }; })();
    const d = (a, b2) => Math.hypot(a.x - b2.x, a.y - b2.y);
    // nearest neighbour from the start point
    const left = pts.slice(), order = []; let cur = c;
    while (left.length) { let bi = 0, bd = Infinity; for (let i = 0; i < left.length; i++) { const dd = d(cur, left[i]); if (dd < bd) { bd = dd; bi = i; } } cur = left.splice(bi, 1)[0]; order.push(cur); }
    // 2-opt improvement (open path)
    const t0 = performance.now(); let improved = true;
    while (improved && performance.now() - t0 < 400) {
      improved = false;
      for (let i = 0; i < order.length - 2; i++) for (let j = i + 2; j < order.length; j++) {
        const a = i === 0 ? c : order[i - 1], b1 = order[i], c1 = order[j], d1 = order[j + 1];
        const before = d(a, b1) + (d1 ? d(c1, d1) : 0), after = d(a, c1) + (d1 ? d(b1, d1) : 0);
        if (after + 1e-9 < before) { order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse()); improved = true; }
      }
    }
    let len = d(c, order[0]); for (let i = 1; i < order.length; i++) len += d(order[i - 1], order[i]);
    state.route = { order, i: 0, km: (len * UNIT_M) / 1000, kind: state.kinds[k] }; state.routeFocus = true; render();
    drawRoute(); renderRoute(); goStep(0);
  }
  function clearRoute(keepText) {
    if (state.routeLayer) { state.map.removeLayer(state.routeLayer); state.routeLayer = null; }
    const had = !!state.route; state.route = null; state.routeFocus = false; if (had) render(); if (!keepText) $('routeOut').innerHTML = '';
  }
  function drawRoute() {
    if (state.routeLayer) state.map.removeLayer(state.routeLayer);
    const r = state.route, g = L.layerGroup();
    L.polyline(r.order.map((it) => [-it.y, it.x]), { color: '#c6ff3d', weight: 3, opacity: 0.85, dashArray: '6 6', interactive: false }).addTo(g);
    r.order.slice(0, 200).forEach((it, n) => L.marker([-it.y, it.x], { interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<div class="route-num${state.found.has(it.id) ? ' done' : ''}">${n + 1}</div>`, iconSize: [0, 0] }) }).addTo(g));
    state.routeLayer = g.addTo(state.map);
    state.map.fitBounds(L.latLngBounds(r.order.map((it) => [-it.y, it.x])).pad(0.15), { maxZoom: 5 });
  }
  function renderRoute() {
    const r = state.route; if (!r) return;
    const done = r.order.filter((it) => state.found.has(it.id)).length;
    $('routeOut').innerHTML = `<label class="switch route-mode"><input type="checkbox" id="rFocus" ${state.routeFocus ? 'checked' : ''}><span></span>Show only ${esc(r.kind.name.toLowerCase())} on the map</label><div class="route-sum"><b>${fmt(r.order.length)} stops</b> · about ${r.km.toFixed(1)} km · ${fmt(done)} done</div>
      <div class="button-row route-ctl"><button class="secondary-btn" id="rPrev">‹ PREV</button><button class="primary-btn" id="rFound">✓ FOUND · NEXT</button><button class="secondary-btn" id="rNext">NEXT ›</button></div>
      <div class="results">${r.order.map((it, n) => `<button class="result-item${n === r.i ? ' current' : ''}" data-step="${n}" style="--dot:${esc(it.color)}"><span class="step-n">${n + 1}</span><span class="result-copy"><b>${esc(it.name)}</b><small>${esc(it.area || it.type)}</small></span>${state.found.has(it.id) ? '<span class="result-flag">✓</span>' : ''}</button>`).join('')}</div>
      <button class="danger-link" id="rClear">Clear route</button>`;
    $('rPrev').onclick = () => goStep(r.i - 1); $('rNext').onclick = () => goStep(r.i + 1);
    $('rFound').onclick = () => { const it = r.order[r.i]; state.found.add(it.id); saveLocal(); render(); drawRouteNums(); const nxt = r.order.findIndex((x, n) => n > r.i && !state.found.has(x.id)); goStep(nxt >= 0 ? nxt : r.i); };
    $('rClear').onclick = () => clearRoute();
    $('rFocus').onchange = (e) => { state.routeFocus = e.target.checked; render(); };
    $('routeOut').querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => goStep(+b.dataset.step)));
  }
  function drawRouteNums() { const keep = state.map.getBounds(), z = state.map.getZoom(); drawRoute(); state.map.setView(keep.getCenter(), z, { animate: false }); }
  function goStep(n) {
    const r = state.route; if (!r) return; r.i = Math.max(0, Math.min(r.order.length - 1, n));
    const it = r.order[r.i]; select(it, { pan: true, zoom: Math.max(state.map.getZoom(), 4) }); renderRoute();
    const cur = $('routeOut').querySelector('.current'); if (cur) cur.scrollIntoView({ block: 'nearest' });
    if (MOBILE()) setSheet(false);
  }
  function fillRouteKinds() {
    const ks = state.kinds.map((k, i) => ({ k, i })).filter(({ k, i }) => k.trackable && state.kindCounts && state.kindCounts.get(i));
    ks.sort((a, b) => (b.k.completion - a.k.completion) || state.kindCounts.get(b.i) - state.kindCounts.get(a.i));
    $('routeKind').innerHTML = ks.map(({ k, i }) => `<option value="${i}">${esc(k.icon || '')} ${esc(k.name)} (${fmt(state.kindCounts.get(i))})</option>`).join('');
  }

  /* ---------- Sync progress between devices with a link (no account) ---------- */
  const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function pack(obj) {
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    if (!window.CompressionStream) return 'j' + b64u(raw);
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    let out = ''; for (let i = 0; i < z.length; i += 8192) out += String.fromCharCode(...z.subarray(i, i + 8192));
    return 'z' + btoa(out).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function unpack(s) {
    const bytes = unb64u(s.slice(1));
    if (s[0] === 'j') return JSON.parse(new TextDecoder().decode(bytes));
    return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
  }
  async function copySyncLink() {
    const code = await pack({ v: 1, s: [...state.saved], f: [...state.found], n: state.notes });
    const url = `${location.origin}${location.pathname}#sync=${code}`;
    try { await navigator.clipboard.writeText(url); toast('Sync link copied. Open it on your other device.'); } catch { prompt('Copy this link and open it on your other device', url); }
  }
  async function checkSyncLink() {
    const m = location.hash.match(/^#sync=([A-Za-z0-9_-]+)$/); if (!m) return;
    try {
      const d = await unpack(m[1]);
      const newF = (d.f || []).filter((id) => !state.found.has(id)).length, newS = (d.s || []).filter((id) => !state.saved.has(id)).length;
      $('syncText').textContent = `Progress link: ${fmt((d.f || []).length)} found, ${fmt((d.s || []).length)} saved (${fmt(newF + newS)} new here).`;
      $('syncBar').hidden = false;
      $('syncMerge').onclick = () => {
        (d.f || []).forEach((id) => state.found.add(String(id))); (d.s || []).forEach((id) => state.saved.add(String(id)));
        Object.entries(d.n || {}).forEach(([id, t]) => { if (!state.notes[id]) state.notes[id] = String(t).slice(0, 500); });
        saveLocal(); render(); $('syncBar').hidden = true; history.replaceState(null, '', location.pathname + location.search); toast('Progress merged');
      };
      $('syncDismiss').onclick = () => { $('syncBar').hidden = true; history.replaceState(null, '', location.pathname + location.search); };
    } catch { toast('That sync link is damaged'); }
  }

  /* ---------- mobile sheet ---------- */
  function setSheet(open) { $('sidebar').classList.toggle('open', open); $('panelToggle').setAttribute('aria-expanded', open); }

  /* ---------- events ---------- */
  function initEvents() {
    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { switchTab(b.dataset.tab); if (MOBILE()) setSheet(true); }));
    let deb;
    $('search').addEventListener('input', (e) => {
      $('clearSearch').hidden = !e.target.value;
      clearTimeout(deb); deb = setTimeout(() => { state.query = e.target.value; if (state.tab !== 'discover') switchTab('discover'); render(); }, 120);
    });
    $('search').addEventListener('focus', () => { if (MOBILE()) setSheet(true); });
    $('search').addEventListener('keydown', (e) => { if (e.key === 'Enter' && state.filtered[0]) { select(state.filtered[0]); if (MOBILE()) { setSheet(false); e.target.blur(); } } });
    $('clearSearch').onclick = () => { $('search').value = ''; $('clearSearch').hidden = true; state.query = ''; render(); };
    $('allOn').onclick = () => { state.kinds.forEach((k, i) => state.active.add(i)); syncChips(); saveLocal(); render(); };
    $('allOff').onclick = () => { state.active.clear(); syncChips(); saveLocal(); render(); };
    $('hideFound').checked = state.hideFound; $('showUltimate').checked = state.showUltimate;
    $('hideFound').onchange = (e) => { state.hideFound = e.target.checked; saveLocal(); render(); };
    $('showUltimate').onchange = (e) => { state.showUltimate = e.target.checked; saveLocal(); render(); };
    $('showDistricts').onchange = (e) => { if (!state.districtLayer) return; e.target.checked ? state.districtLayer.addTo(state.map) : state.map.removeLayer(state.districtLayer); };
    $('closeDetail').onclick = closeDetail;
    $('savePlace').onclick = () => { const it = state.selected; if (!it) return; state.saved.has(it.id) ? (state.saved.delete(it.id), toast('Removed from saved')) : (state.saved.add(it.id), toast('Saved')); saveLocal(); select(it, { pan: false }); render(); if (state.tab === 'saved') renderSaved(); };
    $('markFound').onclick = () => { const it = state.selected; if (!it) return; state.found.has(it.id) ? state.found.delete(it.id) : state.found.add(it.id); saveLocal(); select(it, { pan: false }); render(); };
    $('copyLink').onclick = async () => {
      const it = state.selected; if (!it) return;
      const url = new URL(location.origin + location.pathname); url.searchParams.set('id', it.id);
      const data = { title: `${it.name} · Leonida Atlas`, text: `${it.name} on the BOLDSPAWN Leonida Atlas`, url: url.toString() };
      if (navigator.share && MOBILE()) { try { await navigator.share(data); return; } catch { /* cancelled */ } }
      try { await navigator.clipboard.writeText(data.url); toast('Link copied'); } catch { prompt('Copy this link', data.url); }
    };
    $('styleBtn').onclick = () => {
      state.style = state.style === 'night' ? 'day' : 'night';
      $('map').classList.toggle('day', state.style === 'day');
      $('styleLabel').textContent = state.style === 'day' ? 'NIGHT MAP' : 'DAY MAP';
      state.tiles.redraw(); saveLocal();
    };
    $('overviewBtn').onclick = () => state.map.fitBounds([[-760, 150], [-230, 760]]);
    $('backupBtn').onclick = exportBackup;
    $('importFile').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const d = JSON.parse(await f.text()); if (!Array.isArray(d.saved) || !Array.isArray(d.found)) throw 0; state.saved = new Set(d.saved.map(String)); state.found = new Set(d.found.map(String)); if (d.notes && typeof d.notes === 'object') state.notes = d.notes; saveLocal(); render(); renderSaved(); toast('Progress restored'); }
      catch { toast('That backup file is not valid'); }
      e.target.value = '';
    };
    $('resetProgress').onclick = () => { if (confirm('Clear all saved places, notes and found markers on this device? This cannot be undone.')) { state.saved.clear(); state.found.clear(); state.notes = {}; saveLocal(); render(); renderSaved(); toast('Progress reset'); } };
    $('panelToggle').onclick = () => setSheet(!$('sidebar').classList.contains('open'));
    let noteT; $('detailNote').addEventListener('input', (e) => {
      const it = state.selected; if (!it) return; const v = e.target.value.slice(0, 500);
      if (v.trim()) state.notes[it.id] = v; else delete state.notes[it.id];
      clearTimeout(noteT); noteT = setTimeout(() => { saveLocal(); $('noteSaved').textContent = v.trim() ? 'Saved on this device' : ''; if (state.tab === 'saved') renderSaved(); }, 400);
    });
    $('inView').onchange = (e) => { state.inView = e.target.checked; renderResults(); };
    $('onlyPhotos').onchange = (e) => { state.onlyPhotos = e.target.checked; render(); };
    $('routeGo').onclick = planRoute;
    $('syncBtn').onclick = copySyncLink;
    $('detailPhoto').onclick = () => { const it = state.selected; if (!it || !it.photo) return; $('lightImg').src = `photos/${encodeURIComponent(it.id)}.webp`; $('lightCap').textContent = it.name; $('lightbox').showModal(); };
    $('lightbox').onclick = () => $('lightbox').close();
    state.map.on('moveend', () => { if (state.inView) renderResults(); });
    $('collapseBtn').onclick = () => { document.body.classList.toggle('side-collapsed'); setTimeout(() => state.map.invalidateSize(), 260); $('collapseBtn').setAttribute('aria-expanded', !document.body.classList.contains('side-collapsed')); };
    $('fullBtn').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => toast('Fullscreen not available here')); };
    $('helpBtn').onclick = () => $('helpDialog').showModal();
    $('closeHelp').onclick = () => $('helpDialog').close();
    $('hintShowAll').onclick = () => { state.kinds.forEach((k, i) => state.active.add(i)); syncChips(); saveLocal(); render(); };
    $('hintClose').onclick = () => { state.hintDismissed = true; $('mapHint').hidden = true; };
    $('areaJump').onchange = (e) => { const [x, y, z] = e.target.value.split(',').map(Number); if (!isNaN(x)) { state.map.setView([-y, x], z); if (MOBILE()) setSheet(false); } e.target.selectedIndex = 0; };
    $('resetFilters').onclick = () => { const DEF = new Set(['Places', 'Landmarks']); state.active.clear(); state.kinds.forEach((k, i) => { if (!DEF.has(k.group)) state.active.add(i); }); state.hideFound = false; state.showUltimate = true; $('hideFound').checked = false; $('showUltimate').checked = true; syncChips(); saveLocal(); render(); toast('Filters reset'); };
    $('sheetHandle').onclick = () => setSheet(!$('sidebar').classList.contains('open'));
    window.addEventListener('keydown', (e) => {
      const typing = /input|textarea|select/i.test(document.activeElement.tagName);
      if (e.key === '/' && !typing) { e.preventDefault(); $('search').focus(); }
      if (!typing && state.selected && (e.key === 'f' || e.key === 'F')) $('markFound').click();
      if (!typing && state.selected && (e.key === 's' || e.key === 'S')) $('savePlace').click();
      if (!typing && e.key === '?') $('helpBtn').click();
      if (e.key === 'Escape') { if (!$('detail').classList.contains('hidden')) closeDetail(); else if (MOBILE()) setSheet(false); }
    });
    window.addEventListener('storage', (e) => { if (e.key === STORE) { loadLocal(); render(); } });
  }

  async function boot() {
    loadLocal(); initMap(); initEvents();
    try {
      await loadData();
      state.canvasLayer = new PointLayer().addTo(state.map);
      initPointEvents(); buildLayers(); fillRouteKinds(); render(); loadDistricts(); checkSyncLink();
      $('mapStatus').textContent = `${fmt(state.toFind || 0)} TO FIND · ${fmt(state.items.length - (state.toFind || 0))} PLACES & BUILDINGS · ${fmt(state.meta.photos || 0)} PHOTOS`;
      setTimeout(() => $('mapStatus').classList.add('hidden'), 5000);
      const id = new URLSearchParams(location.search).get('id');
      if (id) { const it = state.byId.get(id); if (it) select(it, { pan: true, zoom: 4 }); else toast('That location is no longer in the atlas'); }
    } catch (err) {
      console.error(err);
      $('mapStatus').textContent = 'ATLAS DATA COULD NOT LOAD — RELOAD THE PAGE';
      $('results').innerHTML = '<div class="empty-state">The atlas data could not load. Check your connection and reload.</div>';
    }
    window.__atlas = state; // exposed for testing
  }
  boot();
})();
