import assert from 'node:assert/strict';
import test from 'node:test';
import {branchExportDocument} from '../src/export-scope';
import {exportFile} from '../src/formats';

test('focused export keeps collapsed descendants and internal associations, omits board and out-of-scope data', async () => {
  const map = {
    layout:'logicalStructure', view:{x:7}, theme:{config:{private:'hidden'}}, mwFreeTrees:[{text:'hidden'}],
    root:{
      data:{
        uid:'focus', text:'Current', expand:false, imgMap:{secret:'hidden'}, nodeLink:'hidden',
        associativeLineTargets:['hidden','internal'],
        associativeLineText:{hidden:'hidden-label',internal:'public'},
        associativeLineStyle:{hidden:{color:'hidden-style'},internal:{color:'blue'}},
        associativeLinePoint:[{x:1},{x:2}], associativeLineTargetControlOffsets:[{y:3},{y:4}],
      },
      children:[{data:{uid:'internal', text:'Child',nodeLink:'focus'}}],
    },
  };
  const before = structuredClone(map);
  const doc = branchExportDocument(map,'focus');
  assert.deepEqual(map,before);
  assert.equal(doc.map.root.data.expand,false);
  assert.equal(doc.map.root.children[0].data.nodeLink,'focus');
  assert.deepEqual(doc.map.root.data.associativeLineTargets,['internal']);
  assert.deepEqual(doc.map.root.data.associativeLinePoint,[{x:2}]);
  assert.deepEqual(doc.map.root.data.associativeLineTargetControlOffsets,[{y:4}]);
  assert.deepEqual(doc.map.root.data.associativeLineText,{internal:'public'});
  for (const format of ['smm','md','txt','html','mermaid','mm','opml']) {
    const {data} = await exportFile(format,doc);
    assert.match(String(data),/Child/);
    assert.doesNotMatch(String(data),/hidden|mwFreeTrees|imgMap|"view"/);
  }
});

test('a stale focus cannot silently fall back to the complete tree', () => {
  assert.throws(()=>branchExportDocument({root:{data:{uid:'other',text:'Private'}}},'expected'),/聚焦/);
});
