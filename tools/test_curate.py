#!/usr/bin/env python3
"""Data checks for the curated atlas.json: counts never exceed confirmed in-game totals."""
import json, collections, sys, os
d = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'data', 'atlas.json')))
K = d['kinds']; c = collections.Counter(r[1] for r in d['rows']); bad = []
key = {k['key']: i for i, k in enumerate(K)}
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name, info); ok or bad.append(name)
check('curated', bool(d['meta'].get('curated')))
check('flamingos are 125', c[key['flamingo']] == 125, c[key['flamingo']])
check('cards are at most 480', c[key['card']] <= 480, c[key['card']])
for i, k in enumerate(K):
    if k.get('total'): check(f"{k['key']} within total", c[i] <= k['total'], f"{c[i]}/{k['total']}")
check('no vehicle spawns under standout vehicles', not any(r[0].startswith('vehicle-spawn') and r[1] == key['vehicle'] for r in d['rows']))
check('meta count matches rows', d['meta']['count'] == len(d['rows']))
sys.exit(1 if bad else 0)
