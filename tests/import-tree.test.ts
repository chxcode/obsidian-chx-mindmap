import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneImportedMap } from '../src/import-tree';

const ids = (...values: string[]) => () => {
  const value = values.shift();
  assert.ok(value, 'Unexpected ID request');
  return value;
};

test('imported relationships point to the cloned nodes and retain their text, style and geometry', () => {
  const source = { root: { data: {
    uid: 'root', text: 'Root', associativeLineTargets: ['child', 'outside'],
    associativeLineText: { child: 'child', outside: 'External link' },
    associativeLineStyle: { child: { associativeLineColor: '#ff0000' }, outside: { associativeLineWidth: 3 } },
    associativeLinePoint: [{ startPoint: { range: 0.2, dir: 'right' }, endPoint: { range: 0.7, dir: 'left' } }],
    associativeLineTargetControlOffsets: [[{ x: 12, y: 8 }, { x: -12, y: 4 }]],
    nodeLink: 'child',
  }, children: [{ data: { uid: 'child', text: 'Child', nodeLink: 'root' } }] } };
  const before = structuredClone(source);
  const result = cloneImportedMap(source, ids('new-root', 'new-child'));
  assert.equal(result.root.data.uid, 'new-root');
  assert.equal(result.root.children[0].data.uid, 'new-child');
  assert.deepEqual(result.root.data.associativeLineTargets, ['new-child', 'outside']);
  assert.deepEqual(result.root.data.associativeLineText, { 'new-child': 'child', outside: 'External link' });
  assert.deepEqual(result.root.data.associativeLineStyle, { 'new-child': { associativeLineColor: '#ff0000' }, outside: { associativeLineWidth: 3 } });
  assert.deepEqual(result.root.data.associativeLinePoint, before.root.data.associativeLinePoint);
  assert.deepEqual(result.root.data.associativeLineTargetControlOffsets, before.root.data.associativeLineTargetControlOffsets);
  assert.equal(result.root.data.nodeLink, 'new-child');
  assert.equal(result.root.children[0].data.nodeLink, 'new-root');
  assert.deepEqual(source, before);
});

test('generalization identities share the remapping table and missing identities are assigned', () => {
  const source = { root: { data: { uid: 'r', text: 'Root', generalization: [
    { uid: 'g', text: 'Summary', range: [0, 1], associativeLineTargets: ['c'] },
    { data: { uid: 'wrapped', text: 'Legacy wrapper' } },
  ] }, children: [{ data: { uid: 'c', text: 'Child', nodeLink: 'g', associativeLineTargets: ['wrapped'] } }, { data: { text: 'New child' } }] } };
  const result = cloneImportedMap(source);
  const root = result.root, first = root.data.generalization[0], wrapped = root.data.generalization[1].data;
  const allIds = [root.data.uid, first.uid, wrapped.uid, ...root.children.map((child: any) => child.data.uid)];
  assert.equal(new Set(allIds).size, 5);
  assert.ok(allIds.every(id => typeof id === 'string' && id.length > 0 && !['r', 'g', 'wrapped', 'c'].includes(id)));
  assert.deepEqual(first.associativeLineTargets, [root.children[0].data.uid]);
  assert.equal(root.children[0].data.nodeLink, first.uid);
  assert.deepEqual(root.children[0].data.associativeLineTargets, [wrapped.uid]);
  assert.deepEqual(first.range, [0, 1]);
});

test('repeated imports do not reuse identities', () => {
  const source = { root: { data: { uid: 'r', text: 'Root' }, children: [{ data: { text: 'Child' } }] } };
  const first = cloneImportedMap(source), second = cloneImportedMap(source);
  assert.equal(new Set([first.root.data.uid, first.root.children[0].data.uid, second.root.data.uid, second.root.children[0].data.uid]).size, 4);
});

test('duplicate source identities are rejected rather than misdirecting references', () => {
  const source = { root: { data: { uid: 'same', text: 'Root', generalization: { uid: 'same', text: 'Summary' } } } };
  assert.throws(() => cloneImportedMap(source), /duplicate|重复/i);
});

test('generated identities cannot collide with each other or existing source identities', () => {
  const source = { root: { data: { uid: 'r', text: 'Root' }, children: [{ data: { uid: 'c', text: 'Child' } }] } };
  assert.throws(() => cloneImportedMap(source, () => 'r'), /identity|标识|ID/i);
  assert.throws(() => cloneImportedMap(source, () => 'same'), /identity|标识|ID/i);
});

test('unknown content and malformed optional reference values are cloned without rewriting strings', () => {
  const source = { root: { data: { uid: 'r', text: 'r', note: 'r', hyperlink: 'https://example.com/r',
    custom: { data: { uid: 'r', text: 'r' }, associativeLineTargets: ['r'] },
    nodeLink: { target: 'r', future: true }, associativeLineTargets: { future: 'r' },
    generalization: [null, 'r', { other: 'r' }],
  } }, customMap: { uid: 'r', text: 'r' } };
  const result = cloneImportedMap(source, ids('new-root'));
  assert.deepEqual(result, { ...source, root: { data: { ...source.root.data, uid: 'new-root' } } });
  result.root.data.custom.data.text = 'changed';
  assert.equal(source.root.data.custom.data.text, 'r');
});
