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

export function literalNodeText(data: NodeData, query: string, replacement?: string) {
  const source = data.text;
  if (!query || !source) return {text:source, count:0};
  if (!data.richText) {
    const count = offsets(source, query).length;
    return {text: count && replacement !== undefined ? source.split(query).join(replacement) : source, count};
  }
  const fragment = DOMPurify.sanitize(source, {RETURN_DOM_FRAGMENT:true});
  let count = 0;
  for (const nodes of textRuns(fragment)) {
    const matches = offsets(nodes.map(node => node.data).join(''), query);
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
