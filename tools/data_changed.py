"""Print CHANGED and a one-line summary if two atlas.json files differ in anything other than the build time."""
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:3])
for d in (a, b): d['meta'].pop('built', None)
if a == b:
    print('SAME')
else:
    print('CHANGED')
    print(f"{a['meta']['count']} -> {b['meta']['count']} markers; sources " + ', '.join(f"{s['key']} {s['commit'][:7]}" for s in b['meta']['sources']))
