import test from 'node:test';
import assert from 'node:assert/strict';
import {journalIndex, journalSelection, restrictPapers} from '../src/v2/journals.js';

test('journal filter combines titles and intersects other paper filters', () => {
  const papers = ['Thorax', 'BMJ', ' thorax ', 'BMJ Open', null].map((journal,i)=>({journal,pmid:String(i)}));
  const index = journalIndex(papers);
  assert.deepEqual(index.items,['Thorax','BMJ','BMJ Open']);
  assert.equal(index.counts.get('Thorax'),'2');
  const selected = journalSelection(index,['Thorax','BMJ']);
  assert.deepEqual(selected,new Set(['0','1','2']));
  const hits = new Set(['2','3']);
  assert.deepEqual(restrictPapers(selected,hits),new Set(['2']));
  assert.equal(restrictPapers(journalSelection(index,[]),hits),hits);
  assert.equal(restrictPapers(selected,null),selected);
  assert.equal(restrictPapers(selected,new Set()).size,0);
});

test('mean citedness keeps recorded zeros, omits missing scores and retains journal drilldown', async () => {
  const {rankJournals} = await import('../src/v2/journals.js');
  const papers=[{i:1,bits:0}];
  const names=['A & A case reports','3 BIOTECH','Unknown journal'];
  const groups=new Map(names.map(journal=>[journal,{journal,papers}]));
  const options={metric:'meanCitedness',term:'',page:0,size:8};
  assert.deepEqual(rankJournals(groups,options).rows.map(r=>r.journal),[names[1],names[0]]);
  assert.deepEqual(rankJournals(groups,{...options,journal:names[0]}).rows,papers);
});
