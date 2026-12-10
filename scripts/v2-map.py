"""Build the standalone E-Cigs map from V1's PubMed export."""
import sys
slug=sys.argv[1] if len(sys.argv)>1 else 'e-cigs'
import re
if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug):
    raise ValueError('Invalid collection slug')
suffix='' if slug=='e-cigs' else '-'+slug
from pathlib import Path
import csv, json, math, statistics
csv.field_size_limit(10000000)
root = Path(__file__).resolve().parents[1]
with (root/f'public/data-with-xy-{slug}.csv').open() as f:
    rows = list(csv.DictReader(f))
assert len(rows) == len({r['pmid'] for r in rows})
def names(value):
    return list(dict.fromkeys(x.strip() for x in value.split(';') if x.strip()))

def byline(row):
    authors = json.loads(row['authors_detail'] or '[]') or []
    return list(dict.fromkeys(a['name'].strip() for a in authors if a['name'].strip())) or names(row['authors'])

# Assign nearby free sites on a triangular lattice. Prioritize the most
# contested locations first to avoid pushing their papers to distant sites.
from collections import Counter
step = .44 if slug=="creatine" and len(rows)>40000 else .91
dy = step * math.sqrt(3)/2
def cell(r):
    j=round(float(r['y'])/dy)
    return round(float(r['x'])/step-(j%2)/2), j
density=Counter(cell(r) for r in rows)
occupied=set()
distances=[]
points=[]
for r in sorted(rows,key=lambda r:(-density[cell(r)],r['pmid'])):
    x,y=float(r['x']),float(r['y'])
    a,b=cell(r)
    radius=1
    while True:
        candidates=[]
        for j in range(b-radius,b+radius+1):
            for i in range(a-radius,a+radius+1):
                if (i,j) in occupied: continue
                u,v=step*(i+(j%2)/2),dy*j
                candidates.append((math.hypot(x-u,y-v),i,j,u,v))
        if candidates and min(candidates)[0] <= (radius+.5)*dy: break
        radius+=1
    d,i,j,u,v=min(candidates)
    occupied.add((i,j))
    distances.append(d)
    points.append(dict(pmid=r['pmid'],title=r['title'],year=r['date'][:4],journal=r['journal'],
                       hasAbstract=bool(r['abstract'].strip()),terms=names(r['keywords'])[:4],authors=byline(r),orgs=names(r['coi_org']),disclosure=r['coi'],
                       x=round(u,4),y=round(v,4)))
print(len(points),'offset median, p95, max',statistics.median(distances),sorted(distances)[int(.95*len(points))],max(distances))
(root/f'public/v2-{slug}.json').write_text(json.dumps(points,ensure_ascii=False,separators=(',',':')))
