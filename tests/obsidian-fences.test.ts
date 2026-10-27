import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceChxMapFence, readChxMapFence } from '../src/obsidian-fences';

test('replaces only a uniquely matching chxmap body and preserves surrounding edits', () => {
  const markdown = '# Updated heading\r\n\r\n```chxmap\r\n{"old":true}\r\n```\r\nfooter\r\n';
  assert.equal(replaceChxMapFence(markdown, '{"old":true}', '{\n  "new": true\n}\n'), '# Updated heading\r\n\r\n```chxmap\r\n{\r\n  "new": true\r\n}\r\n```\r\nfooter\r\n');
  assert.equal(readChxMapFence(markdown, '{"old":true}\n'), '{"old":true}');
});

test('refuses a changed, missing or ambiguous body instead of replacing another block', () => {
  const block = '```chxmap\nold\n```\n';
  assert.equal(replaceChxMapFence(block, 'stale', 'new'), null);
  assert.equal(replaceChxMapFence(block + block, 'old', 'new'), null);
  assert.equal(readChxMapFence(block + block, 'old'), null);
  assert.equal(replaceChxMapFence('plain old text', 'old', 'new'), null);
});

test('does not match chxmap examples inside a longer unrelated fenced block', () => {
  const sample = '````markdown\n```chxmap\nold\n```\n````\n';
  assert.equal(replaceChxMapFence(sample, 'old', 'new'), null);
  assert.equal(replaceChxMapFence(sample + '~~~chxmap\nold\n~~~', 'old', 'new'), sample + '~~~chxmap\nnew\n~~~');
});

test('refuses unterminated blocks and accepts a longer same-character closing fence', () => {
  assert.equal(replaceChxMapFence('```chxmap\nold\n~~~', 'old', 'new'), null);
  assert.equal(replaceChxMapFence('  ```chxmap\nold\n  `````', 'old', 'new'), '  ```chxmap\nnew\n  `````');
});
