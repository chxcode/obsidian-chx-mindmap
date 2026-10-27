import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import esbuild from 'esbuild';

const policy = () => import(pathToFileURL(path.resolve('scripts/build-policy.mjs')).href);

test('release and browser builds exclude dynamic code and script element creation', async () => {
  const { assertBundlePolicy } = await policy();
  // Build fresh outputs: CI deliberately runs the tests before its release build.
  for (const script of ['esbuild.mjs', 'scripts/build-browser.mjs']) {
    execFileSync(process.execPath, [script], { cwd: process.cwd(), stdio: 'pipe' });
  }
  for (const filename of ['dist/main.js', 'tests/browser.js']) {
    assertBundlePolicy(await readFile(filename, 'utf8'), filename);
  }
  const meta = JSON.parse(await readFile('build-meta.json', 'utf8'));
  assert(Object.keys(meta.inputs).some(name => name.endsWith('jszip/lib/index.js')));
  assert(!Object.keys(meta.inputs).some(name => /jszip\/dist\/|\/setimmediate\/|\/immediate\/|\/lie\//.test(name)));
});

test('policy rejects executable constructors, aliases, script elements and string timers', async () => {
  const { assertBundlePolicy } = await policy();
  for (const source of [
    'new Function("return 1")()', 'Function("return this")()', 'eval("1")',
    'const $Function = Function; $Function("return this")()',
    'const compiler = globalThis["Function"]; compiler("return 1")',
    '(0, eval)("1")', 'Function.call(null, "return 1")',
    'document.createElement("script")', 'const tag = "scr" + "ipt"; document["createElement"](tag)',
    'document.createElementNS("http://www.w3.org/1999/xhtml", "script")',
    'setTimeout("alert(1)", 0)', 'setInterval(`alert(1)`, 0)', 'importScripts("remote.js")',
  ]) assert.throws(() => assertBundlePolicy(source), /violates build policy/, source);
  assert.doesNotThrow(() => assertBundlePolicy('const description = "new Function() and createElement(\\"script\\")"; /* eval("x") */ setTimeout(() => {}, 0); document.createElement("div");'));
});

test('dependency adapters reject unknown versions or altered upstream files', async () => {
  const { adaptDependencySource } = await policy();
  const source = await readFile('node_modules/jszip/lib/external.js', 'utf8');
  assert.throws(() => adaptDependencySource('jszip', '99.0.0', 'lib/external.js', source), /Unreviewed dependency source/);
  assert.throws(() => adaptDependencySource('jszip', '3.10.1', 'lib/external.js', source + '\n/* upstream changed */'), /Unreviewed dependency source/);
});

test('local task scheduling rejects strings, defers callbacks and allows cancellation', async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'setImmediate');
  const require = createRequire(pathToFileURL(path.resolve('package.json')));
  const schedule = require('./scripts/build-policy-scheduler.cjs');
  assert.throws(() => schedule('throw new Error("must not run")'), TypeError);
  const seen: string[] = [];
  const cancelled = schedule(() => seen.push('cancelled'));
  clearTimeout(cancelled);
  const done = new Promise<void>(resolve => schedule((argument: string) => { seen.push(argument); resolve(); }, 'deferred'));
  seen.push('sync');
  await done;
  assert.deepEqual(seen, ['sync', 'deferred']);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, 'setImmediate'), before);
});

let formatsPromise: Promise<any> | undefined;
function browserFormats(): Promise<any> {
  return formatsPromise ??= (async () => {
    const { browserBuildPolicy } = await policy();
    const result = await esbuild.build({
      stdin: { contents: 'export {importFile, exportFile} from "./src/formats"; export {createDocument} from "./src/model"; export {default as JSZip} from "jszip";', resolveDir: process.cwd(), loader: 'ts' },
      bundle: true, platform: 'browser', format: 'iife', target: 'es2020', outfile: 'format-fixture.js',
      globalName: 'FormatFixture', write: false, plugins: [browserBuildPolicy()],
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    const context = createContext({ TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView, Blob, URL, setTimeout, clearTimeout, crypto: webcrypto }, { codeGeneration: { strings: false, wasm: false } });
    runInContext(result.outputFiles[0].text, context);
    assert.equal(runInContext('Object.prototype.hasOwnProperty.call(globalThis, "setImmediate")', context), false);
    assert.equal(context.FormatFixture.JSZip.external.Promise, runInContext('Promise', context));
    return context.FormatFixture;
  })();
}

test('adapted browser ZIP exports and imports compressed XMind and XLSX, and writes DOCX', async () => {
  const api = await browserFormats();
  const document = api.createDocument('计划 🐈');
  document.map.root.children.push({ data: { text: '学习 & <练习>' }, children: [] });
  for (const kind of ['xmind', 'xlsx']) {
    const exported = await api.exportFile(kind, document);
    const imported = await api.importFile(`map.${kind}`, exported.data);
    assert.equal(imported.map.root.data.text, '计划 🐈');
    assert.equal(imported.map.root.children[0].data.text, '学习 & <练习>');
  }
  const output = await api.exportFile('docx', document);
  const docx = await api.JSZip.loadAsync(output.data);
  const xml = await docx.file('word/document.xml').async('string');
  assert.match(xml, /计划 🐈/);
  assert.match(xml, /学习 &amp; &lt;练习&gt;/);
});

test('adapted browser ZIP preserves promised inputs and asynchronous rejection', async () => {
  const { JSZip } = await browserFormats();
  const zip = new JSZip();
  // JSZip requires an explicit text encoding when the eventual value is promised.
  zip.file('unicode.txt', Promise.resolve('中文 🐈'), { binary: false });
  const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
  assert.equal(await loaded.file('unicode.txt').async('string'), '中文 🐈');
  const failed = new JSZip();
  failed.file('failed.txt', Promise.reject(new Error('input rejected')));
  await assert.rejects(failed.generateAsync({ type: 'uint8array' }), /input rejected/);
  await assert.rejects(JSZip.loadAsync(new Uint8Array([0, 1, 2])), /zip|central directory/i);
});

test('adapted browser imports retain compressed archive expansion limits', async () => {
  const api = await browserFormats();
  const bomb = new api.JSZip();
  bomb.file('content.json', ' '.repeat(17 * 1024 * 1024));
  const bytes: Uint8Array = await bomb.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  await assert.rejects(api.importFile('bomb.xmind', bytes), /大小|超限|限制/);
  const forged = bytes.slice();
  const view = new DataView(forged.buffer);
  for (let offset = 0; offset < forged.length - 46; offset++) {
    if (view.getUint32(offset, true) === 0x02014b50) view.setUint32(offset + 24, 10, true);
  }
  await assert.rejects(api.importFile('forged.xmind', forged), /超限|size mismatch/i);
});
