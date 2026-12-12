import DOMPurify from 'dompurify';
import {flattenNodes} from './editor-utils';
import type {MapNode, NodeData} from './model';

function offsets(text: string, query: string): number[] {
  const matches: number[] = [];
  if (!query) return matches;
  let start = text.indexOf(query);
  while (start >= 0) {
    matches.push(start);
    start = text.indexOf(query, start + query.length);
  }
  return matches;
}

// A match may cross inline formatting, but never two paragraphs or an embedded formula.
function textRuns(root: Node): Text[][] {
  const runs: Text[][] = [];
  let run: Text[] = [];
  const finish = () => { if (run.length) runs.push(run); run = []; };
  const walk = (node: Node) => {
    if (node.nodeType === 3) { run.push(node as Text); return; }
    const element = node.nodeType === 1 ? node as Element : undefined;
    if (element?.matches('br,math,.ql-formula,img,svg,script,style')) { finish(); return; }
    const block = element?.matches('p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre');
    if (block) finish();
    for (const child of Array.from(node.childNodes)) walk(child);
    if (block) finish();
  };
  walk(root);
  finish();
  return runs;
}

export function literalNodeText(data: NodeData, query: string, replacement?: string, occurrence?: number) {
  const source = data.text;
  if (!query || !source) return {text:source, count:0};
  if (!data.richText) {
    const hits = offsets(source, query);
    const selected = occurrence === undefined ? hits : hits.slice(occurrence, occurrence + 1);
    let text = source;
    if (replacement !== undefined && selected.length) {
      if (occurrence === undefined) text = source.split(query).join(replacement);
      else text = source.slice(0, selected[0]) + replacement + source.slice(selected[0] + query.length);
    }
    return {text, count:selected.length};
  }
  const fragment = DOMPurify.sanitize(source, {RETURN_DOM_FRAGMENT:true});
  let count = 0;
  let seen = 0;
  for (const nodes of textRuns(fragment)) {
    const hits = offsets(nodes.map(node => node.data).join(''), query);
    const local = occurrence === undefined ? undefined : occurrence - seen;
    const matches = local === undefined ? hits : local >= 0 && local < hits.length ? [hits[local]] : [];
    seen += hits.length;
    count += matches.length;
    if (!matches.length || replacement === undefined || query === replacement) continue;
    // Work backwards to keep original character offsets stable. Insert the replacement
    // into the first matching style span, preserving formatting on the surrounding text.
    let end = nodes.reduce((length, node) => length + node.length, 0);
    let index = nodes.length - 1;
    for (const start of matches.reverse()) {
      const stop = start + query.length;
      while (index >= 0) {
        const node = nodes[index];
        const base = end - node.length;
        if (stop > base && start < end) {
          const from = Math.max(0, start - base);
          const to = Math.min(node.length, stop - base);
          node.replaceData(from, to - from, start >= base ? replacement : '');
        }
        if (start >= base) {
          end = base + node.length;
          break;
        }
        end = base;
        index--;
      }
    }
  }
  if (!count || replacement === undefined || query === replacement) return {text:source, count};
  const html = document.createElement('div');
  html.append(fragment);
  return {text:html.innerHTML, count};
}

export function nodeMatches(root: MapNode, query: string) {
  const matches: {data:NodeData; count:number}[] = [];
  if (!query) return matches;
  for (const {node} of flattenNodes(root)) {
    const summaries = node.data.generalization ?? [];
    for (const data of [node.data, ...(Array.isArray(summaries) ? summaries : [summaries])]) {
      if (typeof data?.text !== 'string') continue;
      const {count} = literalNodeText(data, query);
      if (count) matches.push({data, count});
    }
  }
  return matches;
}


// Locate one occurrence in the rendered text without inserting markup into the exported SVG.
export function renderedMatch(root: Element, query: string, occurrence: number): Range | undefined {
  for (const run of textRuns(root)) {
    const found = offsets(run.map(node => node.data).join(''), query);
    if (occurrence >= found.length) { occurrence -= found.length; continue; }
    const start = found[occurrence], end = start + query.length;
    const range = root.ownerDocument.createRange();
    let offset = 0;
    for (const text of run) {
      const next = offset + text.length;
      if (start >= offset && start < next) range.setStart(text, start - offset);
      if (end > offset && end <= next) { range.setEnd(text, end - offset); return range; }
      offset = next;
    }
  }
}

// Keep the complete prefix so an edit after the hit can be committed safely.
// A preceding insertion or moved occurrence requires explicit re-selection.
export function matchLocation(data: NodeData, query: string, occurrence: number) {
  const runs = data.richText
    ? textRuns(DOMPurify.sanitize(data.text, {RETURN_DOM_FRAGMENT:true})).map(run => run.map(node => node.data).join(''))
    : [data.text];
  for (const [index, text] of runs.entries()) {
    const found = offsets(text, query);
    if (occurrence >= found.length) { occurrence -= found.length; continue; }
    const start = found[occurrence], end = start + query.length;
    return {
      anchor: JSON.stringify([...runs.slice(0,index),text.slice(0,end)]),
      snippet: [text.slice(Math.max(0, start - 24), start), query, text.slice(end, end + 24)]
    };
  }
  return undefined;
}

// All editors in one window share its CSS HighlightRegistry. Release just this editor's range.
export function paintMatch(range: Range) {
  const win = range.startContainer.ownerDocument?.defaultView as (Window & {
    CSS?: {highlights?: Map<string, Set<Range>>};
    Highlight?: new () => Set<Range>;
  }) | null;
  const highlights = win?.CSS?.highlights;
  if (!highlights || !win?.Highlight) return;
  const name = 'chx-search-hit';
  const highlight = highlights.get(name) ?? new win.Highlight();
  highlight.add(range);
  highlights.set(name, highlight);
  return () => {
    highlight.delete(range);
    if (!highlight.size && highlights.get(name) === highlight) highlights.delete(name);
  };
}
