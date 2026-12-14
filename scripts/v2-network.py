"""Keep V1 positions and per-paper disclosure provenance for V2 filters."""
import sys
slug=sys.argv[1] if len(sys.argv)>1 else 'e-cigs'
import re
if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug):
    raise ValueError('Invalid collection slug')
suffix='' if slug=='e-cigs' else '-'+slug
import csv, json
csv.field_size_limit(10000000)
from pathlib import Path
public=Path(__file__).resolve().parents[1]/'public'
locations={}
for part in (() if suffix else ('core','extended')):
    # Extended positions use a much smaller coordinate range than the core.
    scale=140 if part=='extended' else 1
    for node in json.loads((public/f'coi-graph-{part}.json').read_text())['nodes']:
        locations[node['label'],node['name']]=[node['x']*scale,node['y']*scale]
points={}
teams={}
citations={}
with (public/f'data-with-xy-{slug}.csv').open() as f:
    for row in csv.DictReader(f):
        pmid=row['pmid']
        citations[pmid]=list(dict.fromkeys(n.strip() for n in row['cited_by_pmids'].split(';') if n.strip().isdigit() and n.strip()!=pmid))
        team={}
        for author in json.loads(row['authors_detail'] or '[]') or []:
            name=author['name'].strip()
            if not name: continue
            team.setdefault(name, set()).update(o.strip() for text in author.get('coi') or [] for o in text.split(';') if o.strip())
        if not team:
            team={a.strip():set() for a in row['authors'].split(';') if a.strip()}
        teams[pmid]=[[a,sorted(orgs)] for a,orgs in team.items()]
        for kind,name in [('Paper',pmid)]+[('Author',a) for a in team]+[('Org',o) for orgs in team.values() for o in orgs]:
            if suffix: continue
            points[kind[0]+':'+name]=locations.get((kind,name))
print(len(teams),len(points),sum(not p for p in points.values()))
(public/f'v2-network{suffix}.json').write_text(json.dumps(dict(points=points,teams=teams,citations=citations),separators=(',',':')))
