#!/usr/bin/env python3
"""Merge licensed sources into one compact dataset for the BOLDSPAWN Leonida Atlas.
Sources (all CC BY 4.0): Open GTA 6 Map (fbritoferreira), GTA VI Landmarks Data (gtadb.org),
GTA6Help own rows only (source == 'gta6help'). GTAVIMap rows are excluded (separate terms).
No images are included from any source."""
import json, csv, re, sys, math, subprocess, datetime
import os
U=os.environ.get('ATLAS_UPSTREAM','/home/claude/upstream')
OUT=os.environ.get('ATLAS_OUT','/home/claude/atlas')
def sha(p): return subprocess.check_output(['git','-C',p,'log','-1','--format=%H|%cI']).decode().strip().split('|')
L=json.load(open(f'{U}/gta6/public/data/locations.json'))
P=json.load(open(f'{U}/gta6/public/data/places.json'))
C=json.load(open(f'{U}/gta6/public/data/categories.json'))
G=json.load(open(f'{U}/gtadb.org/map/data/6/landmarks.json'))
H=[r for r in csv.DictReader(open(f'{U}/gta6-leonida-data/data/map/places.csv')) if r['source']=='gta6help']

norm=lambda s: re.sub(r'[^a-z0-9]+',' ',(s or '').lower()).strip()
def words(*s):
    return {w.rstrip('s') for w in norm(' '.join(x for x in s if x)).split() if len(w)>2 and w not in('the','and')}
kinds={k['key']:k for k in C['kinds']}
# extra kinds for added sources
extra=[
 {'key':'landmark','name':'Landmarks with real-world counterparts','colour':'#5fb3b3','icon':'🏛','group':'Landmarks'},
 {'key':'landmark-named','name':'Named buildings','colour':'#7d93a8','icon':'🏢','group':'Landmarks'},
 {'key':'landmark-unnamed','name':'Unnamed mapped buildings','colour':'#55616b','icon':'▫','group':'Landmarks'},
 {'key':'carmeet','name':'Car meets','colour':'#ff9f1c','icon':'🚘','group':'Activities'},
]
for e in extra: kinds[e['key']]=e
groups=C['groups'][:]; groups.insert(groups.index('Places')+1,'Landmarks')

items=[]
# ---- Open GTA 6 Map: locations + merged places (port of src/merge.ts)
byName={}; byKind={}
for l in L:
    byName.setdefault(norm(l['name']),[]).append(l); byKind.setdefault(l['kind'],[]).append(l)
out={l['id']:dict(l) for l in L}; keptP=[]; folded=0
for p in P:
    d=lambda l: math.hypot(l['x']-p['x'],l['y']-p['y'])
    twin=None
    if p.get('same_as'): twin=next((l for l in L if l['id']==p['same_as']),None)
    if not twin:
        c=sorted([l for l in byName.get(norm(p['name']),[]) if d(l)<1],key=d); twin=c[0] if c else None
    if not twin: twin=next((l for l in byKind.get(p['kind'],[]) if d(l)<0.05),None)
    if not twin:
        pw=words(p['name'],p.get('service'))
        c=sorted([l for l in byKind.get(p['kind'],[]) if d(l)<0.5 and words(l['name'],l.get('type'))&pw],key=d); twin=c[0] if c else None
    if twin:
        o=out[twin['id']]; o['area']=p.get('area') or o.get('area'); o['real_life']=o.get('real_life') or p.get('real_life'); o['_gtadb']=p['id']; folded+=1
    else: keptP.append(p)
def status_of(x):
    c=x.get('confidence')
    return {'press':'press','unverified':'unverified'}.get(c,'community')
for o in list(out.values())+keptP:
    items.append(dict(id=o['id'],k=o['kind'],x=round(o['x'],2),y=round(o['y'],2),n=o['name'],t=o.get('type') or kinds.get(o['kind'],{}).get('name',''),
        d=o.get('description',''),a=o.get('area') or '',r=o.get('real_life') or '',s='openmap',v=status_of(o),
        e=1 if o.get('edition')=='ultimate' else 0, u=(o.get('source_urls') or [None])[0] or ''))
openmap_ids={i['id'] for i in items}; gtadb_in_openmap={p['id'] for p in P}|{o.get('_gtadb') for o in out.values() if o.get('_gtadb')}

# ---- GTADB landmarks not already in Open GTA 6 Map
tagmap=[('hotel','hotel'),('transportation','transport'),('government','civic'),('public','civic'),('utilities','civic'),
 ('leisure','leisure'),('events','leisure'),('natural','nature'),('restaurant','food'),('food','food'),('#food','food'),
 ('#fastfood','food'),('#bar','food'),('#streetfood','food'),('retail','shop'),('clothes','shop'),('#convenience','shop')]
gskip=0; gadd=0; gdup=0
om_by_name={}
for i in items: om_by_name.setdefault(norm(i['n']),[]).append(i)
for gid,v in G.items():
    if gid in gtadb_in_openmap or len(v[1])!=2: gskip+=1; continue
    name,(gx,gy),_,real,_,_,tags=v[:7]
    x=gx/32+512; y=512-gy/32
    parts=[s.strip() for s in (name or '').split(',')]
    nm=parts[0] if parts and parts[0] and not re.match(r'^\?+(\s*\([NSEW]\))?$',parts[0]) else ''
    area=', '.join(parts[1:])
    if real: k='landmark'
    elif nm: k='landmark-named'
    else: k='landmark-unnamed'
    t=next((kinds[b]['name'] for a,b in tagmap if a in tags),'Building')
    if not nm: nm='Unnamed building'+(f' · {parts[1]}' if len(parts)>1 and parts[1] else '')
    st='unverified' if 'unconfirmed' in tags else 'community'
    if nm!='Unnamed building' and not nm.startswith('Unnamed building') and any(math.hypot(o['x']-x,o['y']-y)<2 for o in om_by_name.get(norm(nm),[])):
        gdup+=1; continue
    items.append(dict(id=gid,k=k,x=round(x,2),y=round(y,2),n=nm,t=t,d='',a=area,r=real or '',s='gtadb',v=st,e=0,u=''))
    gadd+=1

# ---- GTA6Help own rows, skip those already on Open GTA 6 Map
hmap={'unique-weapons':'weapon','rare-animals':'hunting','easter-eggs':'easteregg','standout-vehicles':'vehicle','car-meets':'carmeet'}
hadd=0; hdup=0
for r in H:
    x=float(r['x'])/32+512; y=512-float(r['y'])/32
    k=hmap.get(r['category'],'shop')
    if any(norm(i['n'])==norm(r['name']) and math.hypot(i['x']-x,i['y']-y)<4 for i in items if i['s']=='openmap'): hdup+=1; continue
    st='approx-screenshot' if r['verification']=='screenshot_derived' else 'approx-description'
    items.append(dict(id='h-'+re.sub(r'[^a-z0-9]+','-',r['key'].lower()).strip('-'),k=k,x=round(x,2),y=round(y,2),n=r['name'],
        t=r['categoryName'],d=r['note'],a=r['area'],r=r['realPlace'],s='gta6help',v=st,e=0,u=r['mapUrl']))
    hadd+=1

ids=[i['id'] for i in items]; assert len(ids)==len(set(ids)),'dup ids'
used=sorted({i['k'] for i in items},key=lambda k:(groups.index(kinds[k]['group']),kinds[k]['name']))
kidx={k:n for n,k in enumerate(used)}
srcs={'openmap':0,'gtadb':1,'gta6help':2}
stat=['community','press','unverified','approx-screenshot','approx-description']
PH=set(f[:-5] for f in os.listdir(OUT+'/photos')) if os.path.isdir(OUT+'/photos') else set()
def geo(i):
    g=G.get(i['id'])
    if g and len(g)>4 and g[4] and len(g[4])==2 and all(isinstance(v,(int,float)) for v in g[4]): return [round(g[4][0],6),round(g[4][1],6)]
    p=next((p for p in P if p['id']==i['id'] and p.get('real_life_lat')),None) if i['s']=='openmap' else None
    return [p['real_life_lat'],p['real_life_lng']] if p else ''
rows=[[i['id'],kidx[i['k']],i['x'],i['y'],i['n'],i['t'],i['d'],i['a'],i['r'],srcs[i['s']],stat.index(i['v']),i['e'],i['u'],1 if i['id'] in PH else 0,geo(i)] for i in items]
meta_photos=sum(1 for r in rows if r[13])
om=sha(f'{U}/gta6'); gd=sha(f'{U}/gtadb.org'); gh=sha(f'{U}/gta6-leonida-data')
meta={'built':datetime.datetime.now(datetime.UTC).strftime('%Y-%m-%dT%H:%MZ'),'count':len(rows),
 'sources':[
  {'key':'openmap','name':'Open GTA 6 Map (fbritoferreira)','url':'https://github.com/fbritoferreira/gta6','commit':om[0],'date':om[1],'licence':'CC BY 4.0','count':sum(1 for i in items if i['s']=='openmap')},
  {'key':'gtadb','name':'GTA VI Landmarks Data (gtadb.org)','url':'https://map.gtadb.org','repo':'https://github.com/rolux/gtadb.org','commit':gd[0],'date':gd[1],'licence':'CC BY 4.0','count':gadd},
  {'key':'gta6help','name':'GTA6Help map data (own rows only)','url':'https://gta6help.com/map/data/','repo':'https://github.com/clientswebynite-blip/gta6-leonida-data','commit':gh[0],'date':gh[1],'licence':'CC BY 4.0','count':hadd}],
 'status':stat,'photos':0}
kout=[{'key':k,'name':kinds[k]['name'],'colour':kinds[k]['colour'],'icon':kinds[k].get('icon',''),'group':kinds[k]['group'],
       'trackable':bool(kinds[k].get('pinnable')),'completion':bool(kinds[k].get('completion'))} for k in used]
meta['photos']=meta_photos
json.dump({'meta':meta,'groups':groups,'kinds':kout,'cols':['id','kind','x','y','name','type','desc','area','real','src','status','ultimate','ref','photo','geo'],'rows':rows},
          open(OUT+'/data/atlas.json','w'),separators=(',',':'),ensure_ascii=False)
print(json.dumps(meta,indent=1)); print('folded places',folded,'openmap places kept',len(keptP),'gtadb skipped',gskip,'gtadb name-dup',gdup,'gta6help dup',hdup)

# ---- Neighbourhood labels: median position of markers tagged with each area (approximate)
import statistics as _st, collections as _c
_major={l['name'] for l in json.load(open(f'{U}/gta6/public/data/labels.json'))}
_street=re.compile(r"(\b(St|Ave|Blvd|Dr|Rd|Ln|Ct|Court|Cir|Hwy|Pkwy|Cswy|Route|Level|Way|Pl)\b|^(I|US|SR|CR)-|&|\d)", re.I)
_venue=re.compile(r"(Mall|Minimall|Market|Auctions|Center|Resort|Cabins|Camp|Raceway|Retreat|Plaza|Prison|Links)", re.I)
_skip={'Leonida','Vice Decor District','Vinewood Beach'}
_pts=_c.defaultdict(list)
for i in items:
    parts=[p.strip() for p in (i['a'] or '').split(',') if p.strip()]
    if not parts: continue
    n=parts[0]
    if n in _major or n in _skip or n.startswith('?') or 'County' in n or _street.search(n) or _venue.search(n): continue
    _pts[n].append((i['x'],i['y']))
areas=[]
for n,p in _pts.items():
    if len(p)<3: continue
    mx=_st.median(x for x,_ in p); my=_st.median(y for _,y in p)
    spread=_st.median(((x-mx)**2+(y-my)**2)**.5 for x,y in p)
    if spread>20: continue
    areas.append({'name':n,'x':round(mx,1),'y':round(my,1),'n':len(p)})
areas.sort(key=lambda a:-a['n'])
json.dump(areas,open(OUT+'/data/areas.json','w'),separators=(',',':'),ensure_ascii=False)
print('area labels',len(areas),[a['name'] for a in areas])
