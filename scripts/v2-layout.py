"""Run from repo root with python3 scripts/v2-layout.py (igraph 1.0, numpy, scipy)."""
import sys
slug=sys.argv[1] if len(sys.argv)>1 else 'e-cigs'
import re
if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug):
    raise ValueError('Invalid collection slug')
suffix='' if slug=='e-cigs' else '-'+slug
import json, random, subprocess
import igraph as ig
import numpy as np
from scipy.sparse import csr_matrix

data=json.loads(subprocess.check_output(['node','scripts/v2-layout-data.mjs',slug]))
ids=data['ids']
edges=np.array(data['edges'])
g=ig.Graph(len(ids),data['edges'],directed=False)
rng=np.random.default_rng(42)
ig.set_random_number_generator(random.Random(42))
# Diffuse a reproducible random start across actual neighbors before applying springs.
adj=csr_matrix((np.ones(len(edges)),edges.T),shape=(len(ids),len(ids)))
adj=adj+adj.T
transition=adj.multiply(1/np.maximum(1,adj.sum(axis=1))).tocsr()
xy=rng.normal(size=(len(ids),2))
for _ in range(24):
    xy=(xy+transition@xy)/2
    xy=(xy-xy.mean(axis=0))/xy.std(axis=0)
xy=xy*65+rng.normal(size=xy.shape)
print(len(ids),len(edges), 'starting force layout',flush=True)
xy=np.array(g.layout_fruchterman_reingold(seed=xy.tolist(),niter=32 if len(ids)>300000 else 180,start_temp=2.5,grid='grid').coords)
assert np.isfinite(xy).all()
# Compress the distant tail smoothly without introducing a hard boundary.
xy-=np.median(xy,axis=0)
radius=np.linalg.norm(xy,axis=1,keepdims=True)
xy*=np.arcsinh(radius/2)/np.maximum(radius,1e-12)*400
def distances(pairs):
    return np.linalg.norm(xy[pairs[:,0]]-xy[pairs[:,1]],axis=1)
linked=distances(edges)
shuffled=distances(np.column_stack([edges[:,0],rng.permutation(edges[:,1])]))
print('Median edge vs shuffled endpoints', np.median(linked),np.median(shuffled),'bounds',xy.min(0),xy.max(0),flush=True)
assert np.median(linked)<np.median(shuffled)

with open(f'public/v2-layout{suffix}.json','w') as out:
    json.dump(dict(zip(ids,xy.round(3).tolist())),out,separators=(',',':'))
