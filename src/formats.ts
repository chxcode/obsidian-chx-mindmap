import JSZip from 'jszip';
import manifest from '../manifest.json';
import LZString from 'lz-string';
import { xml2js, type Element } from 'xml-js';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { createDocument, parseDocument, serializeDocument, validateDocument, MAX_INPUT_BYTES, MAX_DEPTH, MAX_NODES, type MindMapDocument, type MapNode, type NodeData } from './model';
import { safeUrl } from './editor-utils';
import { openBoundedZip, decompressSmm } from './formats/compression';

export interface ExportedFile { data: Uint8Array | string; mime: string; extension: string; notice?: string }
const decoder = new TextDecoder('utf-8', { fatal: true });
const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const node = (text: string, data: Partial<NodeData> = {}): MapNode => ({ data: { ...data, text }, children: [] });
const plain = (item: MapNode): string => item.data.richText ? decodeEntities(item.data.text.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, '')).trim() : item.data.text;
const xmlEscape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;').replace(/\r/g, '&#13;').replace(/\n/g, '&#10;');
const markdownEscape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '&#10;').replace(/([\\`*_{}\[\]()#+.!|~-])/g, '\\$1');
const safeLink = (value: unknown): string | undefined =>
  typeof value === 'string' && /^(?:https?:|mailto:|obsidian:)/i.test(value) && !/[\u0000-\u0020]/.test(value) && safeUrl(value) ? value : undefined;

export function taskState(data: NodeData): boolean | undefined {
  if ('mwTask' in data) return typeof data.mwTask === 'boolean' ? data.mwTask : undefined;
  return typeof data.task?.done === 'boolean' ? data.task.done : undefined;
}

type ExportLink = (value: unknown) => string | undefined;

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, name: string) => {
    if (name[0] === '#') {
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] ?? all;
  });
}
function fromRoot(root: MapNode): MindMapDocument {
  const doc = createDocument(); doc.map.root = root; validateDocument(doc); return doc;
}
function walk(root: MapNode, action: (item: MapNode, depth: number, parentIndex: number | undefined, index: number) => void): void {
  let index = 0;
  const visit = (item: MapNode, depth: number, parentIndex?: number) => {
    const current = index++; action(item, depth, parentIndex, current);
    for (const child of item.children ?? []) visit(child, depth + 1, current);
  };
  visit(root, 0);
}

interface OutlineEntry { depth: number; text: string; data?: Partial<NodeData> }
function fromOutline(entries: OutlineEntry[], title: string): MindMapDocument {
  if (!entries.length) throw new Error('文件中没有可导入的节点');
  if (entries.length > MAX_NODES) throw new Error('节点数量超限');
  const roots: MapNode[] = [], stack: Array<{ depth: number; node: MapNode }> = [];
  for (const entry of entries) {
    if (!Number.isInteger(entry.depth) || entry.depth < 0 || entry.depth > MAX_DEPTH) throw new Error('大纲节点层级超限或无效');
    const item = node(entry.text, entry.data);
    while (stack.length && stack[stack.length - 1].depth >= entry.depth) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children!.push(item); else roots.push(item);
    stack.push({ depth: entry.depth, node: item });
  }
  if (roots.length === 1) return fromRoot(roots[0]);
  const root = node(title); root.children = roots; return fromRoot(root);
}

function importOutline(text: string, title: string, markdown: boolean): MindMapDocument {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const entries: OutlineEntry[] = [];
  let currentHeading = -1, fence: string | undefined, inFrontmatter = markdown && lines[0]?.trim() === '---';
  for (let i = inFrontmatter ? 1 : 0; i < lines.length; i++) {
    const line = lines[i];
    if (inFrontmatter) { if (line.trim() === '---') inFrontmatter = false; continue; }
    if (!line.trim()) continue;
    if (markdown) {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line);
      if (marker) { if (!fence) fence = marker[1][0]; else if (marker[1][0] === fence) fence = undefined; continue; }
      if (fence) continue;
      const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) { currentHeading = heading[1].length - 1; entries.push({ depth: currentHeading, text: decodeEntities(heading[2].replace(/\\([\\`*_{}\[\]()#+.!|~-])/g, '$1')) }); continue; }
    }
    const indent = /^\s*/.exec(line)![0].replace(/\t/g, '  ').length;
    const content = line.trim();
    const list = markdown ? /^(?:[-+*]|\d+[.)])\s+(.*)$/.exec(content) : null;
    if (markdown && !list) {
      // Prose is preserved as a note on the previous node; it does not create accidental peers.
      if (entries.length) {
        const prior = entries[entries.length - 1];
        prior.data = { ...prior.data, note: [prior.data?.note, content].filter(Boolean).join('\n') };
      } else entries.push({ depth: 0, text: decodeEntities(content) });
      continue;
    }
    let label = list ? list[1] : content;
    const task = /^\[([ xX])\]\s+(.*)$/.exec(label);
    if (task) label = task[2];
    entries.push({ depth: Math.floor(indent / 2) + (currentHeading < 0 ? 0 : currentHeading + 1), text: markdown ? decodeEntities(label.replace(/\\([\\`*_{}\[\]()#+.!|~-])/g, '$1')) : label, data: task ? { mwTask: task[1].toLowerCase() === 'x' } : undefined });
  }
  return fromOutline(entries, title);
}

function parseXml(text: string): Element {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) throw new Error('不支持含 DTD 或外部实体的 XML');
  // Bound structural complexity before constructing an XML tree.
  let depth = 0, count = 0;
  for (const match of text.matchAll(/<\/?[A-Za-z_][^>]*>/g)) {
    if (match[0].startsWith('</')) depth--; else if (!match[0].endsWith('/>')) depth++;
    if (++count > 200_000 || depth > MAX_DEPTH * 5 + 16) throw new Error('XML 节点数量或层级超限');
  }
  return xml2js(text, { compact: false, ignoreComment: true, ignoreInstruction: true, ignoreDoctype: true }) as Element;
}
const elements = (parent: Element, name?: string): Element[] => (parent.elements ?? []).filter(item => item.type === 'element' && (!name || item.name?.split(':').pop() === name));
const first = (parent: Element, name: string): Element | undefined => elements(parent, name)[0];
const textOf = (element?: Element): string => element ? (element.elements ?? []).map(item => item.type === 'text' ? String(item.text ?? '') : item.type === 'cdata' ? String(item.cdata ?? '') : textOf(item)).join('') : '';

function importXml(text: string, format: 'mm' | 'opml', title: string): MindMapDocument {
  const parsed = parseXml(text);
  let count = 0;
  const convert = (source: Element, depth: number): MapNode => {
    if (++count > MAX_NODES || depth > MAX_DEPTH) throw new Error('XML 导图节点数量或层级超限');
    const attrs = source.attributes ?? {};
    let label = attrs[format === 'mm' ? 'TEXT' : 'text'] ?? attrs.title;
    if (label === undefined && format === 'mm') label = textOf(elements(source, 'richcontent').find(item => item.attributes?.TYPE === 'NODE'));
    if (typeof label !== 'string') throw new Error('XML 节点缺少文本');
    const item = node(label);
    const link = safeLink(attrs[format === 'mm' ? 'LINK' : 'url'] ?? attrs.htmlUrl);
    if (link) item.data.hyperlink = link;
    const note = format === 'mm' ? textOf(elements(source, 'richcontent').find(item => item.attributes?.TYPE === 'NOTE')) : attrs._note;
    if (note) item.data.note = String(note);
    item.children = elements(source, format === 'mm' ? 'node' : 'outline').map(child => convert(child, depth + 1));
    return item;
  };
  if (format === 'mm') {
    const map = first(parsed, 'map');
    const root = map && first(map, 'node');
    if (!root) throw new Error('FreeMind 文件缺少根节点');
    return fromRoot(convert(root, 0));
  }
  const opml = first(parsed, 'opml'), body = opml && first(opml, 'body');
  const roots = body ? elements(body, 'outline').map(item => convert(item, 0)) : [];
  if (!roots.length) throw new Error('OPML 文件中没有节点');
  if (roots.length === 1) return fromRoot(roots[0]);
  const root = node(textOf(opml && first(first(opml, 'head') ?? {}, 'title')) || title); root.children = roots;
  return fromRoot(root);
}

function exportXml(doc: MindMapDocument, format: 'mm' | 'opml', linkForExport: ExportLink): string {
  const visit = (item: MapNode): string => {
    const label = xmlEscape(plain(item)), link = linkForExport(item.data.hyperlink);
    if (format === 'mm') return `<node TEXT="${label}"${link ? ` LINK="${xmlEscape(link)}"` : ''}>${item.data.note ? `<richcontent TYPE="NOTE"><html><body><p>${xmlEscape(String(item.data.note))}</p></body></html></richcontent>` : ''}${(item.children ?? []).map(visit).join('')}</node>`;
    return `<outline text="${label}"${link ? ` type="link" url="${xmlEscape(link)}"` : ''}${item.data.note ? ` _note="${xmlEscape(String(item.data.note))}"` : ''}>${(item.children ?? []).map(visit).join('')}</outline>`;
  };
  const content = visit(doc.map.root);
  return `<?xml version="1.0" encoding="UTF-8"?>\n` + (format === 'mm' ? `<map version="1.0.1">${content}</map>` : `<opml version="2.0"><head><title>${xmlEscape(plain(doc.map.root))}</title></head><body>${content}</body></opml>`);
}

async function importXmind(bytes: Uint8Array, onNotice?: (text: string) => void): Promise<MindMapDocument> {
  const zip = await openBoundedZip(bytes);
  const modern = zip.file('content.json');
  let count = 0, floating = 0;
  const markFloating = (item: MapNode, position?: { x?: unknown; y?: unknown }): MapNode => {
    floating++;
    item.data.mwXmindFloating = true;
    if (position && typeof position.x === 'number' && Number.isFinite(position.x) &&
        typeof position.y === 'number' && Number.isFinite(position.y)) {
      item.data.mwXmindPosition = { x: position.x, y: position.y };
    }
    return item;
  };
  const makeDocument = (roots: MapNode[]) => {
    if (!roots.length) throw new Error('XMind 文件中没有节点');
    const root = roots.length === 1 ? roots[0] : node('XMind 工作表');
    if (roots.length > 1) root.children = roots;
    const doc = fromRoot(root);
    if (floating) onNotice?.(`已将 ${floating} 个 XMind 浮动主题作为分支显示，导回 XMind 时恢复浮动主题。`);
    return doc;
  };
  if (modern) {
    const sheets: unknown = JSON.parse(await modern.async('string'));
    if (!Array.isArray(sheets) || !sheets.length) throw new Error('XMind 缺少工作表');
    const convert = (topic: unknown, depth: number): MapNode => {
      if (++count > MAX_NODES || depth > MAX_DEPTH) throw new Error('XMind 节点数量或层级超限');
      if (!isRecord(topic) || typeof topic.title !== 'string') throw new Error('XMind 节点缺少有效标题');
      const item = node(topic.title);
      if (typeof topic.id === 'string') item.data.uid = topic.id;
      const link = safeLink(topic.href); if (link) item.data.hyperlink = link;
      if (typeof topic.notes?.plain?.content === 'string') item.data.note = topic.notes.plain.content;
      if (Array.isArray(topic.labels)) item.data.tag = topic.labels.filter((label: unknown) => typeof label === 'string');
      const attached = topic.children?.attached ?? [];
      const detached = topic.children?.detached ?? [];
      if (!Array.isArray(attached) || !Array.isArray(detached)) throw new Error('XMind 子节点格式无效');
      item.children = [
        ...attached.map(child => convert(child, depth + 1)),
        ...detached.map(child => markFloating(convert(child, depth + 1), child.position)),
      ];
      return item;
    };
    const roots = sheets.map(sheet => {
      if (!isRecord(sheet)) throw new Error('XMind 工作表无效');
      return convert(sheet.rootTopic, sheets.length > 1 ? 1 : 0);
    });
    return makeDocument(roots);
  }
  const legacy = zip.file('content.xml') ?? zip.file('/content.xml');
  if (!legacy) throw new Error('XMind 压缩包缺少 content.json / content.xml');
  const parsed = parseXml(await legacy.async('string'));
  const content = first(parsed, 'xmap-content');
  if (!content) throw new Error('旧版 XMind 文档格式无效');
  const convert = (topic: Element, depth: number): MapNode => {
    if (++count > MAX_NODES || depth > MAX_DEPTH) throw new Error('XMind 节点数量或层级超限');
    const title = first(topic, 'title'); if (!title) throw new Error('XMind 节点缺少标题');
    const item = node(textOf(title));
    const uid = topic.attributes?.id; if (typeof uid === 'string') item.data.uid = uid;
    const link = safeLink(topic.attributes?.['xlink:href']); if (link) item.data.hyperlink = link;
    const notes = first(topic, 'notes'); if (notes) item.data.note = textOf(first(notes, 'plain') ?? notes);
    const labels = first(topic, 'labels'); if (labels) item.data.tag = elements(labels, 'label').map(textOf);
    const children = first(topic, 'children');
    for (const group of children ? elements(children, 'topics') : []) {
      const type = group.attributes?.type;
      if (type && type !== 'attached' && type !== 'detached') continue;
      for (const child of elements(group, 'topic')) {
        const branch = convert(child, depth + 1);
        if (type === 'detached') {
          const position = first(child, 'position')?.attributes;
          markFloating(branch, position && { x: Number(position.x), y: Number(position.y) });
        }
        item.children!.push(branch);
      }
    }
    return item;
  };
  const roots = elements(content, 'sheet').map(sheet => {
    const topic = first(sheet, 'topic'); if (!topic) throw new Error('XMind 工作表缺少根节点'); return convert(topic, 0);
  });
  return makeDocument(roots);
}

async function exportXmind(doc: MindMapDocument, linkForExport: ExportLink): Promise<Uint8Array> {
  let index = 0;
  const convert = (item: MapNode): Record<string, any> => {
    const topic: Record<string, any> = { id: `chx-mindmap-topic-${index++}`, class: 'topic', title: plain(item), structureClass: 'org.xmind.ui.logic.right', children: { attached: [] } };
    for (const child of item.children ?? []) {
      const branch = convert(child);
      if (child.data.mwXmindFloating === true) {
        const pos = child.data.mwXmindPosition;
        if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y)) branch.position = { x: pos.x, y: pos.y };
        (topic.children.detached ??= []).push(branch);
      } else topic.children.attached.push(branch);
    }
    const link = linkForExport(item.data.hyperlink); if (link) topic.href = link;
    if (item.data.note) topic.notes = { plain: { content: String(item.data.note) } };
    if (Array.isArray(item.data.tag)) topic.labels = item.data.tag.map((tag: any) => typeof tag === 'string' ? tag : String(tag.text ?? '')).filter(Boolean);
    return topic;
  };
  const sheetId = 'chx-mindmap-sheet-1';
  const zip = new JSZip();
  zip.file('content.json', JSON.stringify([{ id: sheetId, class: 'sheet', title: plain(doc.map.root), rootTopic: convert(doc.map.root), extensions: [], topicPositioning: 'fixed', topicOverlapping: 'overlap', coreVersion: '2.100.0' }]));
  zip.file('metadata.json', JSON.stringify({ creator: { name: manifest.name, version: manifest.version }, dataStructureVersion: '2', activeSheetId: sheetId }));
  zip.file('manifest.json', JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } }));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

async function importSpreadsheet(bytes: Uint8Array, title: string): Promise<MindMapDocument> {
  const zip = await openBoundedZip(bytes);
  const workbookFile = zip.file('xl/workbook.xml');
  if (!workbookFile) throw new Error('XLSX 缺少工作簿');
  const workbook = first(parseXml(await workbookFile.async('string')), 'workbook');
  const firstSheet = workbook && first(first(workbook, 'sheets') ?? {}, 'sheet');
  if (!firstSheet) throw new Error('电子表格为空');
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const relationships = zip.file('xl/_rels/workbook.xml.rels');
  if (relationships) {
    const relations = first(parseXml(await relationships.async('string')), 'Relationships');
    const relation = relations && elements(relations, 'Relationship').find(item => item.attributes?.Id === firstSheet.attributes?.['r:id']);
    const target = relation?.attributes?.Target;
    if (relation?.attributes?.TargetMode === 'External' || typeof target !== 'string' || target.includes('..') || target.includes('\\') || /[?#]/.test(target)) throw new Error('电子表格工作表路径无效');
    sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  }
  const shared: string[] = [];
  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const sst = first(parseXml(await sharedFile.async('string')), 'sst');
    if (!sst) throw new Error('XLSX 共享字符串格式无效');
    for (const item of elements(sst, 'si')) {
      if (shared.length >= MAX_NODES * 5) throw new Error('电子表格文本数量超限');
      shared.push(textOf(item));
    }
  }
  const sheetFile = zip.file(sheetPath);
  if (!sheetFile) throw new Error('XLSX 缺少第一工作表');
  const worksheet = first(parseXml(await sheetFile.async('string')), 'worksheet');
  const sheetData = worksheet && first(worksheet, 'sheetData');
  if (!sheetData) throw new Error('电子表格缺少数据');
  const rows: string[][] = [];
  const addresses = new Set<string>();
  for (const row of elements(sheetData, 'row')) {
    if (rows.length > MAX_NODES) throw new Error('电子表格行数超限');
    const rowIndex = Number(row.attributes?.r ?? rows.length + 1);
    if (!Number.isInteger(rowIndex) || rowIndex < 1 || rowIndex > MAX_NODES + 1) throw new Error('电子表格行号超限');
    const values: string[] = [];
    for (const cell of elements(row, 'c')) {
      const address = cell.attributes?.r;
      if (typeof address !== 'string' || !/^[A-Z]{1,3}[1-9][0-9]*$/.test(address)) throw new Error('电子表格单元格地址无效');
      if (addresses.has(address)) throw new Error('电子表格包含重复单元格地址');
      addresses.add(address);
      const parts = /^([A-Z]+)(\d+)$/.exec(address)!;
      let column = 0; for (const char of parts[1]) column = column * 26 + char.charCodeAt(0) - 64;
      if (column > MAX_DEPTH + 3 || Number(parts[2]) !== rowIndex) throw new Error('电子表格列数超限或地址不匹配');
      const cellType = cell.attributes?.t;
      const value = textOf(first(cell, 'v'));
      if (cellType === 's') {
        const key = Number(value);
        if (!Number.isInteger(key) || key < 0 || key >= shared.length) throw new Error('电子表格共享文本索引无效');
        values[column - 1] = shared[key];
      } else if (cellType === 'inlineStr') values[column - 1] = textOf(first(cell, 'is'));
      else if (cellType === 'e') values[column - 1] = '';
      else values[column - 1] = value; // Formula cells use saved values only; formulas are never interpreted.
    }
    if (values.some(value => value !== '' && value !== undefined)) rows.push(values);
  }
  const entries: OutlineEntry[] = [];
  const depthFormat = /^(?:depth|level|层级|深度)$/i.test(String(rows[0]?.[0] ?? '').trim());
  for (const row of rows.slice(depthFormat ? 1 : 0)) {
    if (depthFormat) {
      if (row[0] === undefined || row[0].trim() === '' || row[1] === undefined) throw new Error('电子表格层级或标题缺失');
      entries.push({ depth: Number(row[0]), text: row[1], data: row[2] ? { note: row[2] } : undefined });
    } else {
      const depth = row.findIndex(value => value !== '' && value !== undefined);
      if (depth >= 0) entries.push({ depth, text: row[depth] });
    }
  }
  return fromOutline(entries, title);
}

async function exportSpreadsheet(doc: MindMapDocument): Promise<Uint8Array> {
  const rows: Array<Array<string | number>> = [['Depth', 'Text', 'Note']];
  walk(doc.map.root, (item, depth) => rows.push([depth, plain(item), String(item.data.note ?? '')]));
  const sheet = rows.map((row, index) => `<row r="${index + 1}">${row.map((value, column) => {
    const address = String.fromCharCode(65 + column) + (index + 1);
    return typeof value === 'number' ? `<c r="${address}"><v>${value}</v></c>` : `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const zip = new JSZip();
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  zip.file('[Content_Types].xml', xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', xml + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Outline" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', xml + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="9" customWidth="1"/><col min="2" max="3" width="55" customWidth="1"/></cols><sheetData>${sheet}</sheetData></worksheet>`);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function importSmmMarkdown(text: string): MindMapDocument {
  const fences = Array.from(text.matchAll(/(?:^|\n)[ \t]*```([^\n]*)\n([\s\S]*?)\n[ \t]*```/g));
  const metadata = fences.filter(match => match[1].trim().toLowerCase() === 'metadata');
  const candidates = (metadata.length ? metadata : fences.filter(match => ['smm', 'json', ''].includes(match[1].trim().toLowerCase()))).map(match => match[2]);
  if (!candidates.length) candidates.push(text);
  let last: unknown;
  for (const candidate of candidates) {
    try { return parseDocument(candidate.trim()); } catch (error) { last = error; }
    for (const encoding of ['base64', 'utf16'] as const) {
      try { return parseDocument(decompressSmm(encoding === 'base64' ? candidate.trim() : candidate, encoding)); } catch (error) {
        if (error instanceof Error && error.message.includes('超限')) throw error;
        last = error;
      }
    }
  }
  throw new Error(`无法读取 SMM Markdown 数据：${last instanceof Error ? last.message : '格式不受支持'}`);
}

export async function importFile(name: string, bytes: Uint8Array, onNotice?: (text: string) => void): Promise<MindMapDocument> {
  if (bytes.length > MAX_INPUT_BYTES) throw new Error('导入文件大小超限（16 MiB）');
  const lower = name.toLowerCase(), extension = lower.split('.').pop();
  const title = name.replace(/\.[^.]+$/, '');
  if (extension === 'xmind') return importXmind(bytes, onNotice);
  if (extension === 'xlsx') return importSpreadsheet(bytes, title);
  if (!['chxmap', 'mindweave', 'json', 'smm', 'md', 'markdown', 'txt', 'mm', 'opml'].includes(extension ?? '')) throw new Error(`不支持的导入格式：${extension ?? name}`);
  const text = decoder.decode(bytes);
  if (lower.endsWith('.smm.md')) return importSmmMarkdown(text);
  if (extension === 'chxmap' || extension === 'mindweave' || extension === 'json' || extension === 'smm') return parseDocument(text);
  if (extension === 'mm' || extension === 'opml') return importXml(text, extension, title);
  return importOutline(text, title, extension !== 'txt');
}

export async function exportFile(format: string, doc: MindMapDocument, resolveLink?: (url: string) => string): Promise<ExportedFile> {
  validateDocument(doc);
  const requested = format.toLowerCase().replace(/^\./, '');
  const kind = ({ markdown: 'md', freemind: 'mm', mmd: 'mermaid', text: 'txt' } as Record<string, string>)[requested] ?? requested;
  const result = (data: string | Uint8Array, mime: string, extension = kind): ExportedFile => ({ data, mime, extension });
  if (kind === 'chxmap' || kind === 'json') return result(serializeDocument(doc), 'application/json');
  if (kind === 'smm') return result(JSON.stringify(doc.map, null, 2), 'application/json');
  if (kind === 'smm.md') return result('---\ntags:\n  - simplemindmap\n---\n\n# metadata\n```metadata\n' + LZString.compressToBase64(JSON.stringify(doc.map)) + '\n```\n', 'text/markdown');
  if (kind === 'md' || kind === 'txt') {
    const lines: string[] = [];
    const taskRoot = taskState(doc.map.root.data) !== undefined;
    walk(doc.map.root, (item, depth) => {
      const label = plain(item);
      if (kind === 'txt') {
        lines.push('  '.repeat(depth) + label.replace(/\n/g, ' '));
        return;
      }
      const prefix = depth === 0 && !taskRoot ? '# ' : '  '.repeat(taskRoot ? depth : depth - 1) + '- ';
      const task = taskState(item.data);
      const checkbox = task === undefined ? '' : task ? '[x] ' : '[ ] ';
      lines.push(prefix + checkbox + markdownEscape(label));
    });
    return result(lines.join('\n') + '\n', kind === 'md' ? 'text/markdown' : 'text/plain');
  }
  if (kind === 'mm' || kind === 'opml' || kind === 'xmind') {
    let localLinks = 0, invalidLinks = 0;
    const linkForExport: ExportLink = value => {
      if (typeof value !== 'string' || !value) return undefined;
      if (value.startsWith('vault://')) {
        try {
          const path = decodeURIComponent(value.slice(8));
          if (path && !/^[\/]|[\\\u0000-\u001f\u007f]/.test(path) && !path.split('/').includes('..')) {
            const encoded = encodeURIComponent(path);
            const resolved = resolveLink ? resolveLink('vault://' + encoded) : 'obsidian://open?file=' + encoded;
            if (/^obsidian:\/\/open\?/i.test(resolved) && safeLink(resolved)) {
              localLinks++;
              return resolved;
            }
          }
        } catch { /* Malformed percent encoding is reported with unsupported links. */ }
      } else if (safeLink(value)) return value;
      invalidLinks++;
      return undefined;
    };
    const file = kind === 'xmind'
      ? result(await exportXmind(doc, linkForExport), 'application/vnd.xmind.workbook')
      : result(exportXml(doc, kind, linkForExport), 'application/xml');
    const notices: string[] = [];
    if (localLinks) notices.push(`${localLinks} 个库内链接已转为 Obsidian 打开链接`);
    if (invalidLinks) notices.push(`${invalidLinks} 个无效或不支持的链接已略过`);
    if (notices.length) file.notice = notices.join('；');
    return file;
  }
  if (kind === 'xlsx') return result(await exportSpreadsheet(doc), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  if (kind === 'html') {
    const render = (item: MapNode): string => `<li><span>${xmlEscape(plain(item))}</span>${item.data.note ? `<p>${xmlEscape(String(item.data.note))}</p>` : ''}${item.children?.length ? `<ul>${item.children.map(render).join('')}</ul>` : ''}</li>`;
    return result(`<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${xmlEscape(plain(doc.map.root))}</title><style>body{font:16px/1.7 system-ui;max-width:960px;margin:40px auto;padding:0 24px;color:#24304a;background:#f7f8fc}li{margin:10px 0}li>span{font-weight:600}p{white-space:pre-wrap;color:#58657d}ul{padding-left:28px}</style></head><body><ul>${render(doc.map.root)}</ul></body></html>`, 'text/html');
  }
  if (kind === 'mermaid') {
    const lines = ['flowchart LR'];
    walk(doc.map.root, (item, _depth, parent, index) => {
      const label = Array.from(plain(item)).map(char => /[\p{L}\p{N} ]/u.test(char) ? char : `#${char.codePointAt(0)};`).join('');
      lines.push(`  n${index}["${label}"]`);
      if (parent !== undefined) lines.push(`  n${parent} --> n${index}`);
    });
    return result(lines.join('\n') + '\n', 'text/plain', 'mmd');
  }
  if (kind === 'docx') {
    const paragraphs: Paragraph[] = [];
    walk(doc.map.root, (item, depth) => {
      paragraphs.push(new Paragraph({ children: [new TextRun({ text: plain(item), bold: depth < 2, size: depth === 0 ? 36 : 24 })], indent: { left: Math.min(depth, 12) * 360 }, spacing: { after: 120 } }));
      if (item.data.note) paragraphs.push(new Paragraph({ text: String(item.data.note), indent: { left: Math.min(depth, 12) * 360 + 180 } }));
    });
    const document = new Document({ creator: 'ChxMindMap', title: plain(doc.map.root), sections: [{ children: paragraphs }] });
    return result(new Uint8Array(await (await Packer.toBlob(document)).arrayBuffer()), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }
  throw new Error(`不支持的导出格式：${format}`);
}
