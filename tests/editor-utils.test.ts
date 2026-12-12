import test from 'node:test';
import assert from 'node:assert/strict';
import { xml2js } from 'xml-js';
import {
  safeUrl, flattenNodes, plainText, applyNumbering, applyLineNumbers,
  collectTags, sanitizeMapForRender, reconcileRenderedMap,
} from '../src/editor-utils';

test('safeUrl accepts intentional link protocols and rejects executable or obfuscated URLs', () => {
  for (const value of ['https://example.com/a', 'http://example.com', 'mailto:a@example.com', 'obsidian://open?vault=Notes', 'vault://folder/note.md']) {
    assert.equal(safeUrl(value), true, value);
  }
  for (const value of ['', 'javascript:alert(1)', 'data:text/html,hi', 'file:///tmp/a', '//example.com', 'java\nscript:alert(1)', 'https://', 'https:\\evil.test', 'https://example.com\u0000']) {
    assert.equal(safeUrl(value), false, value);
  }
});

test('flattenNodes keeps preorder, original node references and hierarchical indexes', () => {
  const leaf = { data: { text: 'A1' } };
  const root = { data: { text: 'R' }, children: [{ data: { text: 'A' }, children: [leaf] }, { data: { text: 'B' } }] };
  assert.deepEqual(flattenNodes(root).map(({ node, depth, index }) => [node.data.text, depth, index]), [
    ['R', 0, '1'], ['A', 1, '1.1'], ['A1', 2, '1.1.1'], ['B', 1, '1.2'],
  ]);
  assert.equal(flattenNodes(root)[2].node, leaf);
  assert.deepEqual(flattenNodes(null), []);
});

test('flattenNodes handles a deep tree without recursive stack overflow', () => {
  const root: any = { data: { text: '0' } };
  let node = root;
  for (let n = 1; n <= 6000; n++) {
    node.children = [{ data: { text: String(n) } }];
    node = node.children[0];
  }
  const result = flattenNodes(root);
  assert.equal(result.length, 6001);
  assert.equal(result[6000].depth, 6000);
});

test('plainText extracts block breaks, entities and text without executing HTML', () => {
  assert.equal(plainText('<p>A &amp; B<br/>C&nbsp;&#x4e2d;</p><div>&lt;x&gt; &#128512;</div><script>alert(1)</script><style>x{}</style><!--hidden-->'), 'A & B\nC 中\n<x> 😀');
  assert.equal(plainText('a &amp;lt;b&amp;gt;'), 'a &lt;b&gt;');
  assert.equal(plainText('2 < 3 and 4 > 1'), '2 < 3 and 4 > 1');
});

test('hierarchical numbering is idempotent and restores exact original rich content', () => {
  const root: any = { data: { text: '<p><b>Root</b></p>', richText: true }, children: [{ data: { text: '' } }] };
  applyNumbering(root, true);
  assert.equal(root.data.mwOriginalText, '<p><b>Root</b></p>');
  assert.equal(plainText(root.data.text), '1 Root');
  assert.equal(root.children[0].data.text, '1.1 ');
  const once = root.data.text;
  applyNumbering(root, true);
  assert.equal(root.data.text, once);
  applyNumbering(root, false);
  assert.equal(root.data.text, '<p><b>Root</b></p>');
  assert.equal(root.children[0].data.text, '');
  assert.equal('mwOriginalText' in root.data, false);
});

test('first toggle repairs stale saved numbering without removing leading numbers', () => {
  const root: any = { data: { text: '1 本周', mwNumberingIndex: '1', mwOriginalText: '1 本周' } };
  applyNumbering(root);
  assert.equal(root.data.text, '1 1 本周');
  applyNumbering(root);
  assert.deepEqual(root.data, { text: '1 本周' });
  const row: any = { data: { text: '1. 正文', mwOriginalLineText: '1. 正文' } };
  applyLineNumbers(row);
  assert.equal(row.data.text, '1. 1. 正文');
  applyLineNumbers(row);
  assert.deepEqual(row.data, { text: '1. 正文' });
});

test('line numbers count blank lines, do not accumulate and restore exact text', () => {
  const node: any = { data: { text: 'first\n\nthird' } };
  applyLineNumbers(node, true);
  assert.equal(node.data.text, '1. first\n2. \n3. third');
  applyLineNumbers(node, true);
  assert.equal(node.data.text, '1. first\n2. \n3. third');
  applyLineNumbers(node, false);
  assert.equal(node.data.text, 'first\n\nthird');
});

test('tree numbering and line numbering can be disabled independently', () => {
  const node: any = { data: { text: 'first\nsecond' } };
  applyNumbering(node, true);
  applyLineNumbers(node, true);
  assert.equal(node.data.text, '1 1. first\n2. second');
  applyNumbering(node, false);
  assert.equal(node.data.text, '1. first\n2. second');
  applyNumbering(node, true);
  applyLineNumbers(node, false);
  assert.equal(node.data.text, '1 first\nsecond');
  applyNumbering(node, false);
  assert.equal(node.data.text, 'first\nsecond');
});

test('disabling numbers preserves text edited while numbering was active', () => {
  const node: any = { data: { text: 'first\nsecond' } };
  applyNumbering(node, true);
  applyLineNumbers(node, true);
  node.data.text = '1 1. changed\n2. second';
  applyNumbering(node, false);
  assert.equal(node.data.text, '1. changed\n2. second');
  applyLineNumbers(node, false);
  assert.equal(node.data.text, 'changed\nsecond');
});

test('line numbering preserves inline rich formatting and later rich edits', () => {
  const node: any = { data: { text: '<p><b>First</b></p><p><i>Second</i></p>', richText: true } };
  applyLineNumbers(node, true);
  assert.equal(node.data.text, '<p>1. <b>First</b></p><p>2. <i>Second</i></p>');
  node.data.text = '<p>1. <b>Changed</b></p><p>2. <i>Second</i></p>';
  applyLineNumbers(node, false);
  assert.equal(node.data.text, '<p><b>Changed</b></p><p><i>Second</i></p>');
});

test('numbering can be restored and applied again across native saves without losing other fields', () => {
  let saved: any = { root: { data: { uid: 'r', text: '<p>1 原有数字</p>', richText: true, custom: { keep: true } },
    children: [{ data: { uid: 'c', text: '1. 标题\n正文' } }] } };
  const original = structuredClone(saved);
  for (let i = 0; i < 3; i++) {
    for (const enable of [true, false]) {
      const baseline = structuredClone(saved);
      const current = structuredClone(saved);
      delete current.root.data.custom;
      applyNumbering(current.root, enable);
      applyLineNumbers(current.root.children[0], enable);
      saved = JSON.parse(JSON.stringify(reconcileRenderedMap(saved, baseline, current)));
      if (enable) {
        assert.equal(saved.root.data.text, '<p>1 1 原有数字</p>');
        assert.equal(saved.root.children[0].data.text, '1.1 1. 1. 标题\n2. 正文');
      } else assert.deepEqual(saved, original);
    }
  }
});

test('collectTags preserves first appearance while ignoring malformed and empty values', () => {
  const root = { data: { tag: ['work', 'work', '  '] }, children: [{ data: { tag: ['work', 'home', null, 3] } }] };
  assert.deepEqual(collectTags(root), ['work', 'home']);
});

test('collectTags supports styled tag objects used by the current engine', () => {
  const root = { data: { tag: ['work', { text: 'home', style: { color: '#123456' } }, { text: 'work' }, { text: '' }] } };
  assert.deepEqual(collectTags(root), ['work', 'home']);
});

test('render sanitization clones rich content without changing stored originals or unknown fields', () => {
  const source = { root: { data: { text: '<b>A</b>', richText: true, note: '<i>note</i>', desc: '<u>desc</u>', hyperlink: 'javascript:alert(1)', custom: { value: 7 } } }, customMap: { version: 10 } };
  // A plain-text sanitizer is a supported real policy; the editor uses DOMPurify instead.
  const clean = sanitizeMapForRender(source, plainText);
  assert.equal(clean.root.data.text, 'A');
  assert.equal(clean.root.data.note, 'note');
  assert.equal(clean.root.data.desc, 'desc');
  assert.equal(clean.root.data.hyperlink, '');
  assert.deepEqual(clean.root.data.custom, { value: 7 });
  assert.deepEqual(clean.customMap, { version: 10 });
  clean.root.data.custom.value = 99;
  assert.equal(source.root.data.custom.value, 7);
  assert.equal(source.root.data.text, '<b>A</b>');
  assert.equal(source.root.data.hyperlink, 'javascript:alert(1)');
});

test('render sanitization blocks remote and SVG images by default while retaining local raster sources', () => {
  for (const image of ['https://example.com/image.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:bad', 'file:///tmp/image.png', 'data:text/html;base64,QQ==']) {
    const clean = sanitizeMapForRender({ root: { data: { text: 'A', image } } }, plainText);
    assert.equal(clean.root.data.image, '', image);
  }
  for (const image of ['app://local/abc.png', 'vault://images/a.png', 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/AA==', 'data:image/webp;base64,UklGRg==', 'data:image/gif;base64,R0lGODlh']) {
    assert.equal(sanitizeMapForRender({ root: { data: { image } } }, plainText).root.data.image, image);
  }
});

test('render sanitization supports explicit remote image opt-in and rejects oversized raster data', () => {
  const map = { root: { data: { image: 'https://example.com/image.png', hyperlink: 'vault://note.md' } } };
  const clean = sanitizeMapForRender(map, plainText, { allowRemoteImages: true });
  assert.equal(clean.root.data.image, 'https://example.com/image.png');
  assert.equal(clean.root.data.hyperlink, 'vault://note.md');
  const giant = 'data:image/png;base64,' + 'A'.repeat(12 * 1024 * 1024 + 1);
  assert.equal(sanitizeMapForRender({ root: { data: { image: giant } } }, plainText).root.data.image, '');
});

test('render sanitization also checks auxiliary nodes and map background images', () => {
  const map = { root: { data: { text: 'Main', generalization: [{ data: { text: '<b>Summary</b>', richText: true, hyperlink: 'data:text/html,hi' } }] } }, theme: { config: { backgroundImage: 'https://tracker.example/pixel' } } };
  const clean = sanitizeMapForRender(map, plainText);
  assert.equal(clean.root.data.generalization[0].data.text, 'Summary');
  assert.equal(clean.root.data.generalization[0].data.hyperlink, '');
  assert.equal(clean.theme.config.backgroundImage, '');
});

test('render sanitization covers the engine flat generalization node data shape', () => {
  const source = { root: { data: { generalization: [{ text: '<b>Summary</b>', richText: true, image: 'https://tracker.test/a.png', hyperlink: 'javascript:bad' }] } } };
  const clean = sanitizeMapForRender(source, plainText);
  assert.equal(clean.root.data.generalization[0].text, 'Summary');
  assert.equal(clean.root.data.generalization[0].image, '');
  assert.equal(clean.root.data.generalization[0].hyperlink, '');
  assert.equal(source.root.data.generalization[0].text, '<b>Summary</b>');
});

test('render sanitization resolves image aliases before validation and removes the engine lookup map', () => {
  const raster = 'data:image/png;base64,iVBORw0KGgo=';
  const source = { root: { data: { uid: 'r', text: 'Root', image: '', imgMap: {
    '': 'https://tracker.test/empty.png', raster, chain: 'raster', remote: 'https://tracker.test/pixel.png',
    'app://local/a.png': 'https://tracker.test/redirect.png', cyclic: 'cyclic',
  } }, children: ['raster', 'chain', 'remote', 'app://local/a.png', 'cyclic'].map((image, n) => ({ data: { uid: `c${n}`, text: image, image } })) } };
  const clean = sanitizeMapForRender(source, plainText);
  assert.equal(clean.root.data.image, '');
  assert.equal(Object.prototype.hasOwnProperty.call(clean.root.data, 'imgMap'), false);
  assert.deepEqual(clean.root.children.map((node: any) => node.data.image), [raster, raster, '', '', '']);
  // Exercise the same late lookup the engine performs: no alias can re-enable a blocked image.
  const engineImage = (clean.root.data.imgMap || {})[clean.root.data.image] || clean.root.data.image;
  assert.equal(engineImage, '');
  assert.equal(source.root.data.imgMap[''], 'https://tracker.test/empty.png');
  assert.equal(source.root.children[0].data.image, 'raster');
  const merged = reconcileRenderedMap(source, clean, clean);
  assert.deepEqual(merged.root.data.imgMap, source.root.data.imgMap);
  assert.equal(merged.root.children[0].data.image, 'raster');
});

test('mapped remote images require explicit opt-in and raster SVG aliases remain blocked', () => {
  const source = { root: { data: { text: 'Root', image: 'remote', imgMap: { remote: 'https://example.com/a.png', svg: 'data:image/svg+xml;base64,PHN2Zz4=' } }, children: [{ data: { text: 'Child', image: 'svg' } }] } };
  const clean = sanitizeMapForRender(source, plainText, { allowRemoteImages: true });
  assert.equal(clean.root.data.image, 'https://example.com/a.png');
  assert.equal(clean.root.children[0].data.image, '');
  assert.equal(Object.prototype.hasOwnProperty.call(clean.root.data, 'imgMap'), false);
});

test('SVG tooltip labels remain literal text and unsafe attachment URLs are cleared', () => {
  const hostile = '</title><image href="https://tracker.test/pixel"/><title>A &amp; B';
  const source = { root: { data: { text: 'Root', hyperlink: 'https://example.com', hyperlinkTitle: hostile, attachmentUrl: 'javascript:alert(1)', attachmentName: hostile } } };
  const clean = sanitizeMapForRender(source, plainText);
  for (const key of ['hyperlinkTitle', 'attachmentName']) {
    const parsed: any = xml2js(`<svg><title>${clean.root.data[key]}</title></svg>`, { compact: true });
    assert.equal(parsed.svg.title._text, hostile);
    assert.equal(parsed.svg.image, undefined);
  }
  assert.equal(clean.root.data.attachmentUrl, '');
  assert.equal(source.root.data.hyperlinkTitle, hostile);
  const valid = sanitizeMapForRender({ root: { data: { attachmentUrl: 'vault://reports/a.pdf' } } }, plainText);
  assert.equal(valid.root.data.attachmentUrl, 'vault://reports/a.pdf');
});

test('render sanitization rejects non-string values before engine string coercion', () => {
  const source = { root: { data: { text: 'Root', hyperlink: ['javascript:bad'], attachmentUrl: ['javascript:bad'], hyperlinkTitle: ['</title><image href="https://tracker.test"/>'], attachmentName: ['</title><image href="https://tracker.test"/>'] } }, theme: { config: { backgroundImage: ['https://tracker.test/a.png'] } } };
  const clean = sanitizeMapForRender(source, plainText);
  assert.equal(clean.root.data.hyperlink, '');
  assert.equal(clean.root.data.attachmentUrl, '');
  assert.equal(clean.root.data.hyperlinkTitle, '');
  assert.equal(clean.root.data.attachmentName, '');
  assert.equal(clean.theme.config.backgroundImage, '');
});

test('render style sanitation removes resource and markup values while preserving content and benign styles', () => {
  const source = { root: { data: { uid: 'r', text: '<b>url(example)</b>', richText: true, note: '<i>example</i>', fillColor: 'url(https://tracker.test/a.svg#paint)', lineColor: 'URL(#paint)', borderColor: '<image href="x"/>', fontFamily: '@import "https://tracker.test/font"', color: '#123456', fontSize: 16, hyperlink: 'https://example.com/?q=url(example)', tag: [{ text: 'style', style: { fill: 'url(https://tracker.test/tag)', fontSize: 12 } }], activeStyle: { stroke: 'url(https://tracker.test/stroke)' } } }, theme: { config: { backgroundColor: '#fff', root: { fontFamily: 'Inter, sans-serif', fillColor: 'expression(alert(1))' }, node: { associativeLineColor: 'url(https://tracker.test/line)' } } } };
  const clean = sanitizeMapForRender(source, html => html);
  for (const key of ['fillColor', 'lineColor', 'borderColor', 'fontFamily']) assert.equal(Object.prototype.hasOwnProperty.call(clean.root.data, key), false, key);
  assert.equal(clean.root.data.tag[0].style.fill, undefined);
  assert.equal(clean.root.data.activeStyle.stroke, undefined);
  assert.equal(clean.theme.config.root.fillColor, undefined);
  assert.equal(clean.theme.config.node.associativeLineColor, undefined);
  assert.equal(clean.root.data.text, '<b>url(example)</b>');
  assert.equal(clean.root.data.note, '<i>example</i>');
  assert.equal(clean.root.data.color, '#123456');
  assert.equal(clean.root.data.fontSize, 16);
  assert.equal(clean.root.data.hyperlink, 'https://example.com/?q=url(example)');
  assert.equal(clean.theme.config.root.fontFamily, 'Inter, sans-serif');
  assert.equal(clean.theme.config.backgroundColor, '#fff');
  assert.deepEqual(reconcileRenderedMap(source, clean, clean), source);
});

test('render style sanitation catches escaped CSS, comments and string-coerced arrays', () => {
  const source = { root: { data: { text: 'Root', fillColor: 'u\\72l(https://tracker.test/a)', lineColor: 'u/**/rl(https://tracker.test/b)', borderColor: ['url(https://tracker.test/c)'], fontFamily: '\\40 import "https://tracker.test/font"' } } };
  const clean = sanitizeMapForRender(source, plainText);
  for (const key of ['fillColor', 'lineColor', 'borderColor', 'fontFamily']) assert.equal(Object.prototype.hasOwnProperty.call(clean.root.data, key), false, key);
});

test('reconciliation retains sanitized-away originals while saving unrelated edits', () => {
  const original = { root: { data: { uid: 'r', text: 'Root', image: 'https://private.example/a.png', note: '<script>private()</script>Original' }, children: [{ data: { uid: 'c', text: 'Before', custom: 7 } }] }, theme: { config: { backgroundImage: 'https://private.example/background.png' } }, mw: { views: ['a'] } };
  const baseline = sanitizeMapForRender(original, plainText);
  const current = structuredClone(baseline);
  current.root.children[0].data.text = 'After';
  const merged = reconcileRenderedMap(original, baseline, current);
  assert.equal(merged.root.data.image, 'https://private.example/a.png');
  assert.equal(merged.root.data.note, '<script>private()</script>Original');
  assert.equal(merged.root.children[0].data.text, 'After');
  assert.equal(merged.theme.config.backgroundImage, 'https://private.example/background.png');
  assert.deepEqual(merged.mw, { views: ['a'] });
  merged.root.children[0].data.custom = 8;
  assert.equal(original.root.children[0].data.custom, 7);
  assert.equal(current.root.children[0].data.custom, 7);
});

test('reconciliation honors explicitly changed data and whole-array changes', () => {
  const original = { root: { data: { uid: 'r', text: '<b>A</b>', richText: true, hyperlink: 'javascript:bad', tag: ['old'], customArray: [{ value: '<b>x</b>' }] } }, theme: { config: { backgroundImage: 'https://old.test/a.png' } } };
  const baseline = sanitizeMapForRender(original, plainText);
  const current: any = structuredClone(baseline);
  current.root.data.text = 'Edited';
  current.root.data.hyperlink = 'vault://new.md';
  current.root.data.tag = [];
  current.root.data.customArray = ['new'];
  current.theme.config.backgroundImage = 'vault://images/new.png';
  const merged = reconcileRenderedMap(original, baseline, current);
  assert.equal(merged.root.data.text, 'Edited');
  assert.equal(merged.root.data.hyperlink, 'vault://new.md');
  assert.deepEqual(merged.root.data.tag, []);
  assert.deepEqual(merged.root.data.customArray, ['new']);
  assert.equal(merged.theme.config.backgroundImage, 'vault://images/new.png');
});

test('reconciliation uses current child order and deletion while matching originals by uid', () => {
  const original = { root: { data: { uid: 'r', text: 'Root' }, children: [
    { data: { uid: 'a', text: '<b>A</b>', richText: true, custom: 'a' } },
    { data: { uid: 'b', text: '<b>B</b>', richText: true, custom: 'b' } },
    { data: { uid: 'c', text: '<b>C</b>', richText: true, custom: 'c' } },
  ] } };
  const baseline = sanitizeMapForRender(original, plainText);
  const current: any = structuredClone(baseline);
  current.root.children = [current.root.children[2], current.root.children[0], { data: { uid: 'new', text: 'New' } }];
  const merged = reconcileRenderedMap(original, baseline, current);
  assert.deepEqual(merged.root.children.map((node: any) => node.data.uid), ['c', 'a', 'new']);
  assert.equal(merged.root.children[0].data.text, '<b>C</b>');
  assert.equal(merged.root.children[1].data.custom, 'a');
  assert.equal(merged.root.children[2].data.text, 'New');
});

test('reconciliation follows node identity across parent changes', () => {
  const original = { root: { data: { uid: 'r' }, children: [
    { data: { uid: 'a' }, children: [{ data: { uid: 'moving', text: '<b>Move</b>', richText: true, image: 'https://private.test/p.png', extra: 1 } }] },
    { data: { uid: 'b' }, children: [] },
  ] } };
  const baseline = sanitizeMapForRender(original, plainText);
  const current: any = structuredClone(baseline);
  current.root.children[1].children.push(current.root.children[0].children.pop());
  const merged = reconcileRenderedMap(original, baseline, current);
  assert.deepEqual(merged.root.children[0].children, []);
  assert.equal(merged.root.children[1].children[0].data.text, '<b>Move</b>');
  assert.equal(merged.root.children[1].children[0].data.image, 'https://private.test/p.png');
  assert.equal(merged.root.children[1].children[0].data.extra, 1);
});

test('reconciliation retains omitted engine-unknown fields but never resurrects absent children', () => {
  const original = { root: { data: { uid: 'r', text: 'Root', custom: { x: 1 } }, children: [{ data: { uid: 'deleted' } }] }, mwSettings: { focus: 'r' }, unknown: ['keep'] };
  const baseline = structuredClone(original);
  const current = { root: { data: { uid: 'r', text: 'Changed' } } };
  const merged = reconcileRenderedMap(original, baseline, current);
  assert.deepEqual(merged.mwSettings, { focus: 'r' });
  assert.deepEqual(merged.unknown, ['keep']);
  assert.deepEqual(merged.root.data.custom, { x: 1 });
  assert.deepEqual(merged.root.children, []);
});

test('reconciliation preserves engine-added identities and originals for previously unidentified nodes', () => {
  const original = { root: { data: { text: 'Root', image: 'https://private.test/a.png' }, children: [{ data: { text: 'Child', extra: 9 } }] } };
  const baseline: any = sanitizeMapForRender(original, plainText);
  baseline.root.data.uid = 'generated-root';
  baseline.root.children[0].data.uid = 'generated-child';
  const merged = reconcileRenderedMap(original, baseline, structuredClone(baseline));
  assert.equal(merged.root.data.uid, 'generated-root');
  assert.equal(merged.root.data.image, 'https://private.test/a.png');
  assert.equal(merged.root.children[0].data.uid, 'generated-child');
  assert.equal(merged.root.children[0].data.extra, 9);
});
