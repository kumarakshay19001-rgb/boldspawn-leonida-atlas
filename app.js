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
    active: new Set(), query: '', tab: 'discover', style: 'night',
    saved: new Set(), found: new Set(), hideFound: false, showUltimate: true,
    filtered: [], selected: null, map: null, tiles: null, canvasLayer: null, selMarker: null, districtLayer: null, labelLayer: null,
  };

  /* ---------- storage ---------- */
  function loadLocal() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE) || '{}');
      state.saved = new Set(d.saved || []); state.found = new Set(d.found || []);
      if (d.style === 'day') state.style = 'day';
      if (typeof d.hideFound === 'boolean') state.hideFound = d.hideFound;
      if (typeof d.showUltimate === 'boolean') state.showUltimate = d.showUltimate;
      if (Array.isArray(d.off)) state._off = new Set(d.off);
    } catch { /* storage unavailable */ }
  }
  function saveLocal() {
    try {
      const off = state.kinds.filter((k, i) => !state.active.has(i)).map((k) => k.key);
      localStorage.setItem(STORE, JSON.stringify({ v: 2, saved: [...state.saved], found: [...state.found], style: state.style, hideFound: state.hideFound, showUltimate: state.showUltimate, off }));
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
    map.fitBounds([[-760, 150], [-230, 760]]);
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
      const vis = (this._visible = []);
      const list = state.filtered;
      // draw dim ones first (found), then normal, then saved on top
      const passes = [[], [], []];
      for (let i = 0; i < list.length; i++) {
        const it = list[i], px = it.x * scale + ox, py = it.y * scale + oy;
        if (px < -pad || py < -pad || px > size.x + pad || py > size.y + pad) continue;
        it._px = px; it._py = py; vis.push(it);
        passes[state.found.has(it.id) ? 0 : state.saved.has(it.id) ? 2 : 1].push(it);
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
    hit(pt) {
      const r = Math.max(this._r + 5, MOBILE() ? 16 : 10); let best = null, bd = r * r;
      for (const it of this._visible || []) { const dx = it._px - pt.x, dy = it._py - pt.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = it; } }
      return best;
    },
  });

  function initPointEvents() {
    const map = state.map, layer = state.canvasLayer, el = map.getContainer();
    map.on('click', (e) => { const it = layer.hit(e.containerPoint); if (it) select(it, { pan: false }); });
    let raf = 0, last;
    map.on('mousemove', (e) => { last = e.containerPoint; if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const it = layer.hit(last); el.style.cursor = it ? 'pointer' : ''; el.title = it ? it.name : ''; }); });
  }

  /* ---------- data ---------- */
  async function loadData() {
    const res = await fetch('data/atlas.json');
    if (!res.ok) throw new Error('atlas data ' + res.status);
    const d = await res.json();
    state.meta = d.meta; state.groups = d.groups; state.kinds = d.kinds;
    state.items = d.rows.map((r) => {
      const k = d.kinds[r[1]];
      return { id: r[0], k: r[1], kind: k, x: r[2], y: r[3], name: r[4], type: r[5], desc: r[6], area: r[7], real: r[8], src: r[9], status: d.meta.status[r[10]], ultimate: !!r[11], ref: r[12], color: k.colour,
        _s: `${r[4]} ${r[5]} ${r[7]} ${r[8]} ${k.name} ${r[6]}`.toLowerCase() };
    });
    state.items.forEach((it) => state.byId.set(it.id, it));
    state.kinds.forEach((k, i) => { if (!state._off || !state._off.has(k.key)) state.active.add(i); });
    $('totalCount').textContent = fmt(state.items.length);
    $('topCount').textContent = fmt(state.items.length) + ' LOCATIONS';
    $('search').placeholder = `Search ${fmt(state.items.length)} places, collectibles, districts…`;
  }

  async function loadDistricts() {
    try {
      const [dRes, lRes] = await Promise.all([fetch('data/districts.json'), fetch('data/labels.json')]);
      const districts = await dRes.json(), labels = await lRes.json();
      state.districtLayer = L.layerGroup(districts.map((d) => L.polygon(d.rings.map((ring) => ring.map(([x, y]) => [-y, x])), { color: '#c6ff3d', weight: 1.2, opacity: 0.7, fillOpacity: 0.04, interactive: false })));
      state.labelLayer = L.layerGroup(labels.map((l) => L.marker([-l.y, l.x], { interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<div class="district-label">${esc(l.name)}</div>`, iconSize: [0, 0] }) })));
      const sync = () => { const z = state.map.getZoom(); const show = z <= 2.5; if (show && !state.map.hasLayer(state.labelLayer)) state.labelLayer.addTo(state.map); if (!show && state.map.hasLayer(state.labelLayer)) state.map.removeLayer(state.labelLayer); };
      state.map.on('zoomend', sync); sync();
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
    for (const it of state.items) {
      if (!state.active.has(it.k)) continue;
      if (state.hideFound && state.found.has(it.id)) continue;
      if (!state.showUltimate && it.ultimate) continue;
      if (terms.length) { const s = scoreOf(it, terms, q); if (s < 0) continue; it._score = s; }
      arr.push(it);
    }
    if (terms.length) arr.sort((a, b) => b._score - a._score || a.name.localeCompare(b.name));
    state.filtered = arr;
  }
  function render() { applyFilters(); state.canvasLayer && state.canvasLayer.redraw(); renderResults(); updateStats(); }

  function itemRow(it) {
    const flags = (state.found.has(it.id) ? '<span class="result-flag">✓</span>' : '') + (state.saved.has(it.id) ? '<span class="result-flag">★</span>' : '');
    return `<button class="result-item" data-id="${esc(it.id)}" style="--dot:${esc(it.color)}"><i class="result-dot"></i><span class="result-copy"><b>${esc(it.name)}</b><small>${esc(it.type || it.kind.name)}${it.area ? ' · ' + esc(it.area) : ''}</small></span>${flags}<span class="result-arrow">›</span></button>`;
  }
  function bindRows(root) { root.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => { const it = state.byId.get(b.dataset.id); if (it) { select(it, { pan: true }); if (MOBILE()) setSheet(false); } })); }
  function renderResults() {
    const LIMIT = 150, arr = state.filtered;
    $('resultHeading').textContent = state.query ? 'SEARCH RESULTS' : 'ON THE MAP';
    $('resultCount').textContent = `${fmt(arr.length)} MATCHES`;
    if (!arr.length) { $('results').innerHTML = '<div class="empty-state">Nothing matches. Try another search, or switch more categories on.</div>'; return; }
    let list = arr;
    if (!state.query) list = arr.filter((it) => !it.name.startsWith('Unnamed'));
    $('results').innerHTML = list.slice(0, LIMIT).map(itemRow).join('') + (list.length > LIMIT ? `<div class="more-note">Showing ${LIMIT} of ${fmt(list.length)}. Search or zoom the map to narrow it down.</div>` : '');
    bindRows($('results'));
  }

  function buildLayers() {
    const counts = new Map();
    state.items.forEach((it) => counts.set(it.k, (counts.get(it.k) || 0) + 1));
    const html = state.groups.map((g) => {
      const ks = state.kinds.map((k, i) => ({ k, i })).filter(({ k, i }) => k.group === g && counts.get(i));
      if (!ks.length) return '';
      const total = ks.reduce((s, { i }) => s + counts.get(i), 0);
      return `<div class="group"><button class="group-head" data-group="${esc(g)}">${esc(g.toUpperCase())} <small>${fmt(total)}</small></button><div class="chips">${ks.map(({ k, i }) => `<button class="chip${state.active.has(i) ? ' on' : ''}" data-k="${i}" style="--dot:${esc(k.colour)}" aria-pressed="${state.active.has(i)}"><i></i><span>${esc(k.icon ? k.icon + ' ' : '')}${esc(k.name)}</span><span class="n">${fmt(counts.get(i))}</span></button>`).join('')}</div></div>`;
    }).join('');
    $('layers').innerHTML = html;
    $('layers').querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.k; state.active.has(i) ? state.active.delete(i) : state.active.add(i); syncChips(); saveLocal(); render(); }));
    $('layers').querySelectorAll('.group-head').forEach((b) => b.addEventListener('click', () => {
      const idx = state.kinds.map((k, i) => (k.group === b.dataset.group ? i : -1)).filter((i) => i >= 0);
      const allOn = idx.every((i) => state.active.has(i)); idx.forEach((i) => (allOn ? state.active.delete(i) : state.active.add(i)));
      syncChips(); saveLocal(); render();
    }));
  }
  function syncChips() { document.querySelectorAll('.chip').forEach((b) => { const on = state.active.has(+b.dataset.k); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }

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
      `<br><span>Reference images are not shown: in-game screenshots belong to Rockstar Games and aren't covered by the data licences.</span>`;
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
    const arr = [...state.saved].map((id) => state.byId.get(id)).filter(Boolean);
    $('savedList').innerHTML = arr.length ? arr.map(itemRow).join('') : '<div class="empty-state">No saved places yet. Open any marker and tap ☆ Save.</div>';
    bindRows($('savedList'));
  }
  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    ['discover', 'saved', 'progress'].forEach((t) => $(t + 'Panel').classList.toggle('hidden', t !== tab));
    if (tab === 'saved') renderSaved();
    if (tab === 'progress') updateStats();
  }

  function exportBackup() {
    const payload = { product: 'BOLDSPAWN Leonida Atlas', version: 2, exportedAt: new Date().toISOString(), saved: [...state.saved], found: [...state.found] };
    const a = document.createElement('a'); const u = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    a.href = u; a.download = 'boldspawn-leonida-progress.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000);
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
      try { const d = JSON.parse(await f.text()); if (!Array.isArray(d.saved) || !Array.isArray(d.found)) throw 0; state.saved = new Set(d.saved.map(String)); state.found = new Set(d.found.map(String)); saveLocal(); render(); renderSaved(); toast('Progress restored'); }
      catch { toast('That backup file is not valid'); }
      e.target.value = '';
    };
    $('resetProgress').onclick = () => { if (confirm('Clear all saved places and found markers on this device? This cannot be undone.')) { state.saved.clear(); state.found.clear(); saveLocal(); render(); renderSaved(); toast('Progress reset'); } };
    $('panelToggle').onclick = () => setSheet(!$('sidebar').classList.contains('open'));
    $('sheetHandle').onclick = () => setSheet(!$('sidebar').classList.contains('open'));
    window.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); $('search').focus(); }
      if (e.key === 'Escape') { if (!$('detail').classList.contains('hidden')) closeDetail(); else if (MOBILE()) setSheet(false); }
    });
    window.addEventListener('storage', (e) => { if (e.key === STORE) { loadLocal(); render(); } });
  }

  async function boot() {
    loadLocal(); initMap(); initEvents();
    try {
      await loadData();
      state.canvasLayer = new PointLayer().addTo(state.map);
      initPointEvents(); buildLayers(); render(); loadDistricts();
      $('mapStatus').textContent = `${fmt(state.items.length)} LOCATIONS · COMMUNITY DATA`;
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
