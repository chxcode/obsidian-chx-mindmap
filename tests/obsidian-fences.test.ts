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

const body = '{\n  "mwBlockId": "same",\n  "text": "original"\n}';
const block = (text: string) => '```chxmap\n' + text + '\n```\n';
const quote = (text: string) => text.trimEnd().replace(/^/gm, '> ') + '\n';

test('a matching quote or callout cannot redirect writes to a top-level copy', () => {
  for (const nested of [quote(block(body)), quote('[!note]\n' + block(body)), quote(quote(block(body)))]) {
    assert.equal(readChxMapFence(nested, body), null);
    for (const markdown of [block(body) + '\n' + nested, nested + '\n' + block(body)]) {
      const note = markdown.replace(/\n/g, '\r\n');
      assert.equal(readChxMapFence(note, body), null);
      assert.equal(replaceChxMapFence(note, body, 'changed'), null);
    }
  }
});

test('rejects copies with the same block identity even after their contents diverge', () => {
  const copy = block(body.replace('original', 'other'));
  for (const other of [copy, quote(copy)]) {
    assert.equal(readChxMapFence(block(body) + other, body), null);
    assert.equal(replaceChxMapFence(other + block(body), body, 'changed'), null);
  }
  const old = '{"root":{}}';
  assert.equal(replaceChxMapFence(block(old) + quote(block(old)), old, 'changed'), null);
});

test('verifies the source line on read and again after concurrent Markdown edits', () => {
  const other = quote(block(body.replace('same', 'different')));
  const prefix = '# Original\n\n';
  const note = prefix + block(body) + other;
  const next = body.replace('original', 'updated');
  assert.equal(readChxMapFence(note, body, 2), body);
  assert.equal(readChxMapFence(note, body, 7), null);
  assert.equal(replaceChxMapFence(note, body, next, 2), prefix + block(next) + other);
  assert.equal(replaceChxMapFence(note.replace('Original', 'New'), body, next, 2),
    '# New\n\n' + block(next) + other);
  assert.equal(replaceChxMapFence('Moved\n' + note, body, next, 2), null);
  assert.equal(replaceChxMapFence(note + quote(block(body)), body, next, 2), null);
});
