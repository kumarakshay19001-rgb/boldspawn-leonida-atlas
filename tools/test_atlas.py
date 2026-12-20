"""End-to-end checks for the Leonida Atlas. Usage: python3 test_atlas.py BASE_URL [shots_dir]"""
import sys, json, time, os
from playwright.sync_api import sync_playwright
BASE = sys.argv[1].rstrip('/') + '/'
SHOTS = sys.argv[2] if len(sys.argv) > 2 else '/home/claude/build/shots'
os.makedirs(SHOTS, exist_ok=True)
results = []
def check(name, ok, info=''):
    results.append((name, bool(ok), info)); print(('PASS' if ok else 'FAIL'), name, info, flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    errors = []; tile_ok = []; tile_bad = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('response', lambda r: (tile_ok if r.ok else tile_bad).append(r.url) if '/tiles' in r.url else None)
    t0 = time.time()
    pg.goto(BASE, wait_until='networkidle', timeout=90000)
    pg.wait_for_function('window.__atlas && window.__atlas.items.length > 0', timeout=60000)
    n = pg.evaluate('window.__atlas.items.length')
    check('data loads', n > 1000, f'{n} markers in {time.time()-t0:.1f}s')
    check('no JS errors on load', not errors, '; '.join(errors[:3]))
    shown = pg.evaluate('window.__atlas.filtered.length')
    check('all markers shown by default', shown == n, f'{shown}/{n}')
    drawn = pg.evaluate('window.__atlas.canvasLayer._visible.length')
    check('markers drawn on canvas in view', drawn > 1000, f'{drawn} in viewport')
    pg.screenshot(path=f'{SHOTS}/01_overview.png')

    # tiles across zoom levels
    for z in [-1.5, 0, 2, 4, 5, 6]:
        tile_ok.clear(); tile_bad.clear()
        pg.evaluate(f'window.__atlas.map.setView([-495,505],{z},{{animate:false}})')
        pg.wait_for_timeout(1800)
        imgs = pg.evaluate("""[...document.querySelectorAll('.leaflet-tile-container img.leaflet-tile-loaded')].filter(i=>!i.src.startsWith('data:')).length""")
        check(f'tiles load at zoom {z}', imgs > 0 and not [u for u in tile_bad if '/tiles' in u], f'{imgs} tiles shown, {len(tile_ok)} fetched OK, {len(tile_bad)} failed')
    pg.screenshot(path=f'{SHOTS}/02_zoom6.png')

    # pan
    c0 = pg.evaluate('window.__atlas.map.getCenter()')
    pg.mouse.move(900, 450); pg.mouse.down(); pg.mouse.move(600, 300, steps=10); pg.mouse.up(); pg.wait_for_timeout(500)
    c1 = pg.evaluate('window.__atlas.map.getCenter()')
    check('drag panning moves the map', abs(c0['lat']-c1['lat']) + abs(c0['lng']-c1['lng']) > 1, f'{c0} -> {c1}')
    # wheel zoom
    z0 = pg.evaluate('window.__atlas.map.getZoom()')
    pg.mouse.move(900, 450); pg.mouse.wheel(0, 400); pg.wait_for_timeout(900)
    z1 = pg.evaluate('window.__atlas.map.getZoom()')
    check('wheel zoom works', z1 != z0, f'{z0} -> {z1}')

    # search
    pg.fill('#search', 'vice regal'); pg.wait_for_timeout(600)
    cnt = pg.evaluate('window.__atlas.filtered.length'); top = pg.evaluate('window.__atlas.filtered[0] && window.__atlas.filtered[0].name')
    check('search finds results', cnt > 0 and 'Vice Regal' in (top or ''), f'{cnt} results, top: {top}')
    pg.fill('#search', 'flamingo'); pg.wait_for_timeout(600)
    cnt = pg.evaluate('window.__atlas.filtered.length'); check('search "flamingo"', cnt >= 100, f'{cnt}')
    pg.click('#clearSearch'); pg.wait_for_timeout(400)
    check('clear search restores all', pg.evaluate('window.__atlas.filtered.length') == n)

    # filters
    pg.click('#allOff'); pg.wait_for_timeout(300)
    check('NONE hides all markers', pg.evaluate('window.__atlas.filtered.length') == 0)
    kidx = pg.evaluate("window.__atlas.kinds.findIndex(k=>k.key==='flamingo')")
    pg.click(f'.chip[data-k="{kidx}"]'); pg.wait_for_timeout(300)
    f = pg.evaluate('window.__atlas.filtered'); kinds = set(pg.evaluate('window.__atlas.filtered.map(i=>i.kind.key)'))
    check('single category filter', kinds == {'flamingo'} and len(f) > 50, f'{len(f)} flamingos')
    pg.click('#allOn'); pg.wait_for_timeout(300)
    check('ALL restores', pg.evaluate('window.__atlas.filtered.length') == n)

    # marker click -> detail
    pg.evaluate("window.__atlas.map.setView([-445.6,501.5],5,{animate:false})"); pg.wait_for_timeout(800)
    pt = pg.evaluate("(()=>{const v=window.__atlas.canvasLayer._visible;const s=window.__atlas.map.getSize();let b=v[0],bd=1e9;for(const it of v){const d=Math.hypot(it._px-s.x/2,it._py-s.y/2);if(d<bd){bd=d;b=it}}return {x:b._px,y:b._py,id:b.id}})()")
    box = pg.locator('#map').bounding_box()
    pg.mouse.click(box['x'] + pt['x'], box['y'] + pt['y']); pg.wait_for_timeout(600)
    sel = pg.evaluate('window.__atlas.selected && window.__atlas.selected.id')
    vis = pg.is_visible('#detail')
    check('clicking a marker opens its detail panel', vis and sel == pt['id'], f'clicked {pt["id"]}, opened {sel}')
    check('detail shows status badge + source credit', pg.inner_text('#detailBadges') != '' and 'CC BY 4.0' in pg.inner_text('#detailSource'))
    check('URL carries ?id= for sharing', ('id=' in pg.url), pg.url)
    pg.screenshot(path=f'{SHOTS}/03_detail.png')

    # save + found + persistence
    pg.click('#savePlace'); pg.click('#markFound'); pg.wait_for_timeout(300)
    pg.reload(wait_until='networkidle'); pg.wait_for_function('window.__atlas && window.__atlas.items.length > 0')
    pg.wait_for_timeout(800)
    st = pg.evaluate(f"[window.__atlas.saved.has('{sel}'), window.__atlas.found.has('{sel}'), window.__atlas.selected && window.__atlas.selected.id]")
    check('saved + found persist after refresh', st[0] and st[1], str(st))
    check('share link reopens the same location', st[2] == sel, str(st[2]))
    pg.click('.tab[data-tab="progress"]'); pg.wait_for_timeout(300)
    check('progress tab shows found', 'of' in pg.inner_text('#progressLine') and pg.inner_text('#foundCount') == '1', pg.inner_text('#progressLine'))
    pg.screenshot(path=f'{SHOTS}/04_progress.png')
    pg.click('.tab[data-tab="saved"]'); pg.wait_for_timeout(300)
    check('saved tab lists it', pg.locator('#savedList .result-item').count() == 1)

    # direct share link in a new page
    pg2 = ctx.new_page(); pg2.goto(BASE + '?id=L1', wait_until='networkidle'); pg2.wait_for_timeout(1500)
    check('direct ?id= link opens detail', pg2.is_visible('#detail') and pg2.inner_text('#detailName') != '—', pg2.inner_text('#detailName'))
    pg2.close()

    # attribution + credits
    attr = pg.inner_text('.leaflet-control-attribution')
    check('attribution visible on map', 'Open GTA 6 Map' in attr and 'gtadb' in attr and 'CC BY 4.0' in attr, attr)
    r = pg.request.get(BASE + 'credits.html')
    body = r.text()
    check('credits page live', r.ok and 'CC BY 4.0' in body and 'GTAVIMap' in body and 'Changes we made' in body)

    # mobile
    mctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=3)
    mp = mctx.new_page(); merr = []; mp.on('pageerror', lambda e: merr.append(str(e)))
    mp.goto(BASE, wait_until='networkidle'); mp.wait_for_function('window.__atlas && window.__atlas.items.length > 0'); mp.wait_for_timeout(1200)
    mp.screenshot(path=f'{SHOTS}/05_mobile_map.png')
    sw = mp.evaluate('document.documentElement.scrollWidth')
    check('mobile: no horizontal overflow', sw <= 390, f'scrollWidth {sw}')
    mp.click('#panelToggle'); mp.wait_for_timeout(500)
    check('mobile: sheet opens', mp.evaluate("document.getElementById('sidebar').classList.contains('open')"))
    mp.fill('#search', 'bank'); mp.wait_for_timeout(500)
    mp.screenshot(path=f'{SHOTS}/06_mobile_sheet.png')
    mp.locator('#results .result-item').first.tap(); mp.wait_for_timeout(1200)
    check('mobile: result opens detail, sheet closes', mp.is_visible('#detail') and not mp.evaluate("document.getElementById('sidebar').classList.contains('open')"))
    mp.screenshot(path=f'{SHOTS}/07_mobile_detail.png')
    mattr = mp.locator('.leaflet-control-attribution').bounding_box()
    check('mobile: attribution on screen', mattr and mattr['y'] + mattr['height'] <= 844 and mattr['y'] > 0, str(mattr))
    check('mobile: no JS errors', not merr, '; '.join(merr[:2]))
    b.close()

passed = sum(1 for r in results if r[1]); print(f'\n{passed}/{len(results)} passed')
json.dump(results, open(f'{SHOTS}/results.json', 'w'), indent=1)
