import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));

function staticString(node, constants) {
  if (!node) return undefined;
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isIdentifier(node)) return constants.get(node.text);
  if (ts.isParenthesizedExpression(node)) return staticString(node.expression, constants);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(node.left, constants), right = staticString(node.right, constants);
    if (left !== undefined && right !== undefined) return left + right;
  }
  return undefined;
}

function memberName(node, constants) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node)) return staticString(node.argumentExpression, constants);
  return undefined;
}

/** Scan executable AST nodes, ignoring comments, notices, and ordinary strings. */
export function findForbiddenRuntimeCode(source, filename = 'bundle.js') {
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (file.parseDiagnostics.length) throw new Error(`Cannot parse bundle: ${filename}`);
  const constants = new Map(), dynamicAliases = new Set(['Function', 'eval']);
  const globals = new Set(['globalThis', 'window', 'self', 'global']);
  const dynamicTarget = node => {
    if (ts.isParenthesizedExpression(node)) return dynamicTarget(node.expression);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.CommaToken) return dynamicTarget(node.right);
    if (ts.isIdentifier(node)) return dynamicAliases.has(node.text);
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const name = memberName(node, constants);
      if (['call', 'apply', 'bind'].includes(name)) return dynamicTarget(node.expression);
      return ['Function', 'eval'].includes(name) && ts.isIdentifier(node.expression) && globals.has(node.expression.text);
    }
    return false;
  };
  // Dependencies sometimes alias the Function constructor (for example $Function).
  // Iterate so declarations written before another alias are also covered.
  for (let pass = 0; pass < 3; pass++) {
    const collect = node => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        const value = staticString(node.initializer, constants);
        if (value !== undefined) constants.set(node.name.text, value);
        if (dynamicTarget(node.initializer)) dynamicAliases.add(node.name.text);
      }
      ts.forEachChild(node, collect);
    };
    collect(file);
  }
  const found = [];
  const visit = node => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const target = node.expression;
      const name = ts.isIdentifier(target) ? target.text : memberName(target, constants);
      let reason;
      if (dynamicTarget(target)) reason = 'dynamic string execution';
      if (name === 'createElement' || name === 'createElementNS') {
        const tag = staticString(node.arguments?.[name === 'createElementNS' ? 1 : 0], constants);
        if (tag?.toLowerCase() === 'script') reason = 'script element creation';
      }
      if (['setTimeout', 'setInterval', 'setImmediate'].includes(name) && staticString(node.arguments?.[0], constants) !== undefined) reason = 'string timer handler';
      if (name === 'importScripts') reason = 'runtime script loading';
      if (reason) {
        const position = file.getLineAndCharacterOfPosition(node.getStart(file));
        found.push({ reason, line: position.line + 1, column: position.character + 1 });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

export function assertBundlePolicy(source, filename = 'bundle.js') {
  const found = findForbiddenRuntimeCode(source, filename);
  if (found.length) throw new Error(`${filename} violates build policy:\n${found.map(item => `${item.line}:${item.column}: ${item.reason}`).join('\n')}`);
}

const adaptedFiles = [
  ['simple-mind-map', '0.14.0-fix.3', 'src/core/render/node/nodeModifyWidth.js', 'c77ccd1dcd8f8b1c55b6efe250ee73873a1bb415ae295f36fb6b32bb85cc9e38'],
  ['jszip', '3.10.1', 'lib/external.js', '982fed36a600668223d1d0ce8c446f87ccd1f82634df18f206b4a2f4096e31c7'],
  ['jszip', '3.10.1', 'lib/utils.js', 'c77e896a1e47b44939e9dcdc2e05275fd83c1d69ee252089f9a1f44ba8c5cd1d'],
  ['docx', '9.5.1', 'dist/index.mjs', '605e47c33d9098024f8d27f032b643e62542aa7c70f0e531f71b0edc6e5fcda7'],
  ['lodash.clonedeep', '4.5.0', 'index.js', '43e8e3a411bc763300082c0cefe036ef344cd5fb840b6649d878338a3ec2bc02'],
  ['lodash.isequal', '4.5.0', 'index.js', 'e552928a511748303101cfd03826a777cfa359eade6a4a60f92c923edbf9184c'],
  ['lodash-es', '4.18.1', '_root.js', 'df58ff96c454ca91ace20d20e6af49b354c70dfba7e737adc00cd23e8ff77168'],
];

function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Dependency adapter no longer matches exactly; review the upstream source before building.');
  return source.replace(before, after);
}

/** Modern Obsidian provides ES2020: no IE task scheduler or string compiler is needed. */
export function adaptDependencySource(name, version, relativePath, source) {
  const expected = adaptedFiles.find(row => row[0] === name && row[2] === relativePath);
  if (!expected || expected[1] !== version || createHash('sha256').update(source).digest('hex') !== expected[3]) {
    throw new Error(`Unreviewed dependency source: ${name}@${version}/${relativePath}`);
  }
  if (name === 'simple-mind-map') {
    const idleListeners = [
      '  this.onDragMousemoveHandle = this.onDragMousemoveHandle.bind(this)',
      "  window.addEventListener('mousemove', this.onDragMousemoveHandle)",
      '  this.onDragMouseupHandle = this.onDragMouseupHandle.bind(this)',
      "  window.addEventListener('mouseup', this.onDragMouseupHandle)",
      "  this.mindMap.on('node_mouseup', this.onDragMouseupHandle)",
    ].join('\n');
    const withoutIdleListeners = replaceOnce(source, idleListeners, '');
    const handle = replaceOnce(withoutIdleListeners, '      this.isDragHandleMousedown = true',
      '      this.isDragHandleMousedown = true\n      beginNodeWidthDrag(this)');
    return 'import {beginNodeWidthDrag} from "chx-node-width-drag";\n' +
      replaceOnce(handle, "    node.on('mousedown', e => {", "    node.on('mousedown', e => {\n      if (this.isDragHandleMousedown || e.button !== 0) return");
  }
  if (name === 'jszip' && relativePath === 'lib/external.js') return 'module.exports = { Promise: globalThis.Promise };\n';
  if (name === 'jszip') return replaceOnce(source, 'require("setimmediate");', 'var setImmediate = require("chx-build-scheduler");');
  if (name.startsWith('lodash')) return replaceOnce(source, "Function('return this')()", 'globalThis');

  // DOCX's release file bundles an entire historical browserified JSZip.
  // Remove that complete module, then import the same reviewed JSZip used by us.
  const file = ts.createSourceFile('docx.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const names = ['jszip_min', 'hasRequiredJszip_min', 'requireJszip_min', 'jszip_minExports', 'JSZip'];
  const declarations = file.statements.filter(statement => {
    if (ts.isFunctionDeclaration(statement)) return names.includes(statement.name?.text);
    return ts.isVariableStatement(statement) && statement.declarationList.declarations.length === 1 &&
      ts.isIdentifier(statement.declarationList.declarations[0].name) && names.includes(statement.declarationList.declarations[0].name.text);
  });
  if (declarations.length !== names.length || declarations.some((statement, index) => file.statements.indexOf(statement) !== file.statements.indexOf(declarations[0]) + index)) {
    throw new Error('DOCX embedded JSZip module boundaries changed.');
  }
  let adapted = source.slice(0, declarations[0].getStart(file)) + 'import JSZip from "jszip";\n' + source.slice(declarations.at(-1).end);
  adapted = replaceOnce(adapted,
    '  var implementation2 = requireImplementation();\n  functionBind = Function.prototype.bind || implementation2;',
    '  functionBind = Function.prototype.bind;');
  adapted = replaceOnce(adapted, 'return Function("return function*() {}")();', 'return function* () {};');
  adapted = replaceOnce(adapted,
    '  var getEvalledConstructor = function(expressionSyntax) {\n    try {\n      return $Function(\'"use strict"; return (\' + expressionSyntax + ").constructor;")();\n    } catch (e) {\n    }\n  };',
    '  var getEvalledConstructor = function(expressionSyntax) {\n    switch (expressionSyntax) {\n      case "async function () {}": return (async function () {}).constructor;\n      case "function* () {}": return (function* () {}).constructor;\n      case "async function* () {}": return (async function* () {}).constructor;\n      default: throw new TypeError("Unsupported intrinsic syntax");\n    }\n  };');
  return adapted;
}

export function browserBuildPolicy() {
  return {
    name: 'modern-obsidian-build-policy',
    async setup(build) {
      const targets = new Map(), roots = new Map();
      for (const [name, version, relativePath] of adaptedFiles) {
        let root = path.dirname(require.resolve(name));
        while (JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8').catch(() => '{}')).name !== name) {
          const parent = path.dirname(root);
          if (parent === root) throw new Error(`Cannot locate dependency: ${name}`);
          root = parent;
        }
        const installed = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
        if (installed.version !== version) throw new Error(`Unreviewed dependency version: ${name}@${installed.version}`);
        roots.set(name, root);
        targets.set(path.join(root, relativePath), { name, version, relativePath });
      }
      build.onResolve({ filter: /^jszip$/ }, () => ({ path: path.join(roots.get('jszip'), 'lib/index.js') }));
      build.onResolve({ filter: /^chx-node-width-drag$/ }, () => ({ path: path.join(scriptDirectory, 'node-width-drag.mjs') }));
      build.onResolve({ filter: /^chx-build-scheduler$/ }, () => ({ path: path.join(scriptDirectory, 'build-policy-scheduler.cjs') }));
      // Matches the existing browser distribution, which has no Node stream adapter.
      build.onResolve({ filter: /^readable-stream$/ }, args => args.importer.startsWith(roots.get('jszip') + path.sep) ? { path: 'no-node-stream', namespace: 'chx-build-policy' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'chx-build-policy' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
      build.onLoad({ filter: /\.[cm]?js$/ }, async args => {
        const target = targets.get(args.path);
        if (!target) return;
        return { contents: adaptDependencySource(target.name, target.version, target.relativePath, await fs.readFile(args.path, 'utf8')), loader: 'js', resolveDir: path.dirname(args.path) };
      });
      build.onEnd(async result => {
        if (result.errors.length) return;
        const files = result.outputFiles?.filter(file => file.path.endsWith('.js'));
        if (files) {
          for (const file of files) assertBundlePolicy(file.text, file.path);
        } else if (build.initialOptions.outfile?.endsWith('.js')) {
          assertBundlePolicy(await fs.readFile(build.initialOptions.outfile, 'utf8'), build.initialOptions.outfile);
        } else throw new Error('Build policy requires JavaScript output to inspect.');
      });
    },
  };
}
