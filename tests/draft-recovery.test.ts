import test from 'node:test';
import assert from 'node:assert/strict';
import { captureDocument, DraftRecovery } from '../src/draft-recovery';
import { createDocument, MAX_INPUT_BYTES, parseDocument } from '../src/model';

test('a save that exceeds the byte limit retains the complete original draft', () => {
  const doc = createDocument('带图的草稿');
  doc.map.root.data.image = 'data:image/png;base64,' + 'a'.repeat(MAX_INPUT_BYTES);
  const draft = captureDocument(doc);
  assert.match(draft.problem!, /16 MiB/);
  assert.deepEqual(JSON.parse(draft.text), doc);
  assert.throws(() => parseDocument(draft.text), /16 MiB/);
  delete doc.map.root.data.image;
  const smaller = captureDocument(doc);
  assert.equal(smaller.problem, undefined);
  assert.deepEqual(parseDocument(smaller.text), doc);
});

test('queued recovery updates use the preceding durable draft, including after a failed write', async () => {
  const writes: string[] = [];
  const recovery = new DraftRecovery(async (text, previous) => {
    writes.push([text, previous?.text].join('/'));
    if (text === 'failure') throw new Error('disk full');
    return 'map.recovery.json';
  });
  const first = recovery.save('first');
  const failure = recovery.save('failure');
  const last = recovery.save('last');
  assert.equal(await first, 'map.recovery.json');
  await assert.rejects(failure, /disk full/);
  assert.equal(await last, 'map.recovery.json');
  assert.deepEqual(writes, ['first/', 'failure/first', 'last/first']);
});
