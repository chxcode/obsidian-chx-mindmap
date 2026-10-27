export type SaveResult = 'saved' | 'unchanged' | 'conflict';

export interface SaveQueueOptions {
  initial: string;
  read: () => Promise<string>;
  write: (text: string) => Promise<void>;
  onConflict: (local: string, external: string) => Promise<void>;
  /** Atomically write next only when the stored content is still expected. */
  compareAndWrite?: (expected: string, next: string) => Promise<boolean>;
}

/**
 * Serializes a single editor's complete-document saves.
 *
 * Conflicts never advance the baseline: the caller must reload the external
 * version and explicitly adopt it. onConflict must persist the supplied local
 * copy before resolving. A rejected backup or write rejects that save.
 *
 * Supply compareAndWrite when the storage supports an atomic update (for
 * example Obsidian Vault.process). The read/write fallback checks immediately
 * before writing, but cannot protect the gap between those two storage calls.
 */
export class SaveQueue {
  private expected: string;
  private pending = 0;
  private tail: Promise<void> = Promise.resolve();
  private latest: Promise<SaveResult | void> = Promise.resolve();

  constructor(private readonly options: SaveQueueOptions) {
    this.expected = options.initial;
  }

  save(text: string): Promise<SaveResult> {
    this.pending += 1;
    const result = this.tail.then(async () => {
      try {
        return await this.persist(text);
      } finally {
        this.pending -= 1;
      }
    });
    // A failed operation must not poison the chain, but its own promise still
    // rejects so callers can report the error and retry the unchanged document.
    this.tail = result.then(() => undefined, () => undefined);
    this.latest = result;
    return result;
  }

  /**
   * Wait for saves submitted before this call. Reject if the latest such save
   * failed. Handle each save's promise to observe failures superseded by a
   * subsequent save; a successful retry makes later flush calls succeed.
   */
  async flush(): Promise<void> {
    await this.latest;
  }

  /** Only call after the editor has actually loaded this external version. */
  adopt(text: string): void {
    if (this.pending > 0) {
      throw new Error('Cannot adopt external content while saves are pending.');
    }
    this.expected = text;
  }

  private async persist(text: string): Promise<SaveResult> {
    const external = await this.options.read();
    if (external === text) {
      // Includes a retry after the storage committed but its response failed.
      this.expected = text;
      return 'unchanged';
    }
    if (external !== this.expected) return this.conflict(text, external);

    if (this.options.compareAndWrite) {
      if (!await this.options.compareAndWrite(this.expected, text)) {
        const current = await this.options.read();
        if (current === text) {
          this.expected = text;
          return 'unchanged';
        }
        return this.conflict(text, current);
      }
    } else {
      await this.options.write(text);
    }
    this.expected = text;
    return 'saved';
  }

  private async conflict(local: string, external: string): Promise<SaveResult> {
    await this.options.onConflict(local, external);
    return 'conflict';
  }
}
