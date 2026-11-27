import assert from 'node:assert/strict';
import test from 'node:test';
import { VisibleMount } from '../src/visible-mount';

function fixture() {
  const size = { width: 0, height: 0 };
  const callbacks: Array<() => void> = [];
  let disconnected = 0;
  class Observer {
    constructor(callback: () => void) { callbacks.push(callback); }
    observe() {}
    disconnect() { disconnected++; }
  }
  const host = {
    isConnected: true,
    getBoundingClientRect: () => size,
    ownerDocument: {defaultView: {ResizeObserver: Observer}},
  };
  return { host: host as unknown as HTMLElement, size, callbacks, disconnected: () => disconnected };
}

test('an initially hidden host mounts exactly once when both dimensions become positive', () => {
  const f = fixture(), mounting = new VisibleMount();
  let count = 0;
  mounting.run(f.host, () => count++, error => { throw error; });
  assert.equal(count, 0);
  f.size.width = 300;
  f.callbacks[0]();
  assert.equal(count, 0);
  f.size.height = 400;
  f.callbacks[0]();
  f.callbacks[0]();
  assert.equal(count, 1);
  assert.equal(f.disconnected(), 1);
});

test('queued notifications after a file change or close cannot mount a stale editor', () => {
  const f = fixture(), mounting = new VisibleMount(), opened: string[] = [];
  for (const name of ['old','new']) mounting.run(f.host, () => opened.push(name), error => { throw error; });
  f.size.width = f.size.height = 100;
  f.callbacks[0]();
  assert.equal(opened.length, 0);
  mounting.cancel();
  f.callbacks[1]();
  assert.equal(opened.length, 0);
  mounting.run(f.host, () => opened.push('current'), error => { throw error; });
  assert.deepEqual(opened, ['current']);
});
