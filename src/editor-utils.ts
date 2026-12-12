export interface FlattenedNode { node: any; depth: number; index: string }
export interface RenderSanitizeOptions { allowRemoteImages?: boolean }

/** This checks navigation URLs, not image sources or HTML markup. */
export function safeUrl(value: string): boolean {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f\\]/.test(value)) return false;
  const text = value.trim();
  try {
    const url = new URL(text);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return /^https?:\/\//i.test(text) && !!url.hostname;
    }
    return ['mailto:', 'obsidian:', 'vault:'].includes(url.protocol) && !!(url.hostname || url.pathname);
  } catch {
    return false;
  }
}

/** The visited set also makes malformed cyclic inputs safe to inspect. */
export function flattenNodes(root: any): FlattenedNode[] {
  if (!root || typeof root !== 'object') return [];
  const result: FlattenedNode[] = [];
  const stack: FlattenedNode[] = [{ node: root, depth: 0, index: '1' }];
  const seen = new Set<object>();
  while (stack.length) {
    const item = stack.pop()!;
    if (!item.node || typeof item.node !== 'object' || seen.has(item.node)) continue;
    seen.add(item.node);
    result.push(item);
    if (!Array.isArray(item.node.children)) continue;
    for (let n = item.node.children.length - 1; n >= 0; n--) {
      stack.push({ node: item.node.children[n], depth: item.depth + 1, index: `${item.index}.${n + 1}` });
    }
  }
  return result;
}

const entities: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', bull: '•',
};

/** Text extraction only. Its output must be rendered as text, never as HTML. */
export function plainText(html: string): string {
  return String(html ?? '')
    .replace(/<!--[^]*?(?:-->|$)/g, '')
    .replace(/<(script|style)\b[^>]*>[^]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|pre|tr)\s*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name: string) => {
      if (name[0] !== '#') return entities[name.toLowerCase()] ?? match;
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '�';
    })
    .replace(/\r\n?/g, '\n')
    .trim();
}

function originalText(data: any): string {
  if (typeof data.mwOriginalText === 'string') return data.mwOriginalText;
  if (typeof data.mwOriginalLineText === 'string') return data.mwOriginalLineText;
  return typeof data.text === 'string' ? data.text : '';
}

const firstBlock = /^(\s*<(?:p|div|h[1-6])\b[^>]*>)/i;

function prefixText(text: string, prefix: string, richText: boolean, remove = false): string {
  const match = richText ? text.match(firstBlock) : null;
  const offset = match ? match[0].length : 0;
  if (remove) return text.slice(offset).startsWith(prefix) ? text.slice(0, offset) + text.slice(offset + prefix.length) : text;
  return text.slice(0, offset) + prefix + text.slice(offset);
}

function numberLines(text: string, richText: boolean, remove = false): string {
  let n = 0;
  const line = (value: string) => {
    const prefix = `${++n}. `;
    return remove ? (value.startsWith(prefix) ? value.slice(prefix.length) : value) : prefix + value;
  };
  if (!richText) return text.split(/\r?\n/).map(line).join('\n');
  const breaks = /(<(?:p|h[1-6])\b[^>]*>|<br\s*\/?\s*>)(\d+\. )?/gi;
  const startsWithBlock = /^\s*<(?:p|h[1-6])\b/i.test(text);
  if (!startsWithBlock) text = line(text);
  return text.replace(breaks, (_match, tag: string, existing = '') => {
    const prefix = `${++n}. `;
    return remove ? tag + (existing === prefix ? '' : existing) : tag + prefix + existing;
  });
}

function numberedText(data: any, original: string): string {
  let text = original;
  if (typeof data.mwOriginalLineText === 'string') {
    text = numberLines(text, !!data.richText);
  }
  if (typeof data.mwNumberingIndex === 'string') {
    text = prefixText(text, `${data.mwNumberingIndex} `, !!data.richText);
  }
  return text;
}

function currentOriginalText(data: any): string {
  let original = originalText(data);
  if (typeof data.text !== 'string' || data.text === numberedText(data, original)) return original;
  original = data.text;
  if (typeof data.mwNumberingIndex === 'string') original = prefixText(original, `${data.mwNumberingIndex} `, !!data.richText, true);
  if (typeof data.mwOriginalLineText === 'string') original = numberLines(original, !!data.richText, true);
  if (typeof data.mwOriginalText === 'string') data.mwOriginalText = original;
  if (typeof data.mwOriginalLineText === 'string') data.mwOriginalLineText = original;
  return original;
}

// Older files can retain numbering fields after restoring the original title.
// Repair only on a numbering action and never strip a user's own leading digit.
function discardRestoredNumbers(data: Record<string,unknown>): void {
  const tree = data.mwOriginalText;
  const lines = data.mwOriginalLineText;
  if (typeof tree === 'string' && (data.text === tree ||
    (typeof lines === 'string' && data.text === numberLines(tree, !!data.richText)))) {
    delete data.mwOriginalText;
    delete data.mwNumberingIndex;
  }
  if (typeof lines === 'string' && (data.text === lines ||
    (typeof data.mwNumberingIndex === 'string' && data.text === prefixText(lines, data.mwNumberingIndex + ' ', !!data.richText)))) {
    delete data.mwOriginalLineText;
  }
}

export function applyNumbering(root: any, enabled?: boolean): void {
  for (const { node, index } of flattenNodes(root)) {
    if (!node.data || typeof node.data !== 'object') continue;
    const data = node.data;
    discardRestoredNumbers(data);
    enabled ??= typeof data.mwOriginalText !== 'string';
    const original = currentOriginalText(data);
    if (enabled) {
      data.mwOriginalText = original;
      data.mwNumberingIndex = index;
    } else {
      delete data.mwOriginalText;
      delete data.mwNumberingIndex;
    }
    data.text = numberedText(data, original);
  }
}

export function applyLineNumbers(node: any, enabled?: boolean): void {
  if (!node?.data || typeof node.data !== 'object') return;
  const data = node.data;
  discardRestoredNumbers(data);
  enabled ??= typeof data.mwOriginalLineText !== 'string';
  const original = currentOriginalText(data);
  if (enabled) data.mwOriginalLineText = original;
  else delete data.mwOriginalLineText;
  data.text = numberedText(data, original);
}

export function collectTags(root: any): string[] {
  const tags = new Set<string>();
  for (const { node } of flattenNodes(root)) {
    if (!Array.isArray(node.data?.tag)) continue;
    for (const tag of node.data.tag) {
      const text = typeof tag === 'string' ? tag : tag?.text;
      if (typeof text === 'string' && text.trim()) tags.add(text.trim());
    }
  }
  return [...tags];
}

function safeImage(value: unknown, allowRemote: boolean): boolean {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f\\]/.test(value)) return false;
  if (value.length > 12 * 1024 * 1024) return false;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/]+={0,2}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    if (['app:', 'vault:'].includes(url.protocol)) return !!(url.hostname || url.pathname);
    return allowRemote && ['http:', 'https:'].includes(url.protocol) && safeUrl(value);
  } catch {
    return false;
  }
}

function resolveImageAlias(value: unknown, imageMap: Record<string, unknown>): string {
  if (typeof value !== 'string' || !value) return '';
  const visited = new Set<string>();
  let resolved = value;
  while (resolved && Object.prototype.hasOwnProperty.call(imageMap, resolved)) {
    if (visited.has(resolved) || visited.size >= 128) return '';
    visited.add(resolved);
    const next = imageMap[resolved];
    if (typeof next !== 'string') return '';
    resolved = next;
  }
  return resolved;
}

function escapeXMLText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Known paint/font/layout properties from the engine theme and SVG style sinks.
// URL data fields and content fields deliberately do not match this list.
function isStyleKey(key: string): boolean {
  const name = key.replace(/[-_]/g, '').toLowerCase();
  return /(?:color|fontfamily|fontsize|fontweight|fontstyle|textdecoration|textalign|lineheight|dasharray|radius|opacity|width|height)$/.test(name)
    || ['fill', 'stroke', 'font', 'style', 'background', 'border', 'filter', 'clippath', 'mask', 'cursor', 'markerstart', 'markermid', 'markerend',
      'backgroundrepeat', 'backgroundposition', 'backgroundsize', 'paddingx', 'paddingy', 'marginx', 'marginy', 'linestyle', 'shape'].includes(name);
}

function unsafeStyleValue(value: unknown): boolean {
  const pending = [value];
  const seen = new Set<object>();
  const dangerous = /(?:url|expression)\s*\(|@import|[<>]/i;
  while (pending.length) {
    const item = pending.pop();
    if (typeof item === 'string') {
      const decoded = item.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_match, hex: string | undefined, escaped: string | undefined) => {
        if (!hex) return escaped ?? '';
        const code = parseInt(hex, 16);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '�';
      }).replace(/\/\*[^]*?\*\//g, '').replace(/[\u0000-\u001f\u007f]/g, '');
      if (dangerous.test(item) || dangerous.test(decoded)) return true;
    } else if (item && typeof item === 'object' && !seen.has(item)) {
      seen.add(item);
      pending.push(...Object.values(item));
    }
  }
  return false;
}

function sanitizeStyleValues(root: unknown): void {
  const pending = [root];
  const seen = new Set<object>();
  while (pending.length) {
    const object = pending.pop();
    if (!object || typeof object !== 'object' || seen.has(object)) continue;
    seen.add(object);
    for (const [key, value] of Object.entries(object)) {
      // A style object is a container: keep its safe members independently.
      if (isStyleKey(key) && !(key === 'style' && isRecord(value)) && unsafeStyleValue(value)) {
        delete (object as Record<string, unknown>)[key];
      } else if (value && typeof value === 'object') pending.push(value);
    }
  }
}

/**
 * Produces a display copy; never replace the native document with this result.
 * The caller owns the HTML policy (e.g. DOMPurify without images, SVG or styles).
 * Image URLs embedded inside HTML must also be restricted by that policy.
 */
export function sanitizeMapForRender(map: any, sanitizeHTML: (html: string) => string, options: RenderSanitizeOptions = {}): any {
  const copy = structuredClone(map);
  sanitizeStyleValues(copy?.theme?.config);
  // The engine consults this root dictionary again after getImageUrl(). Resolve
  // aliases now and remove every display dictionary so late lookups cannot
  // turn a rejected (or empty) image into an unchecked URL.
  const rootImageMap = copy?.root?.data?.imgMap ?? copy?.data?.imgMap;
  const imageMap: Record<string, unknown> = isRecord(rootImageMap) ? rootImageMap : {};
  const stack: any[] = [copy];
  const seen = new Set<object>();
  const sanitizedData = new Set<object>();
  while (stack.length) {
    const object = stack.pop();
    if (!object || typeof object !== 'object' || seen.has(object)) continue;
    seen.add(object);
    const nodeData = [object.data];
    while (nodeData.length) {
      const data = nodeData.pop();
      if (!data || typeof data !== 'object' || Array.isArray(data) || sanitizedData.has(data)) continue;
      sanitizedData.add(data);
      if (data.richText && typeof data.text === 'string') data.text = sanitizeHTML(data.text);
      for (const key of ['note', 'desc', 'description']) {
        if (typeof data[key] === 'string') data[key] = sanitizeHTML(data[key]);
      }
      for (const key of ['hyperlink', 'attachmentUrl']) {
        if (data[key] !== undefined && !safeUrl(data[key])) data[key] = '';
      }
      // Both strings are interpolated directly into an SVG <title> upstream.
      for (const key of ['hyperlinkTitle', 'attachmentName']) {
        if (typeof data[key] === 'string') data[key] = escapeXMLText(data[key]);
        else if (data[key] !== undefined) data[key] = '';
      }
      if (data.image !== undefined) {
        const image = resolveImageAlias(data.image, imageMap);
        data.image = safeImage(image, !!options.allowRemoteImages) ? image : '';
      }
      delete data.imgMap;
      sanitizeStyleValues(data);
      if (Array.isArray(data.generalization)) nodeData.push(...data.generalization);
      else if (data.generalization) nodeData.push(data.generalization);
    }
    if (object.backgroundImage !== undefined && !safeImage(object.backgroundImage, !!options.allowRemoteImages)) object.backgroundImage = '';
    for (const value of Object.values(object)) if (value && typeof value === 'object') stack.push(value);
  }
  return copy;
}

const absent = Symbol('absent');

function isRecord(value: any): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function sameJSON(a: any, b: any): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, n) => sameJSON(value, b[n]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameJSON(a[key], b[key]));
}

function indexMapNodes(map: any): Map<string, any> {
  const index = new Map<string, any>();
  const stack = [map];
  const seen = new Set<object>();
  while (stack.length) {
    const object = stack.pop();
    if (!object || typeof object !== 'object' || seen.has(object)) continue;
    seen.add(object);
    if (typeof object.data?.uid === 'string') index.set(object.data.uid, object);
    for (const value of Object.values(object)) if (value && typeof value === 'object') stack.push(value);
  }
  return index;
}

/**
 * Three-way save merge for validated JSON maps. Original is the native data,
 * baseline is the display snapshot, and current is the engine's edited map.
 * Omitted third-party fields are retained because the engine may not serialize
 * fields it does not own. To clear a field explicitly, use an empty value/null.
 * A user action indistinguishable from baseline needs its own explicit edit.
 */
export function reconcileRenderedMap(original: any, baseline: any, current: any): any {
  const originalNodes = indexMapNodes(original);
  const baselineNodes = indexMapNodes(baseline);
  const clone = (value: any) => value === absent ? absent : structuredClone(value);
  const own = (object: any, key: string): any => isRecord(object) && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : absent;

  const merge = (before: any, shown: any, edited: any, key = ''): any => {
    if (edited === absent) {
      if (key === 'children' && (Array.isArray(before) || Array.isArray(shown))) return [];
      return clone(before);
    }
    if (isRecord(edited) && typeof edited.data?.uid === 'string') {
      const uid = edited.data.uid;
      before = originalNodes.get(uid) ?? (isRecord(before?.data) && (!before.data.uid || before.data.uid === uid) ? before : absent);
      shown = baselineNodes.get(uid) ?? (isRecord(shown?.data) && (!shown.data.uid || shown.data.uid === uid) ? shown : absent);
    }
    if (Array.isArray(edited)) {
      if (key !== 'children') return clone(sameJSON(edited, shown) && before !== absent ? before : edited);
      return edited.map((child, n) => merge(Array.isArray(before) ? before[n] : absent, Array.isArray(shown) ? shown[n] : absent, child));
    }
    if (!isRecord(edited)) return clone(sameJSON(edited, shown) && before !== absent ? before : edited);

    const keys = new Set([...Object.keys(isRecord(before) ? before : {}), ...Object.keys(isRecord(shown) ? shown : {}), ...Object.keys(edited)]);
    const result: Record<string, any> = {};
    for (const name of keys) {
      // These three editor-owned fields are present in the render baseline
      // until the user restores the title, including via undo.
      if (key === 'data' && (name === 'mwNumberingIndex' || name === 'mwOriginalText' || name === 'mwOriginalLineText') &&
          own(shown, name) !== absent && own(edited, name) === absent) continue;
      const value = merge(own(before, name), own(shown, name), own(edited, name), name);
      if (value !== absent) Object.defineProperty(result, name, { value, enumerable: true, configurable: true, writable: true });
    }
    return result;
  };
  return merge(original, baseline, current);
}
