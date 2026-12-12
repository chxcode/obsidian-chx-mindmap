import {
  Plugin, FileView, ItemView, WorkspaceLeaf, TFile, TFolder, Notice, Modal,
  FuzzySuggestModal, MarkdownView, MarkdownRenderChild, PluginSettingTab, Setting,
  normalizePath, requestUrl, type MarkdownPostProcessorContext, type ViewStateResult,
} from 'obsidian';
import { MapEditor, newWorkspaceDocument, type EditorOptions } from './editor';
import { VisibleMount } from './visible-mount';
import { parseDocument, serializeDocument, MAX_INPUT_BYTES, type MindMapDocument } from './model';
import { importFile } from './formats';
import { plainText, safeUrl } from './editor-utils';
import { SaveQueue } from './persistence';
import { preserveLatestConflict } from './conflict-handler';
import { prepareEditorSave } from './save-policy';
import { captureDocument, DraftRecovery, type PendingDocument } from './draft-recovery';
import { normalizeFenceBody, readChxMapFence, replaceChxMapFence } from './obsidian-fences';
import { el, button } from './ui';

const MAP_VIEW = 'chx-mindmap-map';
const PREVIEW_VIEW = 'chx-mindmap-markdown-preview';
interface Settings { folder: string; autosaveMs: number; aiEndpoint: string; aiModel: string }
interface Snapshot { id: string; time: number; text: string }
interface HistoryFile { version: 1; path: string; entries: Snapshot[] }
const DEFAULTS: Settings = { folder: 'ChxMindMap', autosaveMs: 800, aiEndpoint: 'https://api.openai.com/v1', aiModel: 'gpt-4.1-mini' };
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const filename = (title: string) => plainText(title).replace(/[\\/:*?"<>|\[\]#^\x00-\x1f]/g, '-').replace(/^\.+|[ .]+$/g, '').slice(0, 80) || '思维导图';

export default class ChxMindMapPlugin extends Plugin {
  settings: Settings = { ...DEFAULTS };
  sessionKey = '';
  private historyTail: Promise<void> = Promise.resolve();
  readonly embedded = new Set<EmbeddedMap>();

  async onload(): Promise<void> {
    const saved = await this.loadData();
    if (saved && typeof saved === 'object') {
      this.settings = {
        folder: typeof saved.folder === 'string' ? saved.folder : DEFAULTS.folder,
        autosaveMs: typeof saved.autosaveMs === 'number' && Number.isFinite(saved.autosaveMs) ? Math.max(250, Math.min(10000, saved.autosaveMs)) : DEFAULTS.autosaveMs,
        aiEndpoint: typeof saved.aiEndpoint === 'string' ? saved.aiEndpoint : DEFAULTS.aiEndpoint,
        aiModel: typeof saved.aiModel === 'string' ? saved.aiModel : DEFAULTS.aiModel,
      };
    }
    this.registerView(MAP_VIEW, leaf => new ChxMindMapView(leaf, this));
    this.registerView(PREVIEW_VIEW, leaf => new MarkdownMapView(leaf, this));
    this.registerExtensions(['chxmap'], MAP_VIEW);
    this.addRibbonIcon('git-branch', '新建 ChxMindMap 思维导图', () => this.run(() => this.createMap()));
    this.addCommand({ id: 'new-map', name: '新建思维导图', callback: () => this.run(() => this.createMap()) });
    this.addCommand({ id: 'import-map', name: '导入为新的思维导图', callback: () => this.pickImport() });
    this.addCommand({ id: 'save-map', name: '保存当前思维导图', checkCallback: checking => {
      const view = this.app.workspace.getActiveViewOfType(ChxMindMapView);
      if (!view) return false;
      if (!checking) this.run(() => view.saveNow());
      return true;
    } });
    this.addCommand({ id: 'reload-map', name: '重新载入当前思维导图（冲突后使用）', checkCallback: checking => {
      const view = this.app.workspace.getActiveViewOfType(ChxMindMapView);
      if (!view?.file) return false;
      if (!checking) this.run(() => view.reload());
      return true;
    } });
    this.addCommand({ id: 'preview-markdown', name: '以只读导图预览当前 Markdown', checkCallback: checking => {
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== 'md') return false;
      if (!checking) this.run(async () => {
        const leaf = this.app.workspace.getLeaf('split');
        await leaf.setViewState({ type: PREVIEW_VIEW, state: { path: file.path }, active: true });
      });
      return true;
    } });
    this.addCommand({ id: 'insert-map-block', name: '在当前笔记插入可编辑导图代码块', editorCallback: editor => {
      const doc = newWorkspaceDocument();
      doc.mwBlockId = crypto.randomUUID();
      editor.replaceSelection(`\n\n\`\`\`chxmap\n${serializeDocument(doc)}\`\`\`\n\n`);
    } });
    this.addCommand({ id: 'export-vault-preview', name: '将当前导图保存为库内静态 PNG 预览', checkCallback: checking => {
      const view = this.app.workspace.getActiveViewOfType(ChxMindMapView);
      if (!view?.editor || !view.file) return false;
      if (!checking) this.run(() => this.saveVaultPreview(view));
      return true;
    } });
    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (file instanceof TFolder) menu.addItem(item => item.setTitle('新建 ChxMindMap 思维导图').setIcon('git-branch').onClick(() => this.run(() => this.createMap(newWorkspaceDocument(), file.path))));
      if (file instanceof TFile && file.extension === 'md') menu.addItem(item => item.setTitle('只读导图预览').setIcon('git-branch').onClick(() => this.run(async () => {
        await this.app.workspace.getLeaf('split').setViewState({ type: PREVIEW_VIEW, state: { path: file.path }, active: true });
      })));
    }));
    this.registerMarkdownCodeBlockProcessor('chxmap', async (source, host, context) => {
      try {
        const doc = parseDocument(source);
        const child = new EmbeddedMap(host, this, context, source, doc);
        context.addChild(child);
      } catch (error) {
        el('p', host, 'mw-error', `无法载入 ChxMindMap：${errorText(error)}。源代码保持原样。`);
      }
    });
    this.addSettingTab(new ChxMindMapSettings(this));
  }

  onunload(): void {
    // Obsidian's Plugin.onunload is synchronous. FileView.onUnloadFile is the
    // awaited close path; these final promises are explicitly observed.
    for (const child of [...this.embedded]) void child.close().catch(error => this.report(error));
    for (const leaf of this.app.workspace.getLeavesOfType(MAP_VIEW)) {
      const view = leaf.view;
      if (view instanceof ChxMindMapView) void view.shutdown().catch(error => this.report(error));
    }
    this.sessionKey = '';
  }

  report(error: unknown): void { new Notice(`ChxMindMap：${errorText(error)}`, 8000); }
  run(action: () => Promise<unknown>): void { void action().catch(error => this.report(error)); }
  async saveSettings(): Promise<void> { await this.saveData(this.settings); }

  editorOptions(extra: Pick<EditorOptions, 'onChange' | 'onSave'> & Partial<EditorOptions>): EditorOptions {
    return {
      onOpenLink: url => this.openLink(url),
      resolveExportLink: url => url.startsWith('vault://') ? `obsidian://open?vault=${encodeURIComponent(this.app.vault.getName())}&file=${url.slice(8)}` : url,
      onImportNew: async doc => { await this.createMap(doc); },
      onPickNote: apply => new NotePicker(this, apply).open(),
      onAI: topic => this.generate(topic),
      onNotice: text => new Notice(text),
      ...extra,
    };
  }

  openLink(url: string): void {
    if (!safeUrl(url)) { new Notice('不支持的链接格式'); return; }
    if (url.startsWith('vault://')) {
      try { this.run(() => this.app.workspace.openLinkText(decodeURIComponent(url.slice(8)), '', false)); }
      catch (error) { this.report(error); }
    } else window.open(url, '_blank', 'noopener,noreferrer');
  }

  async ensureFolder(raw: string): Promise<string> {
    if (!raw.trim() || raw === '/') return '';
    if (/^[\\/]/.test(raw) || raw.split(/[\\/]/).some(part => part === '..') || /[\x00-\x1f]/.test(raw)) throw new Error('文件夹必须是库内相对路径');
    const folder = normalizePath(raw.trim());
    let current = '';
    for (const part of folder.split('/')) {
      current = current ? `${current}/${part}` : part;
      const entry = this.app.vault.getAbstractFileByPath(current);
      if (entry && !(entry instanceof TFolder)) throw new Error(`路径不是文件夹：${current}`);
      if (!entry) {
        try { await this.app.vault.createFolder(current); }
        catch (error) { if (!(this.app.vault.getAbstractFileByPath(current) instanceof TFolder)) throw error; }
      }
    }
    return folder;
  }

  async uniquePath(folder: string, title: string, extension: string): Promise<string> {
    const base = await this.ensureFolder(folder);
    const stem = filename(title);
    let path = normalizePath(`${base ? `${base}/` : ''}${stem}.${extension}`);
    let index = 1;
    while (this.app.vault.getAbstractFileByPath(path) || await this.app.vault.adapter.exists(path)) {
      path = normalizePath(`${base ? `${base}/` : ''}${stem} ${index++}.${extension}`);
    }
    return path;
  }

  async createMap(doc = newWorkspaceDocument(), folder = this.settings.folder): Promise<TFile> {
    const text = serializeDocument(doc);
    const path = await this.uniquePath(folder, doc.map.root.data.text, 'chxmap');
    const file = await this.app.vault.create(path, text);
    await this.app.workspace.getLeaf('tab').openFile(file);
    return file;
  }

  pickImport(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.smm,.chxmap,.mindweave,.md,.txt,.xmind,.mm,.opml,.xlsx';
    input.onchange = () => this.run(async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > MAX_INPUT_BYTES) throw new Error('导入文件超过 16 MiB 上限');
      let notice = '';
      const doc = await importFile(file.name, new Uint8Array(await file.arrayBuffer()), message => { notice = message; });
      const imported = await this.createMap(doc);
      if (notice) {
        const view = this.app.workspace.getActiveViewOfType(ChxMindMapView);
        if (view?.file === imported) view.editor?.setStatus(notice);
        new Notice(notice, 8000);
      }
    });
    input.click();
  }

  async saveVaultPreview(view: ChxMindMapView): Promise<void> {
    const {file, editor} = view;
    if (!file || !editor) return;
    await view.saveNow();
    if (file !== view.file || editor !== view.editor) throw new Error('导图已切换，请重新导出预览');
    const png = await editor.png();
    const path = await this.uniquePath(file.parent?.path ?? '', `${file.basename}-preview`, 'png');
    await this.app.vault.createBinary(path, new Uint8Array(png).buffer);
    new CopyTextModal(this, '静态预览已保存', `![[${path}]]`).open();
  }

  async conflictCopy(file: TFile, local: string): Promise<string> {
    const doc = parseDocument(local);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const path = await this.uniquePath(file.parent?.path ?? '', `${file.basename}.conflict-${stamp}`, 'chxmap');
    await this.app.vault.create(path, serializeDocument(doc));
    return path;
  }

  createDraftRecovery(file: TFile): DraftRecovery {
    return new DraftRecovery(async (text, previous) => {
      const prior = previous && this.app.vault.getAbstractFileByPath(previous.path);
      if (previous && prior instanceof TFile) {
        let matched = false;
        if (previous.text === text && await this.app.vault.read(prior) === text) return prior.path;
        await this.app.vault.process(prior, current => {
          matched = current === previous.text;
          return matched ? text : current;
        });
        if (matched) return prior.path;
      }
      const path = await this.uniquePath(file.parent?.path ?? '', `${file.basename.slice(0, 48)}.recovery-${crypto.randomUUID()}`, 'json');
      await this.app.vault.create(path, text);
      return path;
    });
  }

  private async historyPath(path: string): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path));
    const id = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const folder = normalizePath(`${this.app.vault.configDir}/plugins/${this.manifest.id}/history`);
    return `${folder}/${id}.json`;
  }

  async readHistory(path: string): Promise<Snapshot[]> {
    const name = await this.historyPath(path);
    if (!await this.app.vault.adapter.exists(name)) return [];
    const stat = await this.app.vault.adapter.stat(name);
    // JSON encodes each snapshot as a string: escaping can double its stored
    // size relative to the 20 MiB document-text retention budget.
    if (stat && stat.size > 48 * 1024 * 1024) throw new Error('历史记录文件超过大小上限');
    const parsed: HistoryFile = JSON.parse(await this.app.vault.adapter.read(name));
    if (parsed.version !== 1 || parsed.path !== path || !Array.isArray(parsed.entries)) throw new Error('历史记录文件格式无效');
    return parsed.entries.filter(item => typeof item.text === 'string' && typeof item.time === 'number' && typeof item.id === 'string').slice(-20);
  }

  snapshot(path: string, text: string): Promise<void> {
    const job = this.historyTail.then(async () => {
      parseDocument(text);
      const entries = await this.readHistory(path);
      if (entries.at(-1)?.text === text) return;
      entries.push({ id: crypto.randomUUID(), time: Date.now(), text });
      let bytes = entries.reduce((total, entry) => total + new TextEncoder().encode(entry.text).length, 0);
      while (entries.length > 20 || (bytes > 20 * 1024 * 1024 && entries.length > 1)) bytes -= new TextEncoder().encode(entries.shift()!.text).length;
      const name = await this.historyPath(path);
      let current = '';
      for (const part of name.split('/').slice(0, -1)) {
        current = current ? `${current}/${part}` : part;
        if (!await this.app.vault.adapter.exists(current)) await this.app.vault.adapter.mkdir(current);
      }
      await this.app.vault.adapter.write(name, JSON.stringify({ version: 1, path, entries } satisfies HistoryFile));
    });
    this.historyTail = job.catch(() => undefined);
    return job;
  }

  async generate(topic: string): Promise<MindMapDocument> {
    if (!topic.trim()) throw new Error('请输入生成主题');
    if (topic.length > 12000) throw new Error('生成主题超过长度上限');
    let endpoint: URL;
    try { endpoint = new URL(this.settings.aiEndpoint.trim()); }
    catch { throw new Error('请先在设置中填写 AI 服务地址'); }
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash || endpoint.search) throw new Error('AI 地址必须是无凭证、无查询参数的 HTTP(S) 地址');
    const url = endpoint.href.replace(/\/+$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.sessionKey) headers.Authorization = `Bearer ${this.sessionKey}`;
    const result = await requestUrl({
      url: url.endsWith('/chat/completions') ? url : `${url}/chat/completions`, method: 'POST', headers,
      body: JSON.stringify({ model: this.settings.aiModel.trim(), messages: [
        { role: 'system', content: 'Create a concise mind map outline in the user language. Return only Markdown with a single root heading and nested bullet points. Do not include introductory prose or code fences.' },
        { role: 'user', content: topic.trim() },
      ], temperature: 0.5 }), throw: false,
    });
    if (result.status < 200 || result.status >= 300) throw new Error(`AI 服务返回 HTTP ${result.status}，请检查地址、模型和密钥`);
    if (result.text.length > MAX_INPUT_BYTES) throw new Error('AI 返回内容超过大小上限');
    const value = result.json?.choices?.[0]?.message?.content;
    if (typeof value !== 'string' || !value.trim()) throw new Error('AI 服务没有返回可用文本');
    const content = value.trim().replace(/^```(?:json|markdown|md)?\s*\n/i, '').replace(/\n```\s*$/, '');
    return importFile(content.startsWith('{') ? 'generated.json' : 'generated.md', new TextEncoder().encode(content));
  }
}

async function preserveRejectedDraft(draft: PendingDocument, recovery: DraftRecovery): Promise<never> {
  const path = await recovery.save(draft.text);
  throw new Error(`${draft.problem}。完整恢复草稿已写入 ${path}；可在当前导图减少图片或节点后保存，也可编辑草稿 JSON 后导入。`);
}

export class ChxMindMapView extends FileView {
  editor?: MapEditor;
  private readonly mount = new VisibleMount();
  private queue?: SaveQueue;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: PendingDocument;
  private recovery?: DraftRecovery;
  private closing?: Promise<void>;
  private sourceFile?: TFile;
  private loadedText = '';
  private writing = 0;
  private saving = 0;
  private conflicted = false;
  private suppressChanges = false;
  private generation = 0;

  constructor(leaf: WorkspaceLeaf, private plugin: ChxMindMapPlugin) {
    super(leaf);
    this.registerEvent(this.app.vault.on('modify', file => {
      if (file === this.file && !this.writing && !this.saving && !this.conflicted) this.plugin.run(() => this.refreshExternal());
    }));
  }
  getViewType(): string { return MAP_VIEW; }
  getDisplayText(): string { return this.file?.basename ?? 'ChxMindMap'; }
  getIcon(): string { return 'git-branch'; }

  async onLoadFile(file: TFile): Promise<void> {
    await this.renderFile(file);
  }

  private async renderFile(file: TFile): Promise<void> {
    const generation = ++this.generation;
    this.mount.cancel();
    this.suppressChanges = true;
    clearTimeout(this.timer);
    this.editor?.destroy();
    this.editor = undefined;
    this.queue = undefined;
    this.pending = undefined;
    this.closing = undefined;
    this.sourceFile = file;
    this.recovery = this.plugin.createDraftRecovery(file);
    this.contentEl.empty();
    this.contentEl.addClass('mw-view');
    try {
      const text = await this.app.vault.read(file);
      const doc = parseDocument(text);
      if (generation !== this.generation) return;
      this.loadedText = text;
      this.conflicted = false;
      this.queue = new SaveQueue({
        initial: text,
        read: () => this.app.vault.read(file),
        write: next => this.app.vault.modify(file, next),
        compareAndWrite: async (expected, next) => {
          await this.plugin.snapshot(file.path, expected);
          let matched = false;
          this.writing += 1;
          try {
            await this.app.vault.process(file, current => {
              if (current !== expected) return current;
              matched = true;
              return next;
            });
            return matched;
          } finally { this.writing -= 1; }
        },
        onConflict: async local => {
          if (this.conflicted) return;
          const copy = await preserveLatestConflict({
            fallback: local,
            flush: () => this.editor?.flush(),
            getText: () => this.pending?.text,
            setReadonly: readonly => {
              this.editor?.setReadonly(readonly);
              if (readonly) clearTimeout(this.timer);
            },
            backup: text => this.pending?.problem ? this.recovery!.save(text) : this.plugin.conflictCopy(file, text),
          });
          this.conflicted = true;
          this.editor?.setStatus('检测到外部修改；本地修改已保存为冲突副本，请重新载入');
          new Notice(`原文件存在外部修改，已保留本地副本：${copy}。使用“重新载入当前思维导图”继续。`, 12000);
        },
      });
      this.mount.run(this.contentEl, () => {
        this.editor = new MapEditor(this.contentEl, doc, this.plugin.editorOptions({
          onChange: changed => this.changed(changed), onSave: () => this.saveNow(),
          onVaultPreview: () => this.plugin.saveVaultPreview(this),
          onHistory: () => this.plugin.run(async () => new HistoryModal(this.plugin, file, await this.plugin.readHistory(file.path), text => this.restore(text)).open()),
        }));
        this.suppressChanges = false;
      }, error => this.showOpenError(error));
    } catch (error) {
      if (generation === this.generation) this.showOpenError(error);
    }
  }

  private showOpenError(error: unknown): void {
    this.contentEl.empty();
    el('p', this.contentEl, 'mw-error', `无法打开导图：${errorText(error)}。原文件未修改。`);
  }

  private changed(doc: MindMapDocument): void {
    if (this.suppressChanges || this.conflicted) return;
    try {
      this.pending = captureDocument(doc);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.plugin.run(() => this.saveNow(true)), this.plugin.settings.autosaveMs);
    } catch (error) { this.plugin.report(error); }
  }

  async saveNow(background = false): Promise<void> {
    if (this.conflicted) return;
    if (!prepareEditorSave(this.editor, background)) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.plugin.run(() => this.saveNow(true)), this.plugin.settings.autosaveMs);
      return;
    }
    clearTimeout(this.timer);
    const draft = this.pending;
    const queue = this.queue;
    if (!queue || !draft) return;
    const { text } = draft;
    this.editor?.setStatus('保存中…');
    this.saving += 1;
    try {
      if (draft.problem) await preserveRejectedDraft(draft, this.recovery!);
      const result = await queue.save(text);
      if (result !== 'conflict') {
        this.loadedText = text;
        if (this.pending?.text === text && !this.pending.problem) this.pending = undefined;
        this.editor?.setStatus(this.editor.isEditingText() ? '文字编辑中 · 完成编辑后自动保存' : this.pending ? '有修改，等待保存…' : '已保存');
      }
    } catch (error) {
      this.editor?.setStatus(`保存失败：${errorText(error)}；请重试保存`);
      throw error;
    } finally { this.saving -= 1; }
  }

  private async refreshExternal(): Promise<void> {
    const file = this.file;
    const generation = this.generation;
    if (!file || this.writing || this.saving || this.conflicted) return;
    const text = await this.app.vault.read(file);
    if (file !== this.file || generation !== this.generation || text === this.loadedText || this.writing || this.saving) return;
    this.editor?.flush();
    if (this.pending !== undefined) { await this.saveNow(); return; }
    await this.renderFile(file);
  }

  async reload(): Promise<void> {
    if (!this.file) return;
    // A conflict already has a durable copy. Other unsaved edits are saved or
    // backed up by the queue before the external content replaces the editor.
    if (!this.conflicted) await this.saveNow();
    await this.queue?.flush();
    await this.renderFile(this.file);
  }

  private async restore(text: string): Promise<void> {
    if (!this.file || !this.queue || this.conflicted) throw new Error('请先重新载入文件后再恢复历史');
    parseDocument(text);
    await this.saveNow();
    this.editor?.setReadonly(true);
    this.saving += 1;
    try {
      await this.plugin.snapshot(this.file.path, this.loadedText);
      const result = await this.queue.save(text);
      if (result !== 'conflict') {
        this.loadedText = text;
        this.pending = undefined;
        await this.renderFile(this.file);
      }
    } finally { this.saving -= 1; if (!this.conflicted) this.editor?.setReadonly(false); }
  }

  shutdown(): Promise<void> {
    if (!this.closing) this.closing = this.finishClose().catch(error => { this.closing = undefined; throw error; });
    return this.closing;
  }

  private async finishClose(): Promise<void> {
    this.mount.cancel();
    const editor = this.editor;
    if (!editor) { this.generation++; this.suppressChanges = true; return; }
    editor.flush();
    editor.setReadonly(true);
    clearTimeout(this.timer);
    try {
      await this.saveNow();
      await this.queue?.flush();
    } catch (error) {
      const draft = this.pending;
      if (!this.sourceFile || !draft) { editor.setReadonly(false); throw error; }
      try {
        const path = draft.problem ? await this.recovery!.save(draft.text) : await this.plugin.conflictCopy(this.sourceFile, draft.text);
        new Notice(`已将未保存修改保留到：${path}`, 12000);
      } catch (backupError) {
        editor.setReadonly(false);
        throw new Error(`保存和恢复副本均失败，请保留当前导图并重试：${errorText(backupError)}`);
      }
    }
    this.suppressChanges = true;
    editor.destroy();
    this.editor = undefined;
    this.pending = undefined;
    this.recovery = undefined;
    this.generation += 1;
  }

  async onUnloadFile(): Promise<void> { await this.shutdown(); }
  async onClose(): Promise<void> { await this.shutdown(); }
}

class MarkdownMapView extends ItemView {
  private source?: TFile;
  private editor?: MapEditor;
  private readonly mount = new VisibleMount();
  private generation = 0;
  constructor(leaf: WorkspaceLeaf, private plugin: ChxMindMapPlugin) {
    super(leaf);
    this.registerEvent(this.app.vault.on('modify', file => { if (file === this.source) this.plugin.run(() => this.render()); }));
  }
  getViewType(): string { return PREVIEW_VIEW; }
  getDisplayText(): string { return `${this.source?.basename ?? 'Markdown'} · 导图预览`; }
  getIcon(): string { return 'git-branch'; }
  getState(): Record<string, unknown> { return { path: this.source?.path }; }
  async setState(state: { path?: string }, result: ViewStateResult): Promise<void> {
    const file = state.path ? this.app.vault.getAbstractFileByPath(state.path) : null;
    this.source = file instanceof TFile && file.extension === 'md' ? file : undefined;
    await this.render();
    await super.setState(state, result);
  }
  private async render(): Promise<void> {
    const generation = ++this.generation;
    this.mount.cancel();
    this.editor?.destroy();
    this.editor = undefined;
    this.contentEl.empty();
    if (!this.source) return;
    try {
      const text = await this.app.vault.read(this.source);
      const doc = await importFile(this.source.name, new TextEncoder().encode(text));
      if (generation !== this.generation) return;
      this.contentEl.addClass('mw-view');
      this.mount.run(this.contentEl, () => {
        this.editor = new MapEditor(this.contentEl, doc, this.plugin.editorOptions({
          readonly: true, onChange: () => undefined,
          onSave: async () => { new Notice('这是 Markdown 只读预览；请编辑原笔记'); }, onAI: undefined,
        }));
        this.editor.setStatus('Markdown 只读预览 · 原笔记修改后自动刷新');
      }, error => this.showPreviewError(error));
    } catch (error) {
      if (generation === this.generation) this.showPreviewError(error);
    }
  }
  private showPreviewError(error: unknown): void {
    this.contentEl.empty();
    el('p', this.contentEl, 'mw-error', `无法预览：${errorText(error)}`);
  }
  async onClose(): Promise<void> { this.generation += 1; this.mount.cancel(); this.editor?.destroy(); }
}

class EmbeddedMap extends MarkdownRenderChild {
  private editor?: MapEditor;
  private readonly visibleMount = new VisibleMount();
  private queue?: SaveQueue;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: PendingDocument;
  private recovery?: DraftRecovery;
  private baseline: string;
  private file?: TFile;
  private historyIdentity = '';
  private closed = false;
  private conflicted = false;
  private closing?: Promise<void>;
  constructor(host: HTMLElement, private plugin: ChxMindMapPlugin, private context: MarkdownPostProcessorContext, source: string, private doc: MindMapDocument) {
    super(host);
    this.baseline = normalizeFenceBody(source);
  }
  onload(): void { this.plugin.embedded.add(this); this.plugin.run(() => this.mount()); }
  private async mount(): Promise<void> {
    const file = this.plugin.app.vault.getAbstractFileByPath(this.context.sourcePath);
    if (file instanceof TFile && file.extension === 'md') this.file = file;
    // A nested renderer may receive the same stripped body as a top-level
    // fence. Bind writes to the original source line as well as its contents.
    const nested = this.containerEl.closest('blockquote, .callout, li');
    const sourceLine = nested ? undefined : this.context.getSectionInfo(this.containerEl)?.lineStart;
    const editable = !!this.file && sourceLine !== undefined &&
      readChxMapFence(await this.plugin.app.vault.read(this.file), this.baseline, sourceLine) !== null;
    if (editable && this.file) {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(this.baseline));
      const id = typeof this.doc.mwBlockId === 'string' ? this.doc.mwBlockId : [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      this.historyIdentity = `${this.file.path}#block:${id}`;
    }
    if (this.closed || this.closing) return;
    this.containerEl.addClass('mw-embed');
    if (this.file && editable) {
      const sourceFile = this.file;
      this.recovery = this.plugin.createDraftRecovery(sourceFile);
      this.queue = new SaveQueue({
        initial: this.baseline,
        read: async () => readChxMapFence(await this.plugin.app.vault.read(sourceFile), this.baseline, sourceLine) ?? '\u0000chxmap-fence-changed',
        write: async () => { throw new Error('代码块保存必须使用原子更新'); },
        compareAndWrite: async (expected, next) => {
          await this.plugin.snapshot(this.historyIdentity, expected);
          let matched = false;
          await this.plugin.app.vault.process(sourceFile, markdown => {
            const updated = replaceChxMapFence(markdown, expected, next, sourceLine);
            if (updated === null) return markdown;
            matched = true;
            return updated;
          });
          if (matched) this.baseline = next;
          return matched;
        },
        onConflict: async local => {
          if (this.conflicted) return;
          const path = await preserveLatestConflict({
            fallback: local,
            flush: () => this.editor?.flush(),
            getText: () => this.pending?.text,
            setReadonly: readonly => {
              this.editor?.setReadonly(readonly);
              if (readonly) clearTimeout(this.timer);
            },
            backup: text => this.pending?.problem ? this.recovery!.save(text) : this.plugin.conflictCopy(sourceFile, text),
          });
          this.conflicted = true;
          this.editor?.setStatus('代码块已在外部变化；本地修改已保留，请重新打开笔记');
          new Notice(`代码块未覆盖，已保留本地副本：${path}`, 10000);
        },
      });
    }
    // Obsidian remounts Markdown processors after a fence write. An untouched
    // replacement renderer must not save its initialization/fit over the editor
    // which performed the write and may still be finishing an active edit.
    let interacted = false;
    let initialRendering: string | undefined;
    const recordInteraction = () => {
      if (interacted || !this.editor || !editable) return;
      // Merely opening a picker can outlive the engine's initial change timer.
      // Compare with the displayed map before the first user event so that a
      // no-op cannot rewrite Markdown and remount a still-active editor.
      initialRendering = captureDocument(this.editor.getDocument()).text;
      interacted = true;
    };
    this.registerDomEvent(this.containerEl, 'pointerdown', recordInteraction, true);
    this.registerDomEvent(this.containerEl, 'keydown', recordInteraction, true);
    this.registerDomEvent(this.containerEl, 'input', recordInteraction, true);
    this.registerDomEvent(this.containerEl, 'click', recordInteraction, true);
    this.registerDomEvent(this.containerEl, 'wheel', recordInteraction, {capture:true, passive:true});
    this.visibleMount.run(this.containerEl, () => {
      this.editor = new MapEditor(this.containerEl, this.doc, this.plugin.editorOptions({
        readonly: !editable,
        onChange: doc => {
          if (this.closed || this.conflicted || !editable || !interacted) return;
          try {
            const draft = captureDocument(doc);
            if (initialRendering === draft.text) return;
            initialRendering = undefined;
            this.pending = draft;
          } catch (error) { this.plugin.report(error); return; }
          clearTimeout(this.timer);
          this.timer = setTimeout(() => this.plugin.run(() => this.saveNow(true)), this.plugin.settings.autosaveMs);
        },
        onSave: () => this.saveNow(),
        onAI: editable ? topic => this.plugin.generate(topic) : undefined,
      }));
      this.editor.setStatus(editable ? '可编辑代码块 · 自动保存到当前笔记' :
        nested ? '只读预览 · 请将导图代码块独立放在正文中' : '只读预览 · 源代码块重复或位置不明确');
    }, error => {
      this.containerEl.empty();
      el('p', this.containerEl, 'mw-error', `无法载入导图：${errorText(error)}`);
    });
    this.registerDomEvent(this.containerEl, 'focusout', event => {
      // Quill's edit box is attached to document.body, outside this container.
      // Entering it is not a request to finish editing and save the old model.
      if (!(event.relatedTarget instanceof Node) || !this.containerEl.contains(event.relatedTarget)) this.plugin.run(() => this.saveNow(true));
    });
  }
  private async saveNow(background = false): Promise<void> {
    if (this.closed || this.conflicted) return;
    if (!prepareEditorSave(this.editor, background)) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.plugin.run(() => this.saveNow(true)), this.plugin.settings.autosaveMs);
      return;
    }
    clearTimeout(this.timer);
    const draft = this.pending;
    if (!this.queue || !draft) return;
    const text = normalizeFenceBody(draft.text);
    try {
      if (draft.problem) await preserveRejectedDraft(draft, this.recovery!);
      const result = await this.queue.save(text);
      if (result !== 'conflict') {
        this.baseline = text;
        if (this.pending?.text === draft.text && !this.pending.problem) this.pending = undefined;
        this.editor?.setStatus(this.editor.isEditingText() ? '文字编辑中 · 完成编辑后自动保存' : this.pending ? '有修改，等待保存…' : '代码块已保存');
      }
    } catch (error) { this.editor?.setStatus(`保存失败：${errorText(error)}`); throw error; }
  }
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.visibleMount.cancel();
    this.closing = (async () => {
      this.editor?.flush();
      this.editor?.setReadonly(true);
      clearTimeout(this.timer);
      try { await this.saveNow(); await this.queue?.flush(); }
      catch (error) {
        if (!this.file || !this.pending) throw error;
        const path = this.pending.problem ? await this.recovery!.save(this.pending.text) : await this.plugin.conflictCopy(this.file, this.pending.text);
        new Notice(`未保存的代码块已保留到：${path}`, 12000);
      }
      this.closed = true;
      this.editor?.destroy();
      this.editor = undefined;
      this.pending = undefined;
      this.recovery = undefined;
      this.plugin.embedded.delete(this);
    })().catch(error => {
      this.editor?.setReadonly(false);
      this.closing = undefined;
      throw error;
    });
    return this.closing;
  }
  onunload(): void { void this.close().catch(error => this.plugin.report(error)); }
}

class NotePicker extends FuzzySuggestModal<TFile> {
  constructor(private plugin: ChxMindMapPlugin, private apply: (url: string, title: string) => void) { super(plugin.app); this.setPlaceholder('选择要链接的笔记'); }
  getItems(): TFile[] { return this.app.vault.getMarkdownFiles(); }
  getItemText(file: TFile): string { return file.path; }
  onChooseItem(file: TFile): void { this.apply(`vault://${encodeURIComponent(file.path)}`, file.basename); }
}

class HistoryModal extends Modal {
  constructor(private plugin: ChxMindMapPlugin, private file: TFile, private entries: Snapshot[], private restore: (text: string) => Promise<void>) { super(plugin.app); }
  onOpen(): void {
    el('h2', this.contentEl, '', `${this.file.basename} · 本地历史`);
    el('p', this.contentEl, '', '每个文件最多保留 20 个版本（总计约 20 MiB）。恢复前会备份当前版本。');
    if (!this.entries.length) el('p', this.contentEl, 'mw-muted', '还没有历史版本；保存修改后会记录。');
    for (const entry of [...this.entries].reverse()) {
      const row = el('div', this.contentEl, 'mw-history-row');
      let title = '';
      try { title = plainText(parseDocument(entry.text).map.root.data.text); }
      catch { title = '无法读取的历史版本'; }
      el('span', row, '', `${new Date(entry.time).toLocaleString()} · ${title.slice(0, 60)}`);
      button(row, '恢复此版本', async () => { await this.restore(entry.text); this.close(); });
    }
  }
  onClose(): void { this.contentEl.empty(); }
}

class CopyTextModal extends Modal {
  constructor(private plugin: ChxMindMapPlugin, private title: string, private text: string) { super(plugin.app); }
  onOpen(): void {
    el('h2', this.contentEl, '', this.title);
    el('p', this.contentEl, '', '将以下链接粘贴到笔记。此预览为静态快照；导图修改后可重新导出。');
    const area = el('textarea', this.contentEl, 'mw-copy-text'); area.value = this.text; area.readOnly = true;
    button(this.contentEl, '复制链接', async () => { await navigator.clipboard.writeText(this.text); new Notice('链接已复制'); });
  }
  onClose(): void { this.contentEl.empty(); }
}

class ChxMindMapSettings extends PluginSettingTab {
  constructor(private plugin: ChxMindMapPlugin) { super(plugin.app, plugin); }
  display(): void {
    this.containerEl.empty();
    el('h2', this.containerEl, '', 'ChxMindMap 思维导图');
    new Setting(this.containerEl).setName('新建导图文件夹').setDesc('库内相对路径；留空表示根目录。').addText(text => text.setValue(this.plugin.settings.folder).onChange(value => { this.plugin.settings.folder = value.trim(); this.plugin.run(() => this.plugin.saveSettings()); }));
    new Setting(this.containerEl).setName('自动保存延迟（毫秒）').setDesc('250–10000；默认 800。').addText(text => text.setValue(String(this.plugin.settings.autosaveMs)).onChange(value => {
      const ms = Number(value);
      if (Number.isFinite(ms) && ms >= 250 && ms <= 10000) { this.plugin.settings.autosaveMs = Math.round(ms); this.plugin.run(() => this.plugin.saveSettings()); }
    }));
    el('h3', this.containerEl, '', '可选 AI 生成');
    el('p', this.containerEl, '', '仅点击编辑器中的“AI 生成分支”并提交主题时发起请求。仅发送输入主题，不发送当前笔记或整张导图。服务地址和模型会保存；密钥仅在本次插件会话内存中保留。');
    new Setting(this.containerEl).setName('OpenAI 兼容服务地址').setDesc('例如 https://api.openai.com/v1，也可填写完整 /chat/completions 地址。').addTextArea(text => text.setValue(this.plugin.settings.aiEndpoint).onChange(value => { this.plugin.settings.aiEndpoint = value.trim(); this.plugin.run(() => this.plugin.saveSettings()); }));
    new Setting(this.containerEl).setName('模型').addText(text => text.setValue(this.plugin.settings.aiModel).onChange(value => { this.plugin.settings.aiModel = value.trim(); this.plugin.run(() => this.plugin.saveSettings()); }));
    new Setting(this.containerEl).setName('本次会话 API Key').setDesc('不会写入插件配置；插件重载后需要重新输入。').addText(text => {
      text.inputEl.type = 'password'; text.inputEl.autocomplete = 'off'; text.setValue(this.plugin.sessionKey).onChange(value => { this.plugin.sessionKey = value.trim(); });
    });
  }
}

