interface Fence { start: number; end: number; body: string; newline: string }

export function normalizeFenceBody(body: string): string {
  return body.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

function matchingFence(markdown: string, expected: string): Fence | null {
  const matches: Fence[] = [];
  let open: { marker: string; size: number; start: number; isMap: boolean; newline: string } | null = null;
  const lines = /([^\n]*)(\n|$)/g;
  let line: RegExpExecArray | null;
  while ((line = lines.exec(markdown)) && line[0]) {
    const value = line[1].replace(/\r$/, '');
    const marker = value.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!marker) continue;
    if (open) {
      if (marker[1][0] !== open.marker || marker[1].length < open.size || marker[2].trim()) continue;
      const body = normalizeFenceBody(markdown.slice(open.start, line.index));
      if (open.isMap && body === normalizeFenceBody(expected)) matches.push({ start: open.start, end: line.index, body, newline: open.newline });
      open = null;
    } else {
      if (marker[1][0] === '`' && marker[2].includes('`')) continue;
      open = { marker: marker[1][0], size: marker[1].length, start: line.index + line[0].length, isMap: marker[2].trim() === 'chxmap', newline: line[0].endsWith('\r\n') ? '\r\n' : '\n' };
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

/** Missing or duplicate bodies are deliberately ambiguous and must not be saved. */
export function readChxMapFence(markdown: string, expected: string): string | null {
  return matchingFence(markdown, expected)?.body ?? null;
}

export function replaceChxMapFence(markdown: string, expected: string, next: string): string | null {
  const fence = matchingFence(markdown, expected);
  if (!fence) return null;
  return markdown.slice(0, fence.start) + normalizeFenceBody(next).replace(/\n/g, fence.newline) + fence.newline + markdown.slice(fence.end);
}
