export interface SaveEditor {
  isEditingText(): boolean;
  flush(): void;
  setStatus(text: string): void;
}

/** Background saves wait for a real engine commit; they never read partial IME text. */
export function prepareEditorSave(editor: SaveEditor | undefined, background = false): boolean {
  if (background && editor?.isEditingText()) {
    editor.setStatus('文字编辑中 · 完成编辑后自动保存');
    return false;
  }
  editor?.flush();
  return true;
}
