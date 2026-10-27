export interface ConflictSnapshotOptions {
  flush: () => void;
  getText: () => string | undefined;
  setReadonly: (value: boolean) => void;
  backup: (text: string) => Promise<string>;
  fallback: string;
}

/** Capture edits newer than the queued save before awaiting any backup I/O. */
export async function preserveLatestConflict(options: ConflictSnapshotOptions): Promise<string> {
  options.flush();
  options.setReadonly(true);
  try {
    const text = options.getText() ?? options.fallback;
    return await options.backup(text);
  } catch (error) {
    // A failed backup is not a resolved conflict. Keep the live document
    // editable so the user can retry after storage becomes available.
    options.setReadonly(false);
    throw error;
  }
}
