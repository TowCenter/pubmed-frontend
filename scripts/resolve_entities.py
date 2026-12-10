"""Build provisional identities across both collections without altering source records."""
import csv, json, re, unicodedata, hashlib
from collections import defaultdict, Counter
from itertools import combinations
from pathlib import Path

root=Path(__file__).resolve().parents[1]
public=root/'public'
papers=defaultdict(set)
orgs=defaultdict(lambda:defaultdict(set))
graph={'Author':set(),'Org':set()}
for part in ('core','extended'):
    g=json.loads((public/f'coi-graph-{part}.json').read_text())
    for node in g['nodes']:
        if node['label'] in graph:
            graph[node['label']].add(node['name'])
            if node['label']=='Org': orgs[node['name']]['disclosure']
    for edge in g['links']:
        if edge['rel']=='AUTHORED': papers[edge['source'][2:]].add(edge['target'][2:])
    del g
inst=re.compile(r'\b(univers\w+|hospital\w*|institut\w*|college|academy|polytechnic|foundation|inc|ltd|gmbh|llc|corporation|centre|center|school|clinic|laborator\w+|facult\w+|medical system|health system)\b',re.I)
unparsed=Counter()
affiliation_log=[]
def parts(s):
    return [x.strip() for x in s.split(';') if x.strip()]
for path in sorted(public.glob('data-with-xy-*.csv')):
    with path.open(encoding='utf-8-sig',newline='') as f:
        for r in csv.DictReader(f):
            pid=r['pmid']
            if not pid: continue
            for a in json.loads(r['authors_detail'] or '[]') or []:
                if a.get('name'): papers[pid].add(a['name'].strip())
            for col,role in [('coi_org','disclosure'),('funding','funding')]:
                for name in parts(r[col]): orgs[name][role].add(pid)
            for addr in parts(r['affiliations']):
                found=[]
                for fragment in addr.split(','):
                    fragment=re.sub(r'^\s*\d+\s*','',fragment.strip()).strip(' .')
                    if '@' not in fragment and 5<=len(fragment)<=150 and inst.search(fragment):
                        orgs[fragment]['affiliation'].add(pid)
                        found.append(fragment)
                if not found: unparsed[pid]+=1
                affiliation_log.append([pid,addr,found])

def norm(s):
    return ' '.join(re.findall(r'[^\W_]+',unicodedata.normalize('NFKC',s).casefold().replace('’',"'").replace('.','')))
def tokens(s):
    return norm(''.join(c for c in unicodedata.normalize('NFKD',s) if not unicodedata.combining(c))).split()
ap=defaultdict(set)
for pid,team in papers.items():
    for name in team: ap[name].add(pid)
for name in graph['Author']: ap[name]
blocks=defaultdict(list)
for name in ap:
    t=tokens(name)
    if len(t)>=2: blocks[t[-1],t[0][0]].append(name)
groups=[]; review=[]; edges=defaultdict(dict)
def add(label,names,reason,evidence=None):
    names=sorted(names)
    def rank(n):
        count=len(ap[n]) if label=='Author' else len(orgs[n].get('disclosure',set()))
        return (n in graph[label],count,len(n),n)
    canonical=max(names,key=rank)
    key=hashlib.sha256(json.dumps([label,names]).encode()).hexdigest()[:18]
    groups.append(dict(id='merge:er-'+key,label=label,name=canonical,memberNames=names,
                       members=[('a:' if label=='Author' else 'o:')+n for n in names],
                       reason=reason,evidence=evidence or []))
def team_for(name):
    return {a for p in ap[name] if len(papers[p])<=30 for a in papers[p] if a!=name and len(ap[a])<=30}
blocked=0
for block in blocks.values():
    if len(block)<2: continue
    ts={n:tokens(n) for n in block}
    teams={n:team_for(n) for n in block}
    for a,b in combinations(sorted(block),2):
        x,y=ts[a],ts[b]
        if x[0]!=y[0] and min(len(x[0]),len(y[0]))>1: continue
        if any(u!=v and (min(len(u),len(v))>1 or u[0]!=v[0]) for u,v in zip(x[1:-1],y[1:-1])): continue
        if ap[a]&ap[b]:
            blocked+=1
            continue
        common=teams[a]&teams[b]
        if not common and x!=y: continue
        evidence=sorted(common,key=lambda n:(len(ap[n]),n))
        full=x[0]==y[0] and len(x[0])>1 and len(x[-1])>1
        supported=all(all(len(papers[p])<=30 and bool(papers[p]&common) for p in ap[n]) for n in (a,b))
        if full and len(common)>=3 and supported and a in graph['Author'] and b in graph['Author']:
            edges[a][b]=edges[b][a]=evidence
        else:
            review.append(['Author',a,b,'Shared coauthors' if common else 'Spelling only',len(common),evidence[:5]])
seen=set()
for a in sorted(edges):
    if a in seen: continue
    component={a};todo=[a]
    while todo:
        for b in edges[todo.pop()]:
            if b not in component: component.add(b);todo.append(b)
    seen.update(component)
    if all(len(edges[n])==len(component)-1 for n in component):
        add('Author',component,'Compatible full names, every paper supported, ≥3 shared coauthors per pair',
            [[x,y,len(edges[x][y]),edges[x][y][:5]] for x,y in combinations(sorted(component),2)])
    else:
        for x,y in combinations(sorted(component),2):
            if y in edges[x]:review.append(['Author',x,y,'Conflicting name variants',len(edges[x][y]),edges[x][y][:5]])
# Only typography equivalences are eligible for the graph. Legal suffixes and
# acronyms are candidate evidence, never proof of a common legal entity.
buckets=defaultdict(list); loose=defaultdict(list)
for name in orgs:
    k=norm(name)
    if len(k)>=5: buckets[k].append(name)
    if not (orgs[name].get('funding') or name in graph['Org']): continue
    stem=re.sub(r' (incorporated|inc|limited|ltd|llc|plc|corp|corporation|gmbh|company|companies|co)$','',k)
    if len(stem)>=3 or (len(stem)==2 and any(c.isdigit() for c in stem)):
        loose[stem].append(name)
for k,names in buckets.items():
    if len(names)>1:
        add('Org',names,'Case, spacing or punctuation only')
for name in sorted(graph['Org']):
    for abbr in re.findall(r'[(]([A-Z][A-Z0-9-]{2,10})[)]',name):
        if abbr in graph['Org']:
            review.append(['Org',abbr,name,'Explicit acronym, check for competing expansions',0,[]])
for names in loose.values():
    for a,b in combinations(sorted(names),2):
        if norm(a)!=norm(b):review.append(['Org',a,b,'Legal suffix differs',0,[]])
groups.sort(key=lambda g:(g['label'],g['name']))
review.sort(key=lambda r:(-r[4],r[0],r[1],r[2]))
assert all(not ap[a]&ap[b] for g in groups if g['label']=='Author' for a,b in combinations(g['memberNames'],2))
assert len({m for g in groups for m in g['members']})==sum(len(g['members']) for g in groups)
canonical={(g['label'],n):g['name'] for g in groups for n in g['memberNames']}
def records():
    for n,p in sorted(ap.items()):yield ['Author',n,canonical.get(('Author',n),n),len(p),sorted(p)[:3]]
    for n,roles in sorted(orgs.items()):
        for role,p in sorted(roles.items()):yield [role,n,canonical.get(('Org',n),n),len(p),sorted(p)[:3]]
stats=dict(papers=len(papers),authors=len(ap),graphAuthors=len(graph['Author']),graphOrgs=len(graph['Org']),
           roles=dict(Counter(role for roles in orgs.values() for role in roles)),unparsed=sum(unparsed.values()),
           groups=dict(Counter(g['label'] for g in groups)),review=dict(Counter(r[0] for r in review)),blocked=blocked)
print(stats,flush=True)
(public/'entity-resolution.json').write_text(json.dumps(dict(stats=stats,groups=groups,review=review),ensure_ascii=False))
(public/'entity-index.json').write_text(json.dumps(list(records()),ensure_ascii=False))
preview=[]
for g in groups:
    names=[n for n in g['memberNames'] if n in graph[g['label']]]
    if len(names)>=2:
        preview.append(dict(g,memberNames=names,members=[('a:' if g['label']=='Author' else 'o:')+n for n in names]))
# Extend existing groups using direct evidence only. Prioritize shared coauthors.
# Distinct graph nodes can never be assigned to two groups or bridge A-B-C.
for label in ('Author','Org'):
    base = {n:g for g in preview if g['label']==label for n in g['memberNames']}
    def original(n):
        return base[n]['memberNames'] if n in base else [n]
    def representative(n):
        return base[n]['name'] if n in base else n
    pairs = {}
    for kind,a,b,reason,count,evidence in review:
        if kind!=label or a not in graph[label] or b not in graph[label]: continue
        x,y=sorted((representative(a),representative(b)))
        if x!=y: pairs.setdefault((x,y),(reason,count))
    partitions={}
    for x,y in pairs:
        left,right=partitions.get(x,{x}),partitions.get(y,{y})
        if left==right: continue
        if any(tuple(sorted((a,b))) not in pairs for a in left for b in right): continue
        if label=='Author' and any(ap[i]&ap[j] for a in left for b in right for i in original(a) for j in original(b)): continue
        joined=left|right
        for n in joined: partitions[n]=joined
    replaced=set()
    for names in sorted(set(tuple(sorted(part)) for part in partitions.values())):
        members=sorted(n for x in names for n in original(x))
        prior=sorted({base[n]['id'] for n in members if n in base})
        replaced.update(prior)
        reasons=[pairs[p] for p in combinations(names,2)]
        message='Possible match · '+', '.join(sorted({r for r,c in reasons}))
        if len(reasons)==1 and reasons[0][1]: message+=' ('+str(reasons[0][1])+')'
        add(label,members,message)
        preview.append(dict(groups[-1],provisional=True,priorIds=prior))
    preview=[g for g in preview if g['id'] not in replaced]
assert len({m for g in preview for m in g['members']})==sum(len(g['members']) for g in preview)
assert all(not ap[a]&ap[b] for g in preview if g['label']=='Author' for a,b in combinations(g['memberNames'],2))
print('Provisional',Counter(g['label'] for g in preview if g.get('provisional')))
(public/'entity-groups.json').write_text(json.dumps(preview,ensure_ascii=False))
print('Preview',Counter(g['label'] for g in preview),Counter(g['label'] for g in preview for n in g['members'][1:]))
# Raw affiliations can contain contact details. Keep lineage outside the public bundle.
(root/'data').mkdir(exist_ok=True)
(root/'data'/'affiliation-lineage.json').write_text(json.dumps(affiliation_log,ensure_ascii=False))

# Preserve the actual author–paper–disclosure triples rather than inferring them
# from graph edges, which aggregate relationships across papers.
members={node for group in preview for node in group['members']}
disclosures=defaultdict(set)
for path in sorted(public.glob('data-with-xy-*.csv')):
    with path.open(encoding='utf-8-sig',newline='') as f:
        for r in csv.DictReader(f):
            for author in json.loads(r['authors_detail'] or '[]') or []:
                name=author.get('name')
                if not name: continue
                for raw in author.get('coi') or []:
                    if not raw: continue
                    for org in parts(raw):
                        for node in ('a:'+name,'o:'+org):
                            if node in members: disclosures[node].add((r['pmid'],name,raw))
(public/'entity-disclosures.json').write_text(json.dumps({k:sorted(v) for k,v in disclosures.items()},ensure_ascii=False))
print('Disclosure records',len(disclosures),sum(map(len,disclosures.values())))
