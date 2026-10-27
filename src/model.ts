/** Native documents retain every JSON field so newer engine metadata survives saves. */
export interface NodeData { text: string; uid?: string; note?: string; hyperlink?: string; [key: string]: any }
export interface MapNode { data: NodeData; children?: MapNode[]; [key: string]: any }
export interface MindMapDocument { schemaVersion: 1; map: any; [key: string]: unknown }
export const MAX_INPUT_BYTES = 16 * 1024 * 1024;
export const MAX_NODES = 20_000;
export const MAX_DEPTH = 128;

const record = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Reject unsafe object keys and non-JSON/cyclic values before passing data to the engine. */
function validateJson(value: unknown): void {
  const pending: Array<[unknown, number]> = [[value, 0]];
  const seen = new Set<object>();
  let properties = 0;
  while (pending.length) {
    const [item, depth] = pending.pop()!;
    if (depth > MAX_DEPTH * 3 + 16) throw new Error('文档层级超限');
    if (++properties > 1_000_000) throw new Error('文档属性数量超限');
    if (item === null || typeof item === 'string' || typeof item === 'boolean') continue;
    if (typeof item === 'number' && Number.isFinite(item)) continue;
    if (typeof item !== 'object') throw new Error('文档包含非 JSON 数据');
    if (seen.has(item)) throw new Error('文档包含循环或重复对象引用');
    seen.add(item);
    for (const [key, child] of Object.entries(item)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('文档包含不安全的属性名');
      pending.push([child, depth + 1]);
    }
  }
}

export function validateDocument(doc: MindMapDocument): void {
  validateJson(doc);
  if (!record(doc) || doc.schemaVersion !== 1 || !record(doc.map)) throw new Error('不支持的文档版本或格式');
  const pending: Array<[unknown, number]> = [[doc.map.root, 0]];
  let count = 0;
  while (pending.length) {
    const [node, depth] = pending.pop()!;
    if (depth > MAX_DEPTH) throw new Error(`节点层级超限（${MAX_DEPTH}）`);
    if (++count > MAX_NODES) throw new Error(`节点数量超限（${MAX_NODES}）`);
    if (!record(node) || !record(node.data) || typeof node.data.text !== 'string') throw new Error('无效节点：data.text 必须是字符串');
    if (node.children !== undefined && !Array.isArray(node.children)) throw new Error('无效节点：children 必须是数组');
    for (const child of node.children ?? []) pending.push([child, depth + 1]);
  }
}

export function createDocument(title = '中心主题'): MindMapDocument {
  return { schemaVersion: 1, map: { root: { data: { text: title }, children: [] }, layout: 'logicalStructure', theme: { template: 'default', config: {} } } };
}

export function parseDocument(text: string): MindMapDocument {
  if (text.length > MAX_INPUT_BYTES || new TextEncoder().encode(text).length > MAX_INPUT_BYTES) throw new Error('文档大小超限（16 MiB）');
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!record(value)) throw new Error('无效的思维导图文档');
  let doc: MindMapDocument;
  if ('schemaVersion' in value) {
    if (value.schemaVersion !== 1) throw new Error(`不支持的文档版本：${String(value.schemaVersion)}`);
    doc = value as MindMapDocument;
  } else if ('root' in value) {
    doc = { schemaVersion: 1, map: value };
  } else if ('data' in value) {
    // The public engine also exports a bare root tree when full-data export is disabled.
    doc = { schemaVersion: 1, map: { root: value } };
  } else throw new Error('文档缺少 root 节点');
  validateDocument(doc);
  return doc;
}

export function serializeDocument(doc: MindMapDocument): string {
  validateDocument(doc);
  const text = JSON.stringify(doc, null, 2) + '\n';
  if (new TextEncoder().encode(text).length > MAX_INPUT_BYTES) throw new Error('文档大小超限（16 MiB）');
  return text;
}
