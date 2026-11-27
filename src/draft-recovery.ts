import { serializeDocument, type MindMapDocument } from './model';

export interface PendingDocument {
  text: string;
  problem?: string;
}

/** Keep the exact edited data available even when an ordinary map cannot accept it. */
export function captureDocument(doc: MindMapDocument): PendingDocument {
  try {
    return { text: serializeDocument(doc) };
  } catch (error) {
    return {
      text: JSON.stringify(doc, null, 2) + '\n',
      problem: error instanceof Error ? error.message : String(error),
    };
  }
}

export interface DraftFile {
  path: string;
  text: string;
}

/** Serialize draft writes so a slower, older backup cannot overwrite newer edits. */
export class DraftRecovery {
  private last?: DraftFile;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private write: (text: string, previous?: DraftFile) => Promise<string>) {}

  save(text: string): Promise<string> {
    const saving = this.tail.then(async () => {
      const path = await this.write(text, this.last);
      this.last = { path, text };
      return path;
    });
    this.tail = saving.catch(() => {});
    return saving;
  }
}
