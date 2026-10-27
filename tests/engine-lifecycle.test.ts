import test from 'node:test';
import assert from 'node:assert/strict';
import { disposeEngine } from '../src/engine-lifecycle';

function engineFixture(rendering = false) {
  const callbacks = new Set<() => void>();
  let destroys = 0;
  const engine = {
    renderer: {
      renderTimer: undefined as ReturnType<typeof setTimeout> | undefined,
      emitNodeActiveEventTimer: undefined as ReturnType<typeof setTimeout> | undefined,
      isRendering: rendering,
      hasWaitRendering: true,
      renderCallbackList: [() => { throw new Error('stale callback ran'); }],
    },
    on: (_event: string, callback: () => void) => { callbacks.add(callback); },
    off: (_event: string, callback: () => void) => { callbacks.delete(callback); },
    destroy: () => { destroys++; },
  };
  return {engine, callbacks, destroys: () => destroys};
}

test('disposal cancels queued render and activation work before engine destruction', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const fixture = engineFixture();
  let staleRuns = 0;
  fixture.engine.renderer.renderTimer = setTimeout(() => staleRuns++, 0);
  fixture.engine.renderer.emitNodeActiveEventTimer = setTimeout(() => staleRuns++, 0);
  disposeEngine(fixture.engine, error => assert.fail(String(error)));
  t.mock.timers.tick(1);
  assert.equal(staleRuns, 0);
  assert.equal(fixture.destroys(), 1);
  assert.equal(fixture.engine.renderer.hasWaitRendering, false);
  assert.equal(fixture.engine.renderer.renderCallbackList.length, 0);
});

test('an active render finishes before exactly-once destruction and listener removal', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const fixture = engineFixture(true);
  disposeEngine(fixture.engine, error => assert.fail(String(error)));
  assert.equal(fixture.destroys(), 0);
  const finish = [...fixture.callbacks][0];
  assert.ok(finish);
  fixture.engine.renderer.isRendering = false;
  finish(); finish();
  t.mock.timers.tick(30_001);
  assert.equal(fixture.destroys(), 1);
  assert.equal(fixture.callbacks.size, 0);
});

test('a missing render-end event cannot retain the engine indefinitely', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const fixture = engineFixture(true);
  disposeEngine(fixture.engine, error => assert.fail(String(error)));
  t.mock.timers.tick(29_999);
  assert.equal(fixture.destroys(), 0);
  t.mock.timers.tick(1);
  assert.equal(fixture.destroys(), 1);
  assert.equal(fixture.callbacks.size, 0);
});

test('destructor failures are reported and destructor-created timers are cleared', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const fixture = engineFixture();
  const failure = new Error('cleanup failed');
  const errors: unknown[] = [];
  let staleRuns = 0;
  fixture.engine.destroy = () => {
    fixture.engine.renderer.renderTimer = setTimeout(() => staleRuns++, 0);
    throw failure;
  };
  disposeEngine(fixture.engine, error => errors.push(error));
  t.mock.timers.tick(1);
  assert.deepEqual(errors, [failure]);
  assert.equal(staleRuns, 0);
});
