import test from 'node:test';
import assert from 'node:assert/strict';
import {BoardHistory} from '../src/board-history';
import {literalNodeText, nodeMatches} from '../src/node-search';

test('literal replacement uses the visible query and never interprets patterns or replacement tokens',()=>{
  const data={uid:'a',text:'A.B A.B ['};
  assert.deepEqual(literalNodeText(data,'.','$&'),{text:'A$&B A$&B [',count:2});
  assert.deepEqual(literalNodeText(data,'[','X'),{text:'A.B A.B X',count:1});
  assert.deepEqual(literalNodeText(data,'','anything'),{text:data.text,count:0});
});

test('one occurrence in a repeated title is replaced literally', () => {
  const title = {text:'计划.计划.计划'};
  assert.deepEqual(literalNodeText(title, '计划', '$&', 1), {text:'计划.$&.计划',count:1});
  assert.deepEqual(literalNodeText(title, '计划', '', 5), {text:title.text,count:0});
});

test('each search includes current descendants and summaries and drops stale matches',()=>{
  const root={data:{uid:'r',text:'apples',generalization:{uid:'s',text:'berries'}},children:[
    {data:{uid:'x',text:'berries berries'},children:[]}
  ]};
  assert.deepEqual(nodeMatches(root,'apples').map(m=>m.data.uid),['r']);
  assert.deepEqual(nodeMatches(root,'berries').map(m=>[m.data.uid,m.count]),[['s',1],['x',2]]);
  root.children[0].data.text='renamed';
  assert.deepEqual(nodeMatches(root,'berries').map(m=>m.data.uid),['s']);
});

test('interleaved board and engine history clips redo branches and expired slots',()=>{
  const listeners=new Map<string,()=>void>();
  const command={history:['A'],activeHistoryIndex:0,originAddHistory:()=>{}};
  const engine={command,opt:{maxHistoryCount:3},on:(name:string,cb:()=>void)=>{listeners.set(name,cb);},
    emit:(name:string)=>{listeners.get(name)?.();}};
  const board=new BoardHistory(engine);
  const visits:string[]=[];
  const card=(value:string)=>({undo:()=>visits.push('undo '+value),redo:()=>visits.push('redo '+value)});
  const main=(snapshot:string)=>{
    engine.emit('beforeAddHistory');
    command.history=[...command.history.slice(0,command.activeHistoryIndex+1),snapshot].slice(-3);
    command.activeHistoryIndex=command.history.length-1;
    engine.emit('back_forward');
  };
  const move=(index:number)=>{command.activeHistoryIndex=index;engine.emit('back_forward');};
  board.record(card('A'));
  main('B');
  move(0);move(2);
  assert.deepEqual(visits,['undo A','redo A']);
  move(1);board.record(card('C')); // The skipped main edit is no longer a redo target.
  main('D'); // The initial root snapshot is evicted.
  move(0);move(2);
  assert.deepEqual(visits,['undo A','redo A','undo C','redo C']);
});
