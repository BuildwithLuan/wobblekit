import test from 'node:test';
import assert from 'node:assert/strict';
import { identifyPeople } from '../src/core/identity.js';
import { simulateLeave, extractDecisions } from '../src/core/blackbox.js';
test('duplicate names stay separate, renamed accounts stay together across comments', () => {
  const rows = identifyPeople(['a','b','a'].map((id,n)=>({
    key:'P-'+n, assignee:n===2?'New':'Kim', assigneeAccountId:id,
    comments:[{author:'Old',authorAccountId:'a'}],
  })));
  assert.equal(rows[0].assignee, rows[2].assignee);
  assert.equal(rows[0].assignee, rows[1].comments[0].author);
  assert.notEqual(rows[0].assignee,rows[1].assignee);
  assert.deepEqual(simulateLeave(rows,rows[1].assignee).myOpenIssues.map(i=>i.key),['P-1']);
});
test('shared workload alone stays below high and duration changes priority',()=>{
  const rows=Array.from({length:9},(_,n)=>({key:'P-'+n,assignee:n?'Ann':'Bob',components:['web']}));
  assert.equal(simulateLeave(rows,'Ann','2026-01-01','2026-01-01').risk,'low');
  assert.equal(simulateLeave(rows,'Ann','2026-01-01','2026-01-30').risk,'high');
  rows[8].duedate='2026-01-15';
  assert.equal(simulateLeave(rows,'Ann','2026-01-01','2026-01-30').handover[0].key,'P-8');
});
test('technical consensus and social plans',()=>{
  for(const [text,expected] of [
    ['Team consensus: ship the REST API first, GraphQL later.',1],
    ['Redis로 가기로 했습니다.',1],
    ['Going forward we will use feature flags for every rollout.',1],
    ['We decided to grab lunch at noon.',0],
    ['I agreed to the meeting time on Friday afternoon.',0],
  ]) assert.equal(extractDecisions({comments:[{text}]}).length,expected,text);
});

import { demoPlan } from '../src/core/demo.js';
import { decisionGuard } from '../src/core/blackbox.js';
test('demo skips existing examples and exercises Decision Guard',()=>{
  const rows=demoPlan('DEMO','1',[]);
  assert.equal(rows.length,3);
  const existing=rows.map(fields=>({fields}));
  assert.equal(demoPlan('DEMO','1',existing).length,0);
  assert.deepEqual(demoPlan('DEMO','1',existing.slice(1)),[rows[0]]);
  const decisions=extractDecisions({key:'DEMO-1',description:rows[0].description.content[0].content[0].text});
  assert.equal(decisionGuard({key:'DEMO-2',summary:rows[1].summary},decisions).length,1);
});
