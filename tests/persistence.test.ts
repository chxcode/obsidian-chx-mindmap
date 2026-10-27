import assert from 'node:assert/strict';
import test from 'node:test';
import { SaveQueue, type SaveQueueOptions } from '../src/persistence';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

function storage(initial = 'original') {
  const state = {
    text: initial,
    writes: [] as string[],
    conflicts: [] as Array<{ local: string; external: string }>,
  };
  const options: SaveQueueOptions = {
    initial,
    read: async () => state.text,
    write: async (text) => { state.text = text; state.writes.push(text); },
    onConflict: async (local, external) => { state.conflicts.push({ local, external }); },
  };
  return { state, options };
}

test('does not rewrite unchanged text, but still checks for external changes', async () => {
  const { state, options } = storage();
  const queue = new SaveQueue(options);
  assert.equal(await queue.save('original'), 'unchanged');
  assert.deepEqual(state.writes, []);
  state.text = 'external edit';
  assert.equal(await queue.save('original'), 'conflict');
  assert.equal(state.text, 'external edit');
  assert.deepEqual(state.conflicts, [{ local: 'original', external: 'external edit' }]);
});

test('overlapping saves write in submission order and flush waits for all queued writes', async () => {
  const { state, options } = storage();
  const entered = deferred();
  const release = deferred();
  const write = options.write;
  options.write = async (text) => {
    if (text === 'first') { entered.resolve(); await release.promise; }
    await write(text);
  };
  const queue = new SaveQueue(options);
  const first = queue.save('first');
  const second = queue.save('second');
  const third = queue.save('第三次保存');
  let flushed = false;
  const flush = queue.flush().then(() => { flushed = true; });
  await entered.promise;
  assert.equal(flushed, false);
  assert.equal(state.text, 'original');
  assert.deepEqual(state.writes, []);
  release.resolve();
  assert.deepEqual(await Promise.all([first, second, third]), ['saved', 'saved', 'saved']);
  await flush;
  assert.equal(flushed, true);
  assert.equal(state.text, '第三次保存');
  assert.deepEqual(state.writes, ['first', 'second', '第三次保存']);
});

test('every stale queued edit is preserved without adopting the external baseline', async () => {
  const { state, options } = storage();
  const queue = new SaveQueue(options);
  state.text = 'external edit';
  const results = await Promise.all([queue.save('local first'), queue.save('local second')]);
  assert.deepEqual(results, ['conflict', 'conflict']);
  assert.equal(state.text, 'external edit');
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.conflicts, [
    { local: 'local first', external: 'external edit' },
    { local: 'local second', external: 'external edit' },
  ]);
  queue.adopt('external edit');
  assert.equal(await queue.save('resolved edit'), 'saved');
  assert.equal(state.text, 'resolved edit');
});

test('adopting an observed version is refused while saves are queued or running', async () => {
  const { state, options } = storage();
  const entered = deferred();
  const release = deferred();
  const write = options.write;
  options.write = async (text) => { entered.resolve(); await release.promise; await write(text); };
  const queue = new SaveQueue(options);
  const save = queue.save('local');
  assert.throws(() => queue.adopt('other'), /pending|queued|running|saving/i);
  await entered.promise;
  assert.throws(() => queue.adopt('other'), /pending|queued|running|saving/i);
  release.resolve();
  await save;
  state.text = 'observed outside';
  queue.adopt(state.text);
  assert.equal(await queue.save('after reload'), 'saved');
  assert.equal(state.text, 'after reload');
});

test('an external value already equal to the requested value needs no duplicate write', async () => {
  const { state, options } = storage();
  const queue = new SaveQueue(options);
  state.text = 'same result';
  assert.equal(await queue.save('same result'), 'unchanged');
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.conflicts, []);
  assert.equal(await queue.save('next local'), 'saved');
  assert.equal(state.text, 'next local');
});

test('a failed write rejects save and flush, and an explicit retry can succeed', async () => {
  const { state, options } = storage();
  const write = options.write;
  let fail = true;
  options.write = async (text) => {
    if (fail) throw new Error('disk full');
    await write(text);
  };
  const queue = new SaveQueue(options);
  await assert.rejects(queue.save('local edit'), /disk full/);
  await assert.rejects(queue.flush(), /disk full/);
  assert.equal(state.text, 'original');
  fail = false;
  assert.equal(await queue.save('local edit'), 'saved');
  await queue.flush();
  assert.equal(state.text, 'local edit');
});

test('a failed write does not poison later saves that were already queued', async () => {
  const { state, options } = storage();
  const write = options.write;
  options.write = async (text) => {
    if (text === 'failing') throw new Error('write rejected');
    await write(text);
  };
  const queue = new SaveQueue(options);
  const failing = queue.save('failing');
  const later = queue.save('later');
  await assert.rejects(failing, /write rejected/);
  assert.equal(await later, 'saved');
  assert.equal(state.text, 'later');
  assert.deepEqual(state.conflicts, []);
});

test('read failure rejects the save without writing and a later read can recover', async () => {
  const { state, options } = storage();
  let fail = true;
  options.read = async () => {
    if (fail) throw new Error('read unavailable');
    return state.text;
  };
  const queue = new SaveQueue(options);
  await assert.rejects(queue.save('local'), /read unavailable/);
  assert.equal(state.text, 'original');
  assert.deepEqual(state.writes, []);
  fail = false;
  assert.equal(await queue.save('local'), 'saved');
});

test('a failed conflict backup rejects without overwriting and retries backup on next save', async () => {
  const { state, options } = storage();
  const backup = options.onConflict;
  let fail = true;
  options.onConflict = async (local, external) => {
    if (fail) throw new Error('backup unavailable');
    await backup(local, external);
  };
  const queue = new SaveQueue(options);
  state.text = 'external';
  await assert.rejects(queue.save('local'), /backup unavailable/);
  await assert.rejects(queue.flush(), /backup unavailable/);
  assert.equal(state.text, 'external');
  assert.deepEqual(state.writes, []);
  fail = false;
  assert.equal(await queue.save('local'), 'conflict');
  assert.deepEqual(state.conflicts, [{ local: 'local', external: 'external' }]);
});

test('atomic compare-and-write catches external edits made after the initial read', async () => {
  const { state, options } = storage();
  const entered = deferred();
  const release = deferred();
  options.compareAndWrite = async (expected, next) => {
    entered.resolve();
    await release.promise;
    if (state.text !== expected) return false;
    state.text = next;
    state.writes.push(next);
    return true;
  };
  const queue = new SaveQueue(options);
  const save = queue.save('local');
  await entered.promise;
  state.text = 'racing external edit';
  release.resolve();
  assert.equal(await save, 'conflict');
  assert.equal(state.text, 'racing external edit');
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.conflicts, [{ local: 'local', external: 'racing external edit' }]);
});

test('successful atomic writes advance the baseline and never use the fallback writer', async () => {
  const { state, options } = storage();
  options.write = async () => { throw new Error('non-atomic fallback used'); };
  options.compareAndWrite = async (expected, next) => {
    if (state.text !== expected) return false;
    state.text = next;
    state.writes.push(next);
    return true;
  };
  const queue = new SaveQueue(options);
  assert.deepEqual(await Promise.all([queue.save('first'), queue.save('second')]), ['saved', 'saved']);
  assert.equal(state.text, 'second');
  assert.deepEqual(state.writes, ['first', 'second']);
});

test('atomic write exceptions reject and preserve the baseline for retry', async () => {
  const { state, options } = storage();
  let fail = true;
  options.compareAndWrite = async (expected, next) => {
    if (fail) throw new Error('atomic write failed');
    if (state.text !== expected) return false;
    state.text = next;
    return true;
  };
  const queue = new SaveQueue(options);
  await assert.rejects(queue.save('local'), /atomic write failed/);
  assert.equal(state.text, 'original');
  fail = false;
  assert.equal(await queue.save('local'), 'saved');
  assert.equal(state.text, 'local');
});
