interface Fence { start: number; end: number; body: string; newline: string }

export function normalizeFenceBody(body: string): string {
  return body.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

function blockId(body: string): string | null {
  try {
    const doc = JSON.parse(body.replace(/^\uFEFF/, '')) as { mwBlockId?: unknown } | null;
    return typeof doc?.mwBlockId === 'string' ? doc.mwBlockId : null;
  } catch { return null; }
}

function matchingFence(markdown: string, expected: string, sourceLine?: number): Fence | null {
  const target = normalizeFenceBody(expected);
  let targetId: string | null | undefined;
  let match: Fence | null = null;
  let open: { marker: string; size: number; start: number; isMap: boolean; newline: string; line: number; quoted: boolean } | null = null;
  const lines = /([^\n]*)(\n|$)/g;
  let line: RegExpExecArray | null;
  let lineNumber = -1;
  while ((line = lines.exec(markdown)) && line[0]) {
    lineNumber++;
    const value = line[1].replace(/\r$/, '');
    // Obsidian strips quote and callout prefixes before invoking the processor.
    // Count their copies for ambiguity, but never write into a quoted block.
    const quote = value.match(/^(?:[ \t]*>)+[ \t]?/);
    if (open?.quoted && !quote) open = null;
    if (open && !open.quoted && quote) continue;
    const marker = value.slice(quote?.[0].length ?? 0).match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!marker) continue;
    if (open) {
      if (marker[1][0] !== open.marker || marker[1].length < open.size || marker[2].trim()) continue;
      if (open.isMap) {
        const raw = markdown.slice(open.start, line.index);
        const body = normalizeFenceBody(open.quoted ? raw.replace(/^(?:[ \t]*>)+[ \t]?/gm, '') : raw);
        if (body === target) {
          if (match || open.quoted || (sourceLine !== undefined && open.line !== sourceLine)) return null;
          match = { start: open.start, end: line.index, body, newline: open.newline };
        } else {
          // Copies can diverge while still sharing the same history identity.
          if (targetId === undefined) targetId = blockId(target);
          if (targetId && blockId(body) === targetId) return null;
        }
      }
      open = null;
    } else {
      if (marker[1][0] === '`' && marker[2].includes('`')) continue;
      open = {
        marker: marker[1][0], size: marker[1].length, start: line.index + line[0].length,
        isMap: marker[2].trim() === 'chxmap', newline: line[0].endsWith('\r\n') ? '\r\n' : '\n',
        line: lineNumber, quoted: !!quote,
      };
    }
  }
  return match;
}

/** Missing or duplicate bodies are deliberately ambiguous and must not be saved. */
export function readChxMapFence(markdown: string, expected: string, sourceLine?: number): string | null {
  return matchingFence(markdown, expected, sourceLine)?.body ?? null;
}

export function replaceChxMapFence(markdown: string, expected: string, next: string, sourceLine?: number): string | null {
  const fence = matchingFence(markdown, expected, sourceLine);
  if (!fence) return null;
  return markdown.slice(0, fence.start) + normalizeFenceBody(next).replace(/\n/g, fence.newline) + fence.newline + markdown.slice(fence.end);
}
