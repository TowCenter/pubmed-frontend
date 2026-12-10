import {packNodes} from './packNodes.js';
import {connectionRadius,overviewRadius} from './overview.js';

// Attach only to papers already admitted by the network filters. A shared
// document has one position and one edge per distinct, visible PMID.
export function attachPolicy(sample, nodes, links, lookup, focused, legend) {
  const peers = new Map(), papers = [], documents = [];
  const connect = (id, other) => {
    if (!peers.has(id)) peers.set(id, new Set());
    peers.get(id).add(other);
  };
  for (const {pmid} of sample.papers) {
    const paper = lookup.get('p:' + pmid);
    if (paper) papers.push(paper);
  }
  const anchors = new Map();
  for (const doc of sample.documents) {
    const cited = [...new Set(doc.pmids)].map(id=>lookup.get('p:'+id)).filter(Boolean);
    const id = 'policy:' + doc.id;
    if (!cited.length || lookup.has(id)) continue;
    const anchor = cited[0];
    const i = anchors.get(anchor) || 0;
    anchors.set(anchor,i+1);
    const angle = i*2.39996323;
    const distance = (focused?10:4)*(Math.sqrt(anchor.degree+1)+Math.sqrt(i+1));
    const node = {id, label:'Policy', name:doc.title || doc.source, title:doc.title,
      record:doc, degree:cited.length, slot:nodes.length,
      step:Math.min(...cited.map(p=>p.step??0))+1,
      x:anchor.x+Math.cos(angle)*distance,y:anchor.y+Math.sin(angle)*distance};
    nodes.push(node);
    documents.push(node);
    lookup.set(id,node);
    for (const paper of cited) {
      links.push({source:paper.id,target:id,rel:'CITED_BY_POLICY'});
      connect(paper.id,id);
      connect(id,paper.id);
    }
  }
  for(const paper of papers)paper.degree+=peers.get(paper.id)?.size||0;
  if(documents.length && nodes.length<4000){
    const radius=focused?connectionRadius:overviewRadius;
    const visible=nodes.filter(n=>legend?.show?.[n.label]!==false);
    for(const node of visible)node.layoutRadius=radius(node)*(legend?.sizes?.[node.label]??1);
    packNodes(visible,focused,visible.find(n=>n.step===0));
  }
  return {peers,papers,documents};
}
