#!/usr/bin/env python3
"""Curate data/atlas.json after build_data.py (run on every rebuild).

1. Move rows filed under the wrong collection (e.g. vehicle spawns under Standout vehicles).
2. Merge duplicate pins of the same kind that sit on the same spot.
3. Attach the confirmed in-game total to each kind where two independent sources agree,
   and never show more pins than the game has.

Totals: two independent sources must agree. Sources checked 21 Dec 2026:
 P = PowerPyx collectible guide (powerpyx.com/gta-6-collectible-guide-progress-database/)
 B = GTA Boss collectibles index (gtaboss.gg/gta-6/collectibles)
 M = the Open GTA 6 Map's own complete mapped set (an independent community count)
"""
import json, math, os, sys, collections

OUT = os.environ.get('ATLAS_OUT', os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PATH = OUT + '/data/atlas.json'

# kind key -> (confirmed total, which sources agree)
TOTALS = {
    'flamingo': (125, 'P+B'), 'card': (480, 'P+B'), 'mural': (5, 'P+B'), 'streetart': (112, 'P+B'),
    'bookswap': (7, 'P+B'), 'underwater': (33, 'P+B'), 'waink': (89, 'P+B'), 'meditation': (18, 'P+B'),
    'hoop': (100, 'P+M'), 'bridge': (202, 'P+M'), 'knife': (40, 'P+M'), 'drone': (42, 'P+M'),
    'basejump': (25, 'P+M'), 'bret': (15, 'P+M'), 'payday': (7, 'P+M'), 'bank': (22, 'P+M'),
    'stylemag': (28, 'P+B'),
}
# new kinds for rows that were filed under the wrong collection
NEW_KINDS = {
    'vehiclespawn': {'name': 'Vehicle spawns', 'colour': '#8d99ae', 'icon': '🚗', 'group': 'Collectibles'},
    'weaponspawn': {'name': 'Weapon spawns', 'colour': '#a8a29e', 'icon': '🔫', 'group': 'Collectibles'},
    'parachute': {'name': 'Parachuting spots', 'colour': '#90be6d', 'icon': '🪂', 'group': 'Activities'},
    'stylemag': {'name': 'Style magazines', 'colour': '#e5989b', 'icon': '👗', 'group': 'Collectibles'},
}
# (from kind, id prefix) -> to kind
MOVES = {
    ('flamingo', 'easter-egg'): 'easteregg',
    ('vehicle', 'vehicle-spawn'): 'vehiclespawn', ('vehicle', 'vehicle-request'): 'vehiclespawn',
    ('weapon', 'weapon-spawn'): 'weaponspawn',
    ('basejump', 'parachuting'): 'parachute',
    ('magazine', 'style-magazine'): 'stylemag', ('magazine', 'book-swap'): 'bookswap',
}
SAME_SPOT = 0.35  # map units; pins of one kind closer than this are the same item


def prefix(rid):
    return rid.rsplit('-', 1)[0]


def main():
    d = json.load(open(PATH))
    cols = d['cols']; K = d['kinds']; rows = d['rows']
    if d['meta'].get('curated'):
        print('already curated'); return
    keys = [k['key'] for k in K]
    for key, spec in NEW_KINDS.items():
        if key not in keys:
            K.append({'key': key, 'trackable': True, 'completion': key in TOTALS, **spec}); keys.append(key)
    moved = collections.Counter()
    for r in rows:
        to = MOVES.get((keys[r[1]], prefix(r[0])))
        if to:
            if to not in keys:  # target kind missing upstream; keep row where it is
                continue
            moved[(keys[r[1]], to)] += 1; r[1] = keys.index(to)
    # merge duplicates per trackable kind (keep the row with a photo, then the longer description)
    by = collections.defaultdict(list)
    for r in rows:
        by[r[1]].append(r)
    drop = set(); merged = collections.Counter()
    for ki, rs in by.items():
        if not K[ki].get('trackable') or K[ki].get('group') != 'Collectibles':
            continue  # activities (races, drone trials) legitimately share start points
        rs = sorted(rs, key=lambda r: (-r[13], -len(r[6] or ''), r[0]))
        keep = []
        for r in rs:
            if any(math.hypot(r[2] - q[2], r[3] - q[3]) < SAME_SPOT for q in keep):
                drop.add(r[0]); merged[keys[ki]] += 1
            else:
                keep.append(r)
    rows = [r for r in rows if r[0] not in drop]
    # totals: attach, and flag kinds where mapped pins still exceed the game's count
    cnt = collections.Counter(r[1] for r in rows)
    over = {}
    for i, k in enumerate(K):
        t = TOTALS.get(k['key'])
        if t:
            k['total'] = t[0]; k['totalSources'] = t[1]; k['completion'] = True
            if cnt[i] > t[0]:
                over[k['key']] = cnt[i]
    if over:
        # never claim more locations than the game has: keep the best-documented pins up to the total
        for i, k in enumerate(K):
            if k['key'] in over:
                generic = ('collectible-card', 'hidden-package', 'comics')  # older catch-all ids, usually doubles
                rs = sorted([r for r in rows if r[1] == i], key=lambda r: (prefix(r[0]) in generic, -r[13], -(r[10] == 1), -len(r[6] or ''), r[0]))
                cut = {r[0] for r in rs[k['total']:]}
                rows = [r for r in rows if r[0] not in cut]
    d['rows'] = rows
    d['meta']['count'] = len(rows)
    d['meta']['curated'] = {'moved': {f'{a}>{b}': n for (a, b), n in moved.items()}, 'merged': dict(merged),
                            'trimmedToTotal': over, 'totalsChecked': '2026-12-21'}
    d['meta']['photos'] = sum(1 for r in rows if r[13])
    json.dump(d, open(PATH, 'w'), separators=(',', ':'), ensure_ascii=False)
    print(json.dumps(d['meta']['curated'], indent=1)); print('rows', len(rows))


if __name__ == '__main__':
    main()
