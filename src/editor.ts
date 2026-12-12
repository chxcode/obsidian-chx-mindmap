import {brand, colorPreview, glyph, illustrate, irisTheme, picker, tool, views, viewSwitch, zoomTools, type Glyph} from './workspace-ui';
import {stabilizeEditHistory} from './engine-history';
import {paperInk, pickerColor} from './canvas-appearance';
import MindMap from 'simple-mind-map/index.js';
import Drag from 'simple-mind-map/src/plugins/Drag.js';
import Select from 'simple-mind-map/src/plugins/Select.js';
import KeyboardNavigation from 'simple-mind-map/src/plugins/KeyboardNavigation.js';
import RichText from 'simple-mind-map/src/plugins/RichText.js';
import Formula from 'simple-mind-map/src/plugins/Formula.js';
import AssociativeLine from 'simple-mind-map/src/plugins/AssociativeLine.js';
import OuterFrame from 'simple-mind-map/src/plugins/OuterFrame.js';
import Export from 'simple-mind-map/src/plugins/Export.js';
import Painter from 'simple-mind-map/src/plugins/Painter.js';
import MiniMap from 'simple-mind-map/src/plugins/MiniMap.js';
import RainbowLines from 'simple-mind-map/src/plugins/RainbowLines.js';
import NodeImgAdjust from 'simple-mind-map/src/plugins/NodeImgAdjust.js';
import DOMPurify from 'dompurify';
import {exportLinkedPdf, type PdfNodeLink} from './pdf-export';
import {branchExportDocument, type ExportEngine, type ExportMap, type RenderedNode} from './export-scope';
import {createDocument, MAX_INPUT_BYTES, type MindMapDocument, type MapNode, type NodeData} from './model';
import {importFile,exportFile,taskState} from './formats';
import {flattenNodes,plainText,safeUrl,applyNumbering,applyLineNumbers,collectTags,sanitizeMapForRender,reconcileRenderedMap,sameJSON} from './editor-utils';
import {el,button,select,field,textDialog,createDialog,download} from './ui';
import {BoardHistory} from './board-history';
import {hasRichTitle,OutlineView} from './outline-view';
import {literalNodeText,nodeMatches,matchLocation,renderedMatch,paintMatch} from './node-search';
import {FreeTreeBoard} from './free-trees';
import {cloneImportedMap} from './import-tree';
import {disposeEngine} from './engine-lifecycle';

for(const plugin of [Drag,Select,KeyboardNavigation,RichText,Formula,AssociativeLine,OuterFrame,Export,Painter,MiniMap,RainbowLines,NodeImgAdjust]) MindMap.usePlugin(plugin);

export const layouts:[string,string][]=[['logicalStructure','向右逻辑图'],['logicalStructureLeft','向左逻辑图'],['mindMap','思维导图'],['organizationStructure','组织结构'],['catalogOrganization','目录组织'],['timeline','水平时间轴'],['timeline2','交错时间轴'],['verticalTimeline','竖向时间轴'],['verticalTimeline2','竖向时间轴Ⅱ'],['verticalTimeline3','竖向时间轴Ⅲ'],['fishbone','鱼骨图'],['fishbone2','鱼骨图Ⅱ'],['rightFishbone','向右鱼骨图'],['rightFishbone2','向右鱼骨图Ⅱ']];
const palettes:Record<string,string[]>={ '海盐':['#147d92','#c8edf0','#f2fafb','#183b43'], '青竹':['#37745b','#dcead9','#f7faf5','#233a2b'], '暮色':['#6154a4','#e7e2f5','#f8f6fe','#363047'], '珊瑚':['#ba605b','#fae0da','#fff9f6','#553b38'], '夜航':['#9ab6ff','#354159','#202630','#e4eafa'], '中国色':['#b83b39','#f2e3c3','#faf6eb','#483b31'], '马卡龙':['#db8bb1','#f4dcec','#fcf8fb','#614756']};
const presetThemes = new Map<string,object>(Object.entries(palettes).map(([name,[accent,branch,paper,ink]]) => [name, {
  backgroundColor:paper, lineColor:accent,
  root:{fillColor:accent,color:paperInk(accent),fontSize:26,borderRadius:14},
  second:{fillColor:branch,color:ink,fontSize:18,borderRadius:10},
  node:{fillColor:paper,color:ink,fontSize:16},
}]));

interface EditorNode {
  isRoot:boolean;
  nodeData:MapNode;
  group:{node:SVGElement};
  active():void;
  getData():NodeData;
  getData(key:'uid'|'text'):string;
}

interface EditorAppearance {
  theme?: {config?:object};
  mwFollowHostAppearance?:boolean;
}

// The vendor package has no declarations for the command/selection APIs.
interface EditingEngine {
  command: {
    originAddHistory():void;
    pause():void;
    clearHistory():void;
    recovery():void;
    history:string[];
    activeHistoryIndex:number;
  };
  renderer: {
    activeNodeList: EditorNode[];
    findNodeByUid(uid:string): EditorNode | undefined;
    clearActiveNodeList():void;
    textEdit:{isShowTextEdit():boolean; hideEditTextBox():void};
  };
  richText?:{showTextEdit:boolean; isCompositing:boolean};
  view:{translateXY(x:number,y:number):void; fit():void};
  getData():MapNode;
  getData(config:true):{root:MapNode};
  updateData(root:MapNode):void;
  getCustomThemeConfig():object;
  setThemeConfig(config:object):void;
}

presetThemes.set('鸢尾',irisTheme);

// Only newly created maps use the new preset. Older maps keep their stored paper and styles.
export function newWorkspaceDocument(title?:string) {
  const doc=createDocument(title);
  doc.map.theme.config=structuredClone(irisTheme);
  return doc;
}

export interface EditorOptions {
  onImportNew?: (doc: MindMapDocument) => Promise<void>;
  onVaultPreview?: () => Promise<void>;
  onChange:(doc:MindMapDocument)=>void; onSave:()=>Promise<void>; onOpenLink?:(url:string)=>void; resolveExportLink?:(url:string)=>string; onPickNote?:(apply:(url:string,title:string)=>void)=>void; onHistory?:()=>void; onAI?:(topic:string)=>Promise<MindMapDocument>; onNotice?:(text:string)=>void; readonly?:boolean; allowFreeTrees?:boolean; }

export class MapEditor {
  private rows:OutlineView;
  private outlineDraft?: () => void;
  private outlineTimer?: ReturnType<typeof setTimeout>;
  private composingOutline = false;
  private compactInspectorOpen = false;
  private wideInspectorOpen = true;
  private readonly openInspectorSections = new Set<string>(['样式']);
  private inspectorUid?: string;
  private compact: boolean;
  private inspectorButton: HTMLButtonElement;
  private miniButton: HTMLButtonElement;
  private writeControls: Array<HTMLButtonElement | HTMLSelectElement> = [];
  private searchButton: HTMLButtonElement;
  private modeSelect: HTMLSelectElement;
  private themeSelect: HTMLSelectElement;
  private selectView:(mode:string)=>void;
  private refreshTheme:()=>void;
  private refreshMode:()=>void;
  private zenButton: HTMLButtonElement;
  private exitZen: HTMLButtonElement;
  private searchPanel?: HTMLElement;
  private searchHit?: string;
  private closeSearch?: (restoreFocus?: boolean) => void;
  private presentation?: {mode:string; view:unknown; scroll:number; status:string; trigger:HTMLElement | null};
  private closeContext?: () => void;
  private boardHistory:BoardHistory;
  private freeTrees?:FreeTreeBoard;private inertiaFrame=0;
  engine:any; root:HTMLDivElement; canvas:HTMLDivElement; inspector:HTMLDivElement; outline:HTMLDivElement; status:HTMLElement; mini:HTMLElement;
  private observer:ResizeObserver;private original:MindMapDocument;private baseline:any;private active:any[]=[];private disposed=false;private loading=true;private changeTimer?:ReturnType<typeof setTimeout>;private mode='map';private blank=false;private focused:string|null=null;private focusRoot:any=null;private focusHistory?:{history:any[];index:number};private presentIndex=-1;private readonly:boolean;private cleanup:Array<()=>void>=[];
  constructor(host:HTMLElement,doc:MindMapDocument,private options:EditorOptions) {
    this.original=structuredClone(doc);for(const {node} of flattenNodes(this.original.map.root))node.data.uid ||= crypto.randomUUID();this.readonly=!!options.readonly;
    this.root=el('div',host,'mw-editor');this.root.tabIndex=0;
    this.compact = this.root.clientWidth <= 720;
    this.wideInspectorOpen = options.allowFreeTrees !== false;
    const header=el('div',this.root,'mw-header');
    const identity=el('div',header,'mw-identity');
    brand(identity);
    this.status=el('span',identity,'mw-status','正在载入…');
    this.status.setAttribute('role','status');
    const files=el('div',header,'mw-file-actions');
    this.writeControls.push(tool(files,'save','保存',()=>options.onSave(),'保存 (⌘ / Ctrl + S)'));
    if(options.onHistory)this.writeControls.push(tool(files,'history','历史',options.onHistory));
    this.writeControls.push(tool(files,'import','导入',()=>this.pickImport()));
    tool(files,'export','导出',()=>this.exportDialog()).classList.add('mw-primary');
    this.selectView=viewSwitch(header,v=>this.setMode(v));
    this.selectView('map');

    const toolbar=el('div',this.root,'mw-toolbar');
    const history=el('div',toolbar,'mw-group mw-undo');
    this.writeControls.push(tool(history,'back','↶',()=>this.command('BACK'),'撤销',true),
      tool(history,'forward','↷',()=>this.command('FORWARD'),'重做',true));
    const edit=el('div',toolbar,'mw-group mw-insert');
    this.writeControls.push(
      tool(edit,'child','＋ 子节点',()=>this.command('INSERT_CHILD_NODE'),'添加子节点 (Tab)'),
      tool(edit,'sibling','＋ 同级',()=>this.command('INSERT_NODE'),'添加同级节点 (Enter)'),
      tool(edit,'trash','删除',()=>this.command('REMOVE_NODE'),'删除',true),
    );
    const appearance=el('div',toolbar,'mw-group mw-appearance');
    const layout=select(appearance,layouts,doc.map.layout||'logicalStructure',v=>{
      if(!this.readonly){this.engine.setLayout(v);this.changed();}
    },'布局');
    picker(appearance,layout,'map');
    this.themeSelect=select(appearance,[['','默认主题'],...Array.from(presetThemes.keys(),k=>[k,k] as [string,string]),['custom','自定义']],'',v=>this.theme(v),'主题');
    this.themeSelect.options[this.themeSelect.options.length-1].disabled=true;
    this.refreshTheme=picker(appearance,this.themeSelect,'style');
    this.writeControls.push(layout,this.themeSelect);
    for(const control of this.writeControls) control.disabled=this.readonly;
    this.modeSelect=select(appearance,views,'map',v=>this.setMode(v),'视图');
    this.refreshMode=picker(appearance,this.modeSelect,'layers');
    this.modeSelect.parentElement!.classList.add('mw-view-picker');
    const more=el('div',toolbar,'mw-group mw-tools');
    this.searchButton=tool(more,'search','搜索',()=>this.searchDialog(),'搜索与替换');
    this.searchButton.setAttribute('aria-expanded','false');
    tool(more,'present','演示',()=>this.startPresentation());
    const blank=tool(more,'blank','填空',()=>{
      this.blank=!this.blank;
      this.root.classList.toggle('mw-blank',this.blank);
      blank.setAttribute('aria-pressed',String(this.blank));
    },'填空练习');
    blank.setAttribute('aria-pressed','false');
    this.zenButton=tool(more,'zen','专注',()=>this.setZen(true),'进入专注');
    const props=el('div',toolbar,'mw-group mw-props');
    this.inspectorButton=tool(props,'panel','属性',()=>{
      if(this.compact)this.compactInspectorOpen=!this.compactInspectorOpen;
      else this.wideInspectorOpen=!this.wideInspectorOpen;
      this.syncInspectorLayout();
    });
    const body=el('div',this.root,'mw-body');this.canvas=el('div',body,'mw-canvas');this.canvas.tabIndex=0;this.outline=el('div',body,'mw-outline');this.outline.hidden=true;this.inspector=el('div',body,'mw-inspector');this.mini=el('div',this.canvas,'mw-minimap');
    this.miniButton=button(body,'小地图',()=>{
      const open=this.miniButton.getAttribute('aria-expanded')!=='true';
      this.miniButton.setAttribute('aria-expanded',String(open));
      this.mini.classList.toggle('mw-mini-open',open);
    });
    illustrate(this.miniButton,'compass');
    this.miniButton.classList.add('mw-mini-toggle');
    this.miniButton.setAttribute('aria-expanded','false');
    this.syncInspectorLayout();
    this.rows = new OutlineView(this.outline,{
      select:uid => this.selectOutlineRow(uid),
      bindTitle:(input,uid) => this.editOutlineTitle(input,uid),
      editRich:uid => this.editRichTitle(uid),
      remove:() => this.command('REMOVE_NODE'),
      task:(uid,checked) => this.changeWhole(root => {
        const item=flattenNodes(root).find(({node}) => node.data.uid === uid);
        if (item) item.node.data.mwTask = checked;
      }),
    });
    this.exitZen=button(this.root,'退出专注',()=>this.setZen(false),'退出专注 (Esc)');
    this.exitZen.classList.add('mw-exit-zen');
    this.exitZen.hidden=true;
    this.root.addEventListener('keydown',event => {
      const target = event.target as HTMLElement;
      if (this.mode === 'map' || this.readonly || event.isComposing || !(event.ctrlKey || event.metaKey)
        || target.closest('.mw-editor') !== this.root || target.closest('input:not([type=checkbox]),textarea,select,[role=dialog],.mw-search-panel')) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      event.stopPropagation();
      this.command(key === 'y' || event.shiftKey ? 'FORWARD' : 'BACK');
    });
    const safe=sanitizeMapForRender(this.original.map,cleanHTML);this.baseline=structuredClone(safe);
    const viewData = restoredViewport(safe.view);
    this.syncPaperAppearance(safe.theme?.config);
    this.engine=new MindMap({el:this.canvas,data:safe.root,layout:safe.layout||'logicalStructure',theme:'default',themeConfig:safe.theme?.config||{},readonly:this.readonly,fit:!viewData,viewData,defaultInsertSecondLevelNodeText:'分支主题',defaultInsertBelowSecondLevelNodeText:'子主题',enableShortcutOnlyWhenMouseInSvg:false,customCheckEnableShortcut:(e:KeyboardEvent)=>{
      if (e.isComposing || e.keyCode === 229) return false;
      const t=e.target;if(!(t instanceof this.root.ownerDocument.defaultView!.Element))return false;const rich=this.engine?.richText;const editing=rich?.showTextEdit&&rich.quill?.root?.contains(t);return !this.readonly&&this.mode==='map'&&this.presentIndex<0&&(editing||((t===this.canvas||t===this.root||this.canvas.contains(t))&&t.closest('.mw-editor')===this.root&&!t.closest('input,textarea,select,button,.mw-zoom,.mw-dialog,.mw-inspector')));
    },beforeShortcutRun:(key:string)=>{if(!['Control+z','Control+y'].includes(key))this.engine?.command.originAddHistory();return false;},enableEditFormulaInRichTextEdit:true,getKatexOutputType:()=> 'mathml',enableNodeTransitionMove:false,addHistoryOnInit:true,nodeTextEditZIndex:1000,exportPaddingX:30,exportPaddingY:30,errorHandler:(_code:string,error:Error)=>this.notice(error?.message||'导图操作失败'),rainbowLinesConfig:{open:!!safe.mwRainbow},beforeTextEdit:()=>!this.readonly});
    // Formula's default edit transform interpolates data-value into HTML.
    // Keep its normal formula parsing on save, but use text nodes on entry.
    this.engine.opt.transformRichTextOnEnterEdit=formulaHTMLForEditing;
    stabilizeEditHistory(this.engine.command,this.canvas.ownerDocument,[this.engine.opt.defaultInsertSecondLevelNodeText,this.engine.opt.defaultInsertBelowSecondLevelNodeText], targets => this.canRemove(targets));
    this.engine.on('data_change',()=>{
      this.changed();
      if (this.mode !== 'map' && !this.outlineDraft) this.renderOutline();
    });
    this.engine.on('node_active',(_node:any,list:any[])=>{
      if (this.mode === 'map') {
        this.active = list || [];
        this.rows.select(this.active[0]?.getData('uid'));
      } else {
        // The engine dispatches this event asynchronously. A previous SVG
        // selection must never override a more recent pointer or keyboard row.
        const target = this.rows.selected && this.engine.renderer.findNodeByUid(this.rows.selected);
        this.active = target ? [target] : [];
      }
      this.showInspector();
      if (this.compactPanelVisible()) this.revealSelection();
    });
    const syncZoom=zoomTools(this.canvas,this.engine.view);
    this.engine.on('view_data_change',()=>{syncZoom();if(!this.presentation)this.changed();});
    this.engine.on('node_tree_render_end',()=>{this.decorate();this.updateMini();});
    this.engine.on('node_contextmenu',(e:MouseEvent,node:any)=>{e.preventDefault();if(this.readonly)return;this.active=[node];this.showInspector();this.showContext(e,node);});
    this.installRichTools();
    this.canvas.addEventListener('click',this.linkClick,true);this.cleanup.push(()=>this.canvas.removeEventListener('click',this.linkClick,true));
    this.canvas.addEventListener('pointerdown',()=>this.canvas.focus({preventScroll:true}));
    const onBlank = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target.closest('.mw-editor') !== this.root ||
          !target.closest('.mw-canvas,.mw-outline') ||
          target.closest('.smm-node,.mw-free-tree,.mw-minimap,.mw-zoom,.mw-outline-row,input,textarea,button,a,[contenteditable]')) return;
      if (!this.closeSearch && !this.compactPanelVisible()) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== 'contextmenu') return;
      if (this.closeSearch) this.closeSearch(false);
      else this.dismissInspector();
    };
    // Preserve the selection while dismissing the top overlay, before the SVG handles a blank click.
    body.addEventListener('mousedown', e => { if (e.button === 2) onBlank(e); },true);
    body.addEventListener('contextmenu',onBlank,true);
    this.root.addEventListener('keydown',e=>{
      if ((e.target as HTMLElement).closest('.mw-editor')!==this.root || e.isComposing || e.keyCode===229) return;
      if ((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s') {
        e.preventDefault();
        if (!this.readonly) void options.onSave().catch(err=>this.notice(String(err)));
      }
      if (e.key==='Escape') {
        if (this.closeContext) { this.closeContext(); this.canvas.focus({preventScroll:true}); }
        else if (this.closeSearch) this.closeSearch();
        else if (this.compactPanelVisible()) this.dismissInspector();
        else if (this.presentIndex>=0) this.stopPresentation();
        else if (!this.exitZen.hidden) this.setZen(false);
        else return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (this.presentIndex>=0 && ['ArrowRight','ArrowLeft',' '].includes(e.key) &&
          !(e.key===' ' && (e.target as Element).closest('button'))) {
        e.preventDefault();
        this.stepPresentation(e.key==='ArrowLeft'?-1:1);
      }
    });
    this.observer=new ResizeObserver(()=>{
      if(this.disposed||!this.root.clientWidth)return;
      const compact=this.root.clientWidth<=720;
      const crossed=compact!==this.compact;
      if(crossed){
        this.compact=compact;
        this.syncInspectorLayout();
      }
      if(!this.canvas.clientWidth||!this.canvas.clientHeight)return;
      this.engine.resize();
      if (crossed || this.compactPanelVisible()) this.revealSelection();
    });
    this.observer.observe(this.root);
    this.observer.observe(this.canvas);
    this.boardHistory=new BoardHistory(this.engine);
    if(this.options.allowFreeTrees!==false){if(!Array.isArray(this.original.map.mwFreeTrees))this.original.map.mwFreeTrees=[];
    this.freeTrees=new FreeTreeBoard(this.canvas,{record:edit=>this.boardHistory.record(edit),getTrees:()=>this.original.map.mwFreeTrees,onChange:()=>this.changed(),readonly:()=>this.readonly,createEditor:(host,map,onChange)=>{const child=new MapEditor(host,{schemaVersion:1,map},{...this.options,onHistory:undefined,onVaultPreview:undefined,onChange:doc=>onChange(doc.map),onSave:async()=>{this.flush();await this.options.onSave();},readonly:this.readonly,allowFreeTrees:false});return child;}});this.freeTrees.render();}
    this.installInertia();
    this.showInspector();this.loading=false;this.root.classList.toggle('mw-readonly',this.readonly);this.setStatus('已载入');
  }
  private notice(text:string){this.options.onNotice?.(text);this.setStatus(text);}
  setStatus(text:string) {
    this.status.textContent=text;
    this.status.title=text;
    this.status.dataset.state=/失败|冲突|未保存|无法|已删除|未覆盖/.test(text)?'error'
      :/已保存|已载入|保存成功|自动保存到|完成$/.test(text)?'ok'
      :/只读/.test(text)?'locked':/保存中|等待|有修改/.test(text)?'pending':'info';
  }
  private linkClick=(event:MouseEvent)=>{const a=(event.target as Element).closest('a');if(!a)return;const url=a.getAttribute('href')||a.getAttribute('xlink:href')||'';event.preventDefault();event.stopPropagation();if(safeUrl(url))this.options.onOpenLink?.(url);};
  private getDisplayMap():any {
    let map={...this.engine.getData(true)};
    if(this.presentation)map.view=this.presentation.view;
    if(this.focused&&this.focusRoot){const full=structuredClone(this.focusRoot);const item=flattenNodes(full).find(v=>v.node.data.uid===this.focused);if(item){item.node.data=map.root.data;item.node.children=map.root.children;}map.root=full;}
    return map;
  }
  getDocument():MindMapDocument {return {...this.original,map:reconcileRenderedMap(this.original.map,this.baseline,this.getDisplayMap())};}
  isEditingText():boolean {return !this.disposed&&(this.composingOutline||!!this.engine.renderer.textEdit.isShowTextEdit()||!!this.freeTrees?.isEditingText());}
  private changed(){if(this.loading||this.disposed||this.readonly)return;clearTimeout(this.changeTimer);this.changeTimer=setTimeout(()=>{this.changeTimer=undefined;this.options.onChange(this.getDocument());this.setStatus('有修改 · 自动保存中…');},220);}
  flush(){if(this.disposed)return;this.commitOutline();this.freeTrees?.flush();if(!this.readonly){this.engine.renderer.textEdit.hideEditTextBox();this.engine.command.originAddHistory();}if(this.changeTimer){clearTimeout(this.changeTimer);this.changeTimer=undefined;if(!this.readonly)this.options.onChange(this.getDocument());}}
  setReadonly(value:boolean){if(value!==this.readonly)this.closeSearch?.(false);if(value&&!this.readonly)this.flush();this.readonly=value;this.engine.setMode(value?'readonly':'edit');this.root.classList.toggle('mw-readonly',value);this.freeTrees?.setReadonly(value);
    for(const control of this.writeControls)control.disabled=value;
    this.closeContext?.();
    this.showInspector();
    if(this.mode!=='map')this.renderOutline();
  }
  private get editing():EditingEngine { return this.engine as EditingEngine; }

  private canRemove(appointed:unknown) {
    if (this.readonly || this.disposed) return false;
    const explicit = Array.isArray(appointed) ? appointed : appointed ? [appointed] : [];
    const nodes = explicit.length ? explicit as EditorNode[] : this.editing.renderer.activeNodeList;
    if (!nodes.length) return false;
    if (nodes.some(node => node.isRoot)) {
      this.notice('中心主题不能删除');
      return false;
    }
    if (this.searchHit && (nodes.length !== 1 || nodes[0].getData('uid') !== this.searchHit)) {
      const name = plainText(nodes[0].getData('text') || '').slice(0, 28) || '未命名';
      const count = flattenNodes(nodes[0].nodeData).length - 1;
      const target = nodes.length > 1 ? nodes.length+' 个节点' : '「'+name+'」'+(count ? '及 '+count+' 个子节点' : '');
      const message = '未删除'+target+'。请先选中此结果，或关闭搜索后操作。';
      const status = this.searchPanel?.querySelector('[role=status]');
      if (status) status.textContent = message;
      this.notice(message);
      return false;
    }
    return true;
  }

  private command(name:string,...args:any[]) {
    if (this.readonly) return;
    this.commitOutline();
    const insert = name === 'INSERT_CHILD_NODE' || name === 'INSERT_NODE';
    if (this.mode !== 'map' && !args.length && (insert || name === 'REMOVE_NODE')) {
      const uid = this.rows.selected ?? (insert ? this.engine.renderer.root.getData('uid') : undefined);
      if (!uid) { this.notice('请先选择要删除的节点'); return; }
      this.selectOutlineRow(uid,node => {
        if (!insert && node.isRoot) { this.notice('中心主题不能删除'); return; }
        if (insert) {
          const id=crypto.randomUUID();
          this.engine.execCommand(node.isRoot ? 'INSERT_CHILD_NODE' : name,false,[node],{uid:id});
          this.rows.select(id);
          this.renderOutline();
          this.rows.focusTitle(id);
        } else {
          this.engine.execCommand(name,[node]);
          this.rows.select(this.engine.renderer.activeNodeList[0]?.getData('uid'));
          this.renderOutline();
        }
      });
      return;
    }
    if (!insert && !['BACK','FORWARD','REMOVE_NODE'].includes(name)) this.engine.command.originAddHistory();
    if (insert && !args.length) {
      const selected = this.engine.renderer.activeNodeList || [];
      if (!selected.length || (name === 'INSERT_NODE' && selected.every((node:any) => node.isRoot))) {
        this.engine.execCommand('INSERT_CHILD_NODE',true,[this.engine.renderer.root]);
        return;
      }
    }
    this.engine.execCommand(name,...args);
    if (name === 'SET_NODE_DATA') this.engine.render();
  }
  private withNode(fn:(node:any)=>void){if(this.readonly)return;const n=this.active[0];if(!n){this.notice('请先选择节点');return;}fn(n);}
  private setNode(data:Record<string,any>){this.withNode(n=>this.command('SET_NODE_DATA',n,data));}
  private editableTarget(uid: string | undefined, action: string) {
    const reason = this.disposed ? '导图已关闭' : this.readonly ? '导图已变为只读' : undefined;
    const target = !reason && uid ? this.engine.renderer.findNodeByUid(uid) : undefined;
    if (!target) this.notice(`${reason ?? '原目标节点已删除或不可见'}，已取消${action}`);
    return target;
  }
  private changeWhole(fn:(root:MapNode)=>void, refreshOutline = true) {
    if(this.readonly)return;
    // A checkbox click is one independent undo step, even before the next animation frame.
    const engine = this.editing;
    engine.command.originAddHistory();
    const {root} = engine.getData(true);
    fn(root);
    engine.updateData(root);
    engine.command.originAddHistory();
    this.changed();
    if(refreshOutline && this.mode!=='map')this.renderOutline();
  }
  private syncInspectorLayout() {
    this.root.classList.toggle('mw-compact',this.compact);
    this.inspector.hidden=!(this.compact?this.compactInspectorOpen:this.wideInspectorOpen);
    this.inspectorButton.setAttribute('aria-expanded',String(!this.inspector.hidden));
    if (this.compactPanelVisible()) this.revealSelection();
  }
  private compactPanelVisible() {
    return this.compact && !this.inspector.hidden && !!this.inspector.getClientRects().length;
  }
  private dismissInspector() {
    this.compactInspectorOpen = false;
    this.syncInspectorLayout();
    this.inspectorButton.focus({preventScroll:true});
  }
  private revealSelection() {
    // Pan only the minimum distance necessary. Keep the zoom and the active node.
    if (!this.engine || !this.active[0] || this.mode !== 'map' || this.isEditingText()) return;
    const group = (this.active[0] as EditorNode).group.node;
    if (!group.isConnected) return;
    const pane = this.canvas.getBoundingClientRect();
    const right = this.compactPanelVisible() ? this.inspector.getBoundingClientRect().left : pane.right;
    let rect = group.getBoundingClientRect();
    if (rect.width > right-pane.left-16) {
      rect = group.querySelector('.smm-richtext-node-wrap,.smm-text-node')?.getBoundingClientRect() ?? rect;
    }
    if (!rect.width || !rect.height || right<=pane.left) return;
    const shift = (start:number,end:number,min:number,max:number) =>
      end-start > max-min ? min-start : Math.max(min-start,0)+Math.min(max-end,0);
    this.editing.view.translateXY(shift(rect.left,rect.right,pane.left+8,right-8),
      shift(rect.top,rect.bottom,pane.top+8,pane.bottom-8));
  }
  private syncPaperAppearance(config?: {backgroundColor?: string; backgroundImage?: string}) {
    const customPaper=Boolean(config?.backgroundColor || (config?.backgroundImage && config.backgroundImage!=='none'));
    this.canvas.classList.toggle('mw-follow-host',!customPaper && this.original.map.mwFollowHostAppearance!==false);
    const preset = [...presetThemes].find(([,theme]) => sameJSON(theme,config));
    this.themeSelect.value = preset?.[0] ?? (config && Object.keys(config).length ? 'custom' : '');
    this.themeSelect.options[this.themeSelect.options.length-1].hidden=this.themeSelect.value!=='custom';
    this.refreshTheme();
  }
  private theme(name:string) {
    const config=name===''?{}:presetThemes.get(name);
    if(config)this.changeAppearance(name===''?true:(this.original.map as EditorAppearance).mwFollowHostAppearance,config);
  }
  private changeAppearance(follow:boolean|undefined, config?:object) {
    if(this.readonly || this.disposed)return;
    this.flush();
    const original=this.original.map as EditorAppearance;
    const baseline=this.baseline as EditorAppearance;
    const before={
      display:this.editing.getCustomThemeConfig(),
      source:original.theme?.config??{},
      follow:original.mwFollowHostAppearance,
    };
    const after={display:config??before.display,source:config??before.source,follow};
    if(sameJSON(before,after))return;
    const apply=(state:typeof before)=>{
      // A preset replaces the complete configuration. Keep the original and
      // safe display copies distinct so undo also restores imported metadata.
      original.theme={...original.theme,config:state.source};
      baseline.theme={...baseline.theme,config:state.display};
      if(state.follow===undefined)delete original.mwFollowHostAppearance;
      else original.mwFollowHostAppearance=state.follow;
      this.editing.setThemeConfig(structuredClone(state.display));
      this.syncPaperAppearance(state.display);
      this.showInspector();
      this.changed();
    };
    this.boardHistory.record({undo:()=>apply(before),redo:()=>apply(after)});
    apply(after);
  }
  private setTask(uid:string,value:boolean|null) {
    const target=this.editableTarget(uid,'待办修改');
    if(!target)return;
    this.command('SET_NODE_DATA',target,{mwTask:value});
    this.editing.command.originAddHistory();
    this.showInspector();
  }
  private taskActions(node:EditorNode,add:(label:string,action:()=>void)=>void) {
    const uid=node.getData('uid');
    const current=taskState(node.getData());
    add(current===undefined?'添加待办':current?'标为未完成':'标为完成',()=>this.setTask(uid,current===false));
    if(current!==undefined)add('移除待办',()=>this.setTask(uid,null));
  }
  private showInspector(){
    this.renderInspector();
    if (this.readonly) {
      for (const control of Array.from(this.inspector.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,button:not(.mw-close-inspector),select'))) control.disabled = true;
    }
  }
  private inspectorSection(label: string) {
    const details=el('details',this.inspector,'mw-inspector-section');
    const title=el('summary',details);
    const icons:Record<string,Glyph>={'节点内容':'edit','样式':'style','分支工具':'branch','画布工具':'sliders'};
    glyph(title,icons[label]);
    el('span',title,'',label);
    glyph(title,'down');
    details.open=this.openInspectorSections.has(label);
    details.addEventListener('toggle',()=>{
      if(!details.isConnected)return;
      if(details.open)this.openInspectorSections.add(label);
      else this.openInspectorSections.delete(label);
    });
    return el('div',details,'mw-inspector-controls');
  }
  private renderInspector(){
    const n=this.active[0],uid=n?.getData('uid');
    if(this.inspectorUid!==uid)this.inspector.scrollTop=0;
    this.inspectorUid=uid;
    this.inspector.replaceChildren();
    const heading = el('div',this.inspector,'mw-inspector-heading');
    glyph(heading,n?'sliders':'layers');
    el('h4',heading,'',n?'节点属性':'画布工具');
    const close = tool(heading,'close','×',()=>{
      if (this.compact) this.dismissInspector();
      else {
        this.wideInspectorOpen=false;
        this.syncInspectorLayout();
        this.inspectorButton.focus({preventScroll:true});
      }
    },'关闭属性',true);
    close.classList.add('mw-close-inspector');
    if(!n){
      if (this.readonly) el('p',this.inspector,'mw-muted','只读预览，可搜索、缩放和导出。');
      else {
        const hints=el('div',this.inspector,'mw-hints');
        for (const [name,key] of [['添加子节点','Tab'],['添加同级','Enter'],['编辑文字','双击节点']]) {
          const line=el('div',hints);
          el('span',line,'',name);
          el('kbd',line,'',key);
        }
        hints.title='拖动节点调整层级，按住 ⌘ 或 Ctrl 点击多选';
      }
      this.globalTools(el('div',this.inspector,'mw-inspector-controls mw-canvas-tools'));
      return;
    }
    const applyToTarget = (command: string, ...args: unknown[]) => {
      const target = this.editableTarget(uid, '属性修改');
      if (target) this.command(command, target, ...args);
    };
    const preview=el('div',this.inspector,'mw-selected-name');
    glyph(preview,'branch');
    const nodeName=plainText(n.getData('text')||'')||'未命名节点';
    el('p',preview,'mw-selection',nodeName.slice(0,90)).title=nodeName;
    const common=el('div',this.inspector,'mw-node-actions');
    tool(common,'note','标注气泡',()=>textDialog(this.root,'标注（可拖动）',n.getData('mwCallout')||'',v=>applyToTarget('SET_NODE_DATA',{mwCallout:v})));
    tool(common,'flag','标记',()=>textDialog(this.root,'节点标记',n.getData('mwMarker')||'',v=>applyToTarget('SET_NODE_DATA',{mwMarker:v.slice(0,12)}),'可输入 emoji，例如 ⭐、⚠️、💡',false));
    this.taskActions(n,(label,action)=>{
      const b=tool(common,'check',label,action);
      if(label==='移除待办') b.classList.add('mw-remove-task');
    });
    tool(common,'link','链接',()=>textDialog(this.root,'超链接',n.getData('hyperlink')||'',v=>{if(v&&!safeUrl(v))throw new Error('仅支持 http、https、mailto、Obsidian 和笔记链接');applyToTarget('SET_NODE_HYPERLINK',v,'');},'',false));
    const content=this.inspectorSection('节点内容');
    button(content,'编辑文本',()=>{
      if(hasRichTitle(n.nodeData.data))this.editRichTitle(uid);
      else textDialog(this.root,'节点文本',plainText(n.getData('text')||''),v=>applyToTarget('SET_NODE_TEXT',v,false));
    });
    button(content,'富文本 / 公式',()=>this.editRichTitle(uid),'双击节点可使用富文本编辑；$...$ 输入公式');
    if(this.options.onPickNote)button(content,'链接库内笔记',()=>this.options.onPickNote?.((url,title)=>applyToTarget('SET_NODE_HYPERLINK',url,title)));
    button(content,'添加图片',()=>this.pickImage(uid));button(content,'备注',()=>textDialog(this.root,'节点备注',plainText(n.getData('note')||''),v=>applyToTarget('SET_NODE_NOTE',v)));
    button(content,'描述',()=>textDialog(this.root,'节点描述',n.getData('mwDescription')||'',v=>applyToTarget('SET_NODE_DATA',{mwDescription:v})));
    button(content,'标签',()=>this.tagsDialog(n));
    const styles=this.inspectorSection('样式');
    styles.classList.add('mw-node-style');
    const style=(key:string,label:string,type='text',fallback='')=>{
      const value=String(n.getStyle(key)||fallback);
      const input=field(styles,label,type==='color'?pickerColor(styles.ownerDocument,value):value,
        v=>applyToTarget('SET_NODE_STYLE',key,type==='number'?Number(v):v),type);
      if(type==='color')colorPreview(input,label,value);
      if(type==='text')input.title=value;
    };
    style('fillColor','背景','color','#e5f0f3');style('color','文字','color','#233d48');style('fontSize','字号','number','16');style('fontFamily','字体','text','system-ui');
    select(styles,[['rectangle','矩形'],['roundedRectangle','圆角'],['diamond','菱形'],['ellipse','椭圆'],['circle','圆形'],['parallelogram','平行四边形'],['octagonalRectangle','八角'],['outerTriangularRectangle','箭头'],['innerTriangularRectangle','凹箭头']],n.getStyle('shape')||'roundedRectangle',v=>applyToTarget('SET_NODE_SHAPE',v),'节点形状');
    const swatches=el('div',styles,'mw-swatches');for(const c of ['#ede9ff','#dce9ff','#d1f1eb','#e4f2d9','#ffebc8','#fce0e7','#6953ce','#576b87','#147d92','#37745b','#ba605b','#ffffff']){const b=button(swatches,'',()=>{
      applyToTarget('SET_NODE_STYLE','fillColor',c);
      const input=styles.querySelector<HTMLInputElement>('input[type=color]');
      if(input){input.value=c;input.dispatchEvent(new Event('input'));}
      for (const swatch of Array.from(swatches.querySelectorAll('button')))swatch.setAttribute('aria-pressed',String(swatch===b));
    },c);
    b.setAttribute('aria-label','背景色 '+c);
    b.setAttribute('aria-pressed',String(n.getStyle('fillColor')===c));
    b.style.background=c;}
    tool(styles,'eyedropper','屏幕取色',async()=>{const Eye=(window as any).EyeDropper;if(!Eye){this.notice('当前内核不支持屏幕取色，可使用颜色选择器');return;}const result=await new Eye().open();applyToTarget('SET_NODE_STYLE','fillColor',result.sRGBHex);});
    const advanced=this.inspectorSection('分支工具');
    button(advanced,'节点文本逐行编号',()=>this.changeWhole(root=>{const target=flattenNodes(root).find(x=>x.node.data.uid===n.getData('uid'))?.node;if(target)applyLineNumbers(target);}));
    button(advanced,'关联线',()=>{if(!this.readonly)this.engine.associativeLine.createLine(n);});button(advanced,'概要',()=>this.command('ADD_GENERALIZATION'));button(advanced,'外框（含子节点）',()=>this.command('ADD_OUTER_FRAME',this.active,{fill:'rgba(20,125,146,0.08)',strokeColor:'#147d92'}));button(advanced,'外框（仅此节点）',()=>this.setNode({mwSelfFrame:!n.getData('mwSelfFrame')}));
    button(advanced,'格式刷',()=>this.engine.painter.startPainter());button(advanced,'聚焦此分支',()=>this.focus(n));button(advanced,n.getData('mwHideText')?'显示文字':'隐藏文字',()=>this.setNode({mwHideText:!n.getData('mwHideText')}));
    this.globalTools(this.inspectorSection('画布工具'));
  }
  private globalTools(host: HTMLElement){
    const paper=this.engine.getCustomThemeConfig();
    if(!paper?.backgroundColor&&(!paper?.backgroundImage||paper.backgroundImage==='none')){
      const label=el('label',host,'mw-host-appearance');
      const check=el('input',label);
      check.type='checkbox';
      check.checked=this.original.map.mwFollowHostAppearance!==false;
      el('span',label,'','深色画布跟随 Obsidian');
      check.addEventListener('change',()=>this.changeAppearance(check.checked));
    }else{
      tool(host,'redo','恢复默认并跟随 Obsidian',()=>this.theme(''));
    }
    if (this.options.allowFreeTrees!==false) tool(host,'layers','＋ 自由树',()=>this.freeTrees?.add(newWorkspaceDocument('自由主题').map));
    tool(host,'number','整树编号 / 还原',()=>this.changeWhole(root=>applyNumbering(root)));
    const toggle=(name:string,key:string,apply:(enabled:boolean)=>void)=>{
      const control=button(host,name,()=>{
        if(this.readonly)return;
        const next=!this.original.map[key];
        this.original.map[key]=next;
        apply(next);
        control.setAttribute('aria-pressed',String(next));
        this.changed();
      });
      control.classList.add('mw-toggle');
      control.setAttribute('aria-pressed',String(!!this.original.map[key]));
    };
    toggle('惯性拖动','mwInertia',on=>this.notice(on?'已开启惯性拖动':'已关闭惯性拖动'));
    toggle('彩虹连线','mwRainbow',open=>this.engine.rainbowLines.updateRainLinesConfig({open}));
    toggle('手绘风格','mwSketch',()=>this.decorate());
    toggle('流动虚线','mwFlow',()=>this.decorate());
    tool(host,'expand','展开全部',()=>this.command('EXPAND_ALL'));
    tool(host,'collapse','收起全部',()=>this.command('UNEXPAND_ALL'));
    tool(host,'list','粘贴 Markdown / 文本',()=>textDialog(this.root,'粘贴大纲','',async v=>{
      const doc=await importFile('outline.md',new TextEncoder().encode(v));
      this.importDocument(doc,true);
    }));
    if(this.focused)tool(host,'redo','退出分支聚焦',()=>this.exitFocus());
    if(this.options.onAI)tool(host,'bolt','AI 生成分支',()=>this.aiDialog());
  }
  private aiDialog() {
    const target=this.active[0]??this.engine.renderer.root;
    if(this.readonly||!this.options.onAI||!target)return;
    const uid=target.getData('uid');
    const name=plainText(target.getData('text')||'').slice(0,60);
    textDialog(this.root,'AI 生成','',async(topic,signal)=>{
      this.notice('正在请求你配置的 AI 服务…');
      const generate=this.options.onAI!;
      let doc:MindMapDocument;
      try { doc=await generate(topic); }
      catch(error) { if(signal.aborted||this.disposed)return;throw error; }
      if(signal.aborted||this.disposed||this.readonly)return;
      if(!this.engine.renderer.findNodeByUid(uid)){
        this.notice('原目标节点已删除或不可见，未添加分支');
        return;
      }
      this.importDocument(doc,true,uid);
    },`仅发送输入的主题。生成结果将作为「${name}」的子分支。`);
  }
  private tagsDialog(n:any){const uid=n.getData('uid');const wrap=textDialog(this.root,'标签（逗号分隔）',(n.getData('tag')||[]).map((t:any)=>typeof t==='string'?t:t.text).join(', '),v=>{const target=this.editableTarget(uid,'标签修改');if(!target)return;const tags=[...new Set(v.split(/[,，]/).map(s=>s.trim()).filter(Boolean))];this.command('SET_NODE_TAG',target,tags);this.original.map.mwRecentTags=[...new Set([...tags,...(this.original.map.mwRecentTags||[])])].slice(0,20);this.changed();});const chips=el('div',wrap.querySelector('.mw-dialog') as HTMLElement,'mw-tag-list');for(const tag of [...new Set([...collectTags(this.engine.getData()),...(this.original.map.mwRecentTags||[])])] as string[]){button(chips,tag,()=>{const input=wrap.querySelector('textarea')!;input.value=[...new Set([...input.value.split(/[,，]/).map(x=>x.trim()).filter(Boolean),tag])].join(', ');});}}
  private pickImage(uid: string) {
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        if (file.size > 10 * 1024 * 1024) throw new Error('图片上限为 10 MB');
        const byExtension: Record<string, string> = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'};
        const mime = file.type || byExtension[file.name.split('.').pop()?.toLowerCase() ?? ''];
        if (!Object.values(byExtension).includes(mime)) throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片');
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reader.onabort = () => reject(new Error('图片读取失败'));
          reader.readAsDataURL(file.type ? file : file.slice(0, file.size, mime));
        });
        const img = new Image();
        img.src = url;
        try { await img.decode(); } catch { throw new Error('无法解码所选图片'); }
        const target = this.editableTarget(uid, '添加图片');
        if (!target) return;
        const width = Math.min(300, img.naturalWidth);
        this.command('SET_NODE_IMAGE', target, {url, title:file.name, width, height:img.naturalHeight * width / img.naturalWidth});
      } catch (error) { this.notice(error instanceof Error ? error.message : String(error)); }
    };
    input.click();
  }

  pickImport() {
    if (this.disposed || this.readonly) return;
    const target = this.active[0] ?? this.engine.renderer.root;
    const uid: string | undefined = target?.getData('uid');
    const label = plainText(target?.getData('text') ?? '').slice(0, 60);
    const input = el('input');
    input.type = 'file';
    input.accept = '.json,.smm,.md,.txt,.xmind,.mm,.opml,.xlsx,.chxmap,.mindweave';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        let notice = '';
        if (file.size > MAX_INPUT_BYTES) throw new Error('导入文件大小超限（16 MiB）');
        const doc = await importFile(file.name, new Uint8Array(await file.arrayBuffer()), text => { notice = text; });
        if (this.disposed || this.readonly) return;
        const dialog = createDialog(this.root, '导入思维导图');
        el('p', dialog.box, '', file.name);
        const count = doc.map.mwFreeTrees?.length ?? 0;
        if (count) el('p', dialog.box, 'mw-muted',
          `文件含 ${count} 棵自由树。导入为新图可全部保留；插入分支只使用主树。`);
        if (notice) el('p', dialog.box, 'mw-muted', notice);
        const actions = el('div', dialog.box, 'mw-dialog-actions');
        const create = this.options.onImportNew;
        if (create) button(actions, '导入为新图', async () => {
          dialog.close();
          await create(doc);
          if (notice) this.options.onNotice?.(notice);
        });
        const insert = button(actions, `插入到「${label || '中心主题'}」`, () => {
          dialog.close();
          if (!this.editableTarget(uid, '导入分支')) return;
          this.importDocument(doc, true, uid);
          if (notice) this.notice(notice);
        });
        insert.disabled = !uid || !this.engine.renderer.findNodeByUid(uid);
        button(actions, '取消', dialog.close);
        const primary=actions.querySelector<HTMLButtonElement>('button:enabled:not(:last-child)');
        primary?.classList.add('mw-primary');
        (primary??actions.querySelector<HTMLButtonElement>('button:enabled'))?.focus();
      } catch (error) { this.notice(error instanceof Error ? error.message : String(error)); }
    };
    input.click();
  }
  importDocument(doc:MindMapDocument, asChild:boolean, targetUid?:string) {
    if(this.readonly)return;
    this.flush();
    const copy=cloneImportedMap(doc.map);
    const safe=sanitizeMapForRender(copy,cleanHTML);
    if(asChild){
      const target=targetUid===undefined
        ? this.active[0]??this.engine.renderer.root
        : this.engine.renderer.findNodeByUid(targetUid);
      if(!target)throw new Error('原目标节点已删除或不可见，未添加分支');
      const uid=target.getData('uid');
      const original=this.getDocument().map;
      const baseline=this.getDisplayMap();
      const parent=flattenNodes(original.root).find(item=>item.node.data.uid===uid)?.node;
      const baseParent=flattenNodes(baseline.root).find(item=>item.node.data.uid===uid)?.node;
      if(!parent||!baseParent)throw new Error('无法找到导入位置');
      (parent.children??=[]).push(copy.root);
      (baseParent.children??=[]).push(structuredClone(safe.root));
      // Existing cards keep their own editors, pending input and undo stacks.
      if(this.freeTrees)original.mwFreeTrees=this.original.map.mwFreeTrees;
      this.original.map=original;
      this.baseline=baseline;
      this.command('INSERT_CHILD_NODE',false,[target],safe.root.data,safe.root.children||[]);
    }else{
      this.original.map=copy;
      this.baseline=structuredClone(safe);
      this.engine.updateData(safe.root);
      if(!Array.isArray(this.original.map.mwFreeTrees))this.original.map.mwFreeTrees=[];
      this.freeTrees?.render();
      this.changed();
    }
    this.notice('已导入，可撤销');
  }
  private searchDialog() {
    if (this.searchPanel?.isConnected) { this.searchPanel.querySelector('input')?.focus(); return; }
    this.flush();
    const panel = el('section', this.root, 'mw-search-panel');
    this.root.insertBefore(panel, this.canvas.parentElement);
    panel.setAttribute('role', 'search');
    panel.setAttribute('aria-label', '搜索与替换');
    this.searchPanel = panel;
    this.searchButton.setAttribute('aria-expanded','true');
    const fields = el('div', panel, 'mw-search-controls');
    const query = field(fields, '查找', '', () => {});
    const replace = field(fields, '替换为', '', () => {});
    const info = el('span', panel, 'mw-search-info', '输入查找文字');
    info.setAttribute('role', 'status');
    const preview = el('span', panel, 'mw-search-preview');
    preview.setAttribute('aria-label', '当前命中');
    let selected: {uid: string; occurrence: number; count:number; source: string; anchor:string} | undefined;
    let unpaint: (() => void) | undefined;
    let rowHighlight: HTMLElement | undefined;
    let request = 0;
    const clearHighlight = () => {
      request++;
      this.searchHit = undefined;
      choose.disabled = true;
      unpaint?.(); unpaint = undefined;
      rowHighlight?.classList.remove('mw-row-hit'); rowHighlight = undefined;
      preview.replaceChildren();
    };
    // Rendering the engine may replace the DOM nodes referenced by the highlighted range.
    const paintCurrent = () => {
      unpaint?.(); unpaint = undefined;
      if (!selected || this.mode !== 'map') return;
      const group = this.engine.renderer.findNodeByUid(selected.uid)?.group?.node as Element | undefined;
      const text = group?.querySelector('.smm-richtext-node-wrap,.smm-text-node');
      const range = text && renderedMatch(text, query.value, selected.occurrence);
      if (range) unpaint = paintMatch(range);
    };
    this.engine.on('node_tree_render_end', paintCurrent);
    const close = (restoreFocus = true) => {
      clearHighlight();
      this.engine.off('node_tree_render_end', paintCurrent);
      this.engine.off('data_change', onData);
      this.canvas.removeEventListener('pointerdown', onBlank, true);
      panel.remove();
      this.searchPanel = undefined;
      this.searchButton.setAttribute('aria-expanded','false');
      this.closeSearch = undefined;
      if (restoreFocus) this.searchButton.focus({preventScroll:true});
    };
    const onBlank = (event: Event) => {
      const target = event.target as Element;
      if (target.closest('.smm-node,.mw-free-tree,.mw-minimap,.mw-zoom')) return;
      if (event.type === 'pointerdown' && (event as PointerEvent).button !== 0) return;
      close(false);
    };
    this.closeSearch = close;
    this.canvas.addEventListener('pointerdown', onBlank, true);
    const total = (list: ReturnType<typeof nodeMatches>) => list.reduce((n, item) => n + item.count, 0);
    const summary = (list: ReturnType<typeof nodeMatches>) => `匹配 ${total(list)} 处，涉及 ${list.length} 个节点`;
    const locate = (list: ReturnType<typeof nodeMatches>, index: number, message = '') => {
      clearHighlight();
      selected = undefined;
      const n = total(list);
      if (!n) { info.textContent = message || (query.value ? '没有匹配' : '输入查找文字'); return; }
      let occurrence = index;
      for (const match of list) {
        if (occurrence >= match.count) { occurrence -= match.count; continue; }
        const uid = match.data.uid;
        if (!uid) return;
        const location = matchLocation(match.data,query.value,occurrence);
        if (!location) return;
        selected = {uid, occurrence, count:match.count, source:match.data.text, anchor:location.anchor};
        this.searchHit = uid;
        choose.disabled = this.readonly;
        info.textContent = `${message ? message + ' · ' : ''}${index + 1} / ${n} 处，共 ${list.length} 个节点`;
        const snippet = location.snippet;
        if (snippet) { preview.append(snippet[0]); el('mark',preview,'',snippet[1]); preview.append(snippet[2]); }
        if (this.mode !== 'map') {
          const row = Array.from(this.outline.querySelectorAll<HTMLElement>('[data-uid]')).find(el => el.dataset.uid === uid);
          if (!row) choose.disabled = true;
          if (row) { rowHighlight = row; row.classList.add('mw-row-hit'); row.scrollIntoView({block:'nearest'}); }
          return;
        }
        const token = request;
        // Expand before resolving the live node, including a match inside a collapsed branch.
        this.engine.renderer.expandToNodeUid(uid, () => {
          if (!panel.isConnected || token !== request) return;
          const node = this.engine.renderer.findNodeByUid(uid);
          if (!node) return;
          this.engine.renderer.moveNodeToCenter(node, false);
          paintCurrent();
        });
        return;
      }
    };
    const selectedIndex = (list: ReturnType<typeof nodeMatches>) => {
      if (!selected) return -1;
      let start = 0;
      for (const item of list) {
        if (selected.uid === item.data.uid && selected.count === item.count && selected.occurrence < item.count &&
          (selected.source === item.data.text || matchLocation(item.data,query.value,selected.occurrence)?.anchor === selected.anchor)) {
          return start + selected.occurrence;
        }
        start += item.count;
      }
      return -1;
    };
    const navigate = (step: number) => {
      const list = nodeMatches(this.engine.getData(), query.value), n = total(list);
      const index = selectedIndex(list);
      locate(list, index < 0 ? (step > 0 ? 0 : n - 1) : (index + step + n) % n);
      single.disabled = this.readonly || !selected;
    };
    const previous = button(fields,'上一处',()=>navigate(-1));
    const next = button(fields,'下一处',()=>navigate(1));
    const commitDraft = () => {
      if (this.readonly || !panel.isConnected || this.disposed) return false;
      const rich = this.editing.richText;
      if (this.composingOutline || (rich?.showTextEdit && rich.isCompositing)) {
        info.textContent = '请先完成输入法选字';
        return false;
      }
      this.commitOutline();
      if (this.editing.renderer.textEdit.isShowTextEdit()) {
        this.editing.renderer.textEdit.hideEditTextBox();
        this.editing.command.originAddHistory();
      }
      return true;
    };
    const choose = button(fields,'选中此结果',()=>{
      if (!commitDraft() || !selected) return;
      const uid = selected.uid;
      if (this.mode !== 'map') { this.selectOutlineRow(uid); return; }
      const node = this.editing.renderer.findNodeByUid(uid);
      if (!node) { info.textContent = '请重新定位搜索结果'; return; }
      this.editing.renderer.clearActiveNodeList();
      node.active();
      this.canvas.focus({preventScroll:true});
    });
    choose.hidden = this.readonly;
    const apply = (all: boolean) => {
      // Committing can synchronously invalidate the hit via data_change. Never
      // fall through to a different occurrence or let Quill overwrite our edit.
      if (!commitDraft()) return;
      const root = this.engine.getData(), list = nodeMatches(root,query.value);
      const index = selectedIndex(list);
      if (!all && index < 0) {
        reset();
        info.textContent = '原匹配已变化，请重新定位后替换';
        return;
      }
      let edits = 0, changedNodes = 0;
      for (const item of list) {
        if (!all && item.data.uid !== selected?.uid) continue;
        const result = literalNodeText(item.data,query.value,replace.value,all ? undefined : selected?.occurrence);
        if (result.text === item.data.text) continue;
        item.data.text = result.text;
        edits += result.count; changedNodes++;
      }
      const message = `已替换 ${edits} 处，修改 ${changedNodes} 个节点`;
      if (!edits) { info.textContent = message; return; }
      this.engine.command.originAddHistory();
      this.engine.updateData(root);
      this.engine.command.originAddHistory();
      this.changed();
      if (this.mode !== 'map') this.renderOutline();
      const remaining = nodeMatches(root,query.value), n = total(remaining);
      if (all || !n) {
        clearHighlight(); selected = undefined; info.textContent = message;
      } else {
        // If the replacement also contains the query, skip the occurrences we just inserted.
        const inserted = replace.value.split(query.value).length - 1;
        locate(remaining, (index + inserted) % n, message);
      }
      previous.disabled = next.disabled = !n;
      single.disabled = !n || !selected;
      every.disabled = !n;
    };
    const single = button(fields, '替换此处', () => apply(false));
    single.classList.add('mw-primary');
    const every = button(fields, '全部替换', () => apply(true));
    if (this.readonly) { replace.parentElement!.hidden = single.hidden = every.hidden = true; single.disabled = every.disabled = true; }
    const reset = () => {
      clearHighlight(); selected = undefined;
      const list = nodeMatches(this.engine.getData(),query.value);
      info.textContent = query.value ? summary(list) : '输入查找文字';
      previous.disabled = next.disabled = !list.length;
      single.disabled = true;
      every.disabled = this.readonly || !list.length;
    };
    const onData = () => {
      if (!query.value) return;
      // Editing elsewhere or undoing while the bar is open must never move a replacement
      // onto a different occurrence silently. Ask for a fresh selection if its text changed.
      const list = nodeMatches(this.engine.getData(), query.value);
      const index = selectedIndex(list);
      if (index < 0) { reset(); return; }
      info.textContent = `${index+1} / ${total(list)} 处，共 ${list.length} 个节点`;
    };
    this.engine.on('data_change', onData);
    query.addEventListener('input', reset);
    panel.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === 'Enter' && (event.target === query || event.target === replace)) {
        event.preventDefault(); event.stopPropagation(); navigate(event.shiftKey ? -1 : 1);
      }
    });
    tool(fields,'close','关闭',() => close(),'关闭',true);
    reset();
    query.focus();
  }
  private setMode(mode:string){this.commitOutline();this.closeSearch?.(false);if(this.mode==='map'&&mode!=='map')this.rows.select(this.engine.renderer.activeNodeList[0]?.getData('uid'));this.mode=mode;this.modeSelect.value=mode;this.refreshMode();this.selectView(mode);this.canvas.hidden=mode!=='map';this.outline.hidden=mode==='map';if(mode==='map'){this.engine.resize();}else this.renderOutline();}
  private commitOutline(): void {
    clearTimeout(this.outlineTimer);
    const commit = this.outlineDraft;
    this.outlineDraft = undefined;
    commit?.();
  }

  private editOutlineTitle(input: HTMLInputElement, uid: string): void {
    const commit = () => {
      const target = flattenNodes(this.engine.renderer.renderTree).find(item => item.node.data.uid === uid)?.node;
      if (!target || this.readonly) return;
      if (hasRichTitle(target.data)) { this.renderOutline(); return; }
      const paragraph = input.ownerDocument.createElement('p');
      paragraph.textContent = input.value;
      if (target.data.text === paragraph.outerHTML && target.data.richText) return;
      // Only plain rows get an input. Keep the engine's canonical paragraph
      // representation without replacing the other nodes or their live handles.
      this.engine.command.originAddHistory();
      target.data.text = paragraph.outerHTML;
      target.data.richText = true;
      delete target.data.resetRichText;
      this.engine.render();
      this.engine.command.originAddHistory();
      this.changed();
    };
    const queue = () => {
      this.outlineDraft = commit;
      clearTimeout(this.outlineTimer);
      if (!this.composingOutline) this.outlineTimer = setTimeout(() => this.commitOutline(), 220);
    };
    input.oninput = queue;
    input.addEventListener('compositionstart', () => {
      this.composingOutline = true;
      clearTimeout(this.outlineTimer);
    });
    input.addEventListener('compositionend', () => {
      this.composingOutline = false;
      queue();
    });
    input.onchange = () => {
      this.composingOutline = false;
      this.outlineDraft = commit;
      this.commitOutline();
    };
  }

  private editRichTitle(uid:string) {
    if (this.readonly || this.disposed) return;
    const open = (node:any) => {
      if (this.mode !== 'map') this.setMode('map');
      this.engine.renderer.moveNodeToCenter(node,false);
      void this.engine.renderer.textEdit.show({node}).catch((error:unknown) => this.notice(String(error)));
    };
    if (this.mode !== 'map') this.selectOutlineRow(uid,open);
    else {
      const target=this.editableTarget(uid,'编辑文本');
      if (target) open(target);
    }
  }

  private selectOutlineRow(uid:string, action?:(node:any)=>void) {
    if (this.readonly || this.disposed || this.mode === 'map') return;
    const renderer = this.engine.renderer;
    const apply = () => {
      if (this.readonly || this.disposed || this.mode === 'map' || this.rows.selected !== uid) return;
      const node = renderer.findNodeByUid(uid);
      if (!node) return;
      if (renderer.activeNodeList.length !== 1 || renderer.activeNodeList[0] !== node) {
        renderer.clearActiveNodeList();
        node.active();
      }
      if (this.active.length !== 1 || this.active[0] !== node) {
        this.active = [node];
        this.showInspector();
      }
      action?.(node);
    };
    this.rows.select(uid);
    if (renderer.findNodeByUid(uid)) { apply(); return; }
    // A folded descendant can be present in the outline before its SVG node
    // exists. Clear the old target while waiting for the renderer to reveal it.
    this.active = [];
    renderer.clearActiveNode();
    this.showInspector();
    renderer.expandToNodeUid(uid,() => {
      if (renderer.findNodeByUid(uid)) apply();
      else this.engine.render(apply); // A previous focus event already scheduled expansion.
    });
  }

  private renderOutline() {
    if (this.disposed || this.mode === 'map') return;
    this.rows.render(this.engine.renderer.renderTree,this.mode === 'table',this.readonly);
  }
  private focus(node:EditorNode) {
    if(this.focused){this.notice('请先退出当前分支聚焦');return;}
    this.flush();
    const full = this.editing.getData();
    const uid=node.getData('uid');
    const subtree=flattenNodes(full).find(x=>(x.node as MapNode).data.uid===uid)?.node as MapNode | undefined;
    if (!subtree) { this.notice('无法定位分支，请重新选择节点'); return; }
    this.focusRoot=full;
    this.focused=uid;
    this.focusHistory={history:this.editing.command.history,index:this.editing.command.activeHistoryIndex};
    this.editing.command.pause();
    // Losing the document version triggers a legacy HTML migration that
    // silently edits the branch and inserts a spurious undo step on exit.
    this.editing.updateData(structuredClone({...subtree,smmVersion:full.smmVersion as string | undefined}));
    this.editing.command.clearHistory();
    this.editing.command.recovery();
    this.editing.command.originAddHistory();
    this.editing.view.fit();
    this.showInspector();
  }
  private exitFocus(){if(!this.focused)return;this.flush();const boardEdits=this.boardHistory.applied();const root=this.getDisplayMap().root;this.focused=null;this.focusRoot=null;this.engine.command.pause();this.engine.updateData(root);if(this.focusHistory){this.engine.command.history=this.focusHistory.history;this.engine.command.activeHistoryIndex=this.focusHistory.index;}this.focusHistory=undefined;this.engine.command.recovery();this.engine.command.originAddHistory();for(const edit of boardEdits)this.boardHistory.record(edit);this.engine.view.fit();this.changed();this.showInspector();}
  private decorate(){if(this.disposed)return;this.root.classList.toggle('mw-flow',!!this.original.map.mwFlow);this.root.classList.toggle('mw-sketch',!!this.original.map.mwSketch);const root=this.engine.renderer.root;if(!root)return;
    const svg=this.engine.svg.node as SVGSVGElement;let defs=svg.querySelector('defs');if(!defs){defs=document.createElementNS('http://www.w3.org/2000/svg','defs');svg.prepend(defs);}let filter=defs.querySelector('#mw-sketch-filter');if(!filter){filter=document.createElementNS('http://www.w3.org/2000/svg','filter');filter.id='mw-sketch-filter';const noise=document.createElementNS('http://www.w3.org/2000/svg','feTurbulence');noise.setAttribute('type','fractalNoise');noise.setAttribute('baseFrequency','.035');noise.setAttribute('numOctaves','3');noise.setAttribute('result','noise');const shift=document.createElementNS('http://www.w3.org/2000/svg','feDisplacementMap');shift.setAttribute('in','SourceGraphic');shift.setAttribute('in2','noise');shift.setAttribute('scale','1.8');filter.append(noise,shift);defs.append(filter);}
    // Store the ink and backing in SVG attributes so exports stay readable
    // independently of Obsidian's current appearance and stylesheets.
    const paper=pickerColor(this.canvas.ownerDocument,this.engine.themeConfig.backgroundColor || '#ffffff');
    const ink=paperInk(paper);
    const backing=ink==='#ffffff'?'#283142':'#fff5d5';
    const config=this.engine.getCustomThemeConfig();
    const adaptiveInk=!config?.node?.color || sameJSON(config,irisTheme);
    const visit=(n:any)=>{const group=n.group?.node as SVGGElement|undefined;if(!group)return;group.querySelectorAll('.mw-node-decoration').forEach(x=>x.remove());const data=n.nodeData.data;group.classList.toggle('mw-hide-text',!!data.mwHideText);
      group.classList.toggle('mw-adaptive-ink',!data.color && n.getStyle('fillColor')==='transparent' && adaptiveInk);
      for(const line of n._lines||[])line.node.classList.add('smm-line');
      if(data.mwSelfFrame){const frame=document.createElementNS('http://www.w3.org/2000/svg','rect');frame.setAttribute('class','mw-node-decoration');for(const [k,v] of Object.entries({x:-6,y:-6,width:n.width+12,height:n.height+12,rx:8,fill:'none',stroke:'#147d92','stroke-width':1.5,'stroke-dasharray':'5 3'}))frame.setAttribute(k,String(v));group.prepend(frame);}
      const svgText=(text:string,x:number,y:number,cls='')=>{const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.setAttribute('class',`mw-node-decoration ${cls}`);t.setAttribute('x',String(x));t.setAttribute('y',String(y));t.setAttribute('font-size',cls==='mw-marker'?'17':cls==='mw-task'?'19':'12');
        t.setAttribute('fill',ink);
        if(cls!=='mw-callout'){
          t.setAttribute('paint-order','stroke');
          t.setAttribute('stroke',ink==='#ffffff'?'#202630':'#ffffff');
          t.setAttribute('stroke-width','2');
          t.setAttribute('stroke-linejoin','round');
        }
        t.textContent=text;group.append(t);return t;};
      if(data.mwDescription)svgText(data.mwDescription.slice(0,90),8,n.height+15,'mw-description');
      if(data.mwMarker)svgText(data.mwMarker,n.width-10,-6,'mw-marker');
      const task=taskState(data);if(task!==undefined){const t=svgText(task?'☑':'☐',-20,n.height/2+5,'mw-task');t.addEventListener('click',e=>{e.stopPropagation();if(!this.readonly){this.setTask(n.getData('uid'),!task);}});}
      if(data.mwCallout){
        const label=svgText(`💬 ${data.mwCallout}`,data.mwCalloutX??n.width+18,data.mwCalloutY??14,'mw-callout');
        const bounds=label.getBBox();
        const box=document.createElementNS('http://www.w3.org/2000/svg','rect');
        box.setAttribute('class','mw-node-decoration mw-callout-bg');
        box.setAttribute('x',String(bounds.x-4));box.setAttribute('y',String(bounds.y-2));
        box.setAttribute('width',String(bounds.width+8));box.setAttribute('height',String(bounds.height+4));
        box.setAttribute('rx','4');box.setAttribute('fill',backing);
        box.setAttribute('pointer-events','none');
        group.insertBefore(box,label);
        this.installCalloutDrag(label,box,n);
      }
      for(const child of n.children||[])visit(child);
    };visit(root);
  }
  private installCalloutDrag(label: SVGTextElement, box: SVGRectElement, node: any) {
    label.onpointerdown = start => {
      if (this.readonly || start.button !== 0 || !start.isPrimary) return;
      const matrix = label.getScreenCTM();
      if (!matrix) return;
      start.preventDefault(); // Suppress the compatibility mousedown that starts canvas panning.
      start.stopPropagation();
      const inverse = matrix.inverse();
      const position = (e: PointerEvent) => new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse);
      const from = position(start);
      const x = Number(label.getAttribute('x')), y = Number(label.getAttribute('y'));
      label.setPointerCapture(start.pointerId);
      const move = (e: PointerEvent) => {
        if (e.pointerId !== start.pointerId) return;
        const point = position(e);
        box.setAttribute('transform',`translate(${point.x-from.x} ${point.y-from.y})`);
        label.setAttribute('x', String(x + point.x - from.x));
        label.setAttribute('y', String(y + point.y - from.y));
      };
      const finish = (e: PointerEvent) => {
        if (e.pointerId !== start.pointerId) return;
        label.removeEventListener('pointermove',move);
        label.removeEventListener('pointerup',finish);
        label.removeEventListener('lostpointercapture',finish);
        if (e.type === 'pointerup' && !this.readonly) {
          move(e);
          this.command('SET_NODE_DATA',node,{
            mwCalloutX:Number(label.getAttribute('x')), mwCalloutY:Number(label.getAttribute('y'))
          });
        } else {
          box.removeAttribute('transform');
          label.setAttribute('x',String(x)); label.setAttribute('y',String(y));
        }
      };
      label.addEventListener('pointermove',move);
      label.addEventListener('pointerup',finish);
      label.addEventListener('lostpointercapture',finish);
    };
  }
  private updateMini(){if(this.disposed||!this.engine?.miniMap)return;try{const data=this.engine.miniMap.calculationMiniMap(150,90);const fragment=DOMPurify.sanitize(data.svgHTML,{USE_PROFILES:{svg:true,svgFilters:true},RETURN_DOM_FRAGMENT:true});this.mini.replaceChildren(fragment);const svg=this.mini.querySelector('svg');if(svg){const width=parseFloat(svg.getAttribute('width')||'0'),height=parseFloat(svg.getAttribute('height')||'0');if(width>0&&height>0)svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('width','150');svg.setAttribute('height','90');}this.mini.onclick=()=>this.engine.view.fit();}catch{ /* minimap is ancillary during initial layout */ }}
  private installRichTools(){const bar=el('div',this.canvas.parentElement!,'mw-richbar');bar.hidden=true;const format=(key:string,value?:any)=>{if(this.readonly)return;const rich=this.engine.richText,q=rich?.quill;if(!q)return;const range=q.getSelection()||rich.range;const current=range?q.getFormat(range.index,range.length):q.getFormat();const next=value??!current[key];if(range?.length)q.formatText(range.index,range.length,key,next);else q.format(key,next);q.focus();};
    for(const [label,key] of [['B','bold'],['I','italic'],['U','underline'],['S','strike']]){const b=button(bar,label,()=>format(key));b.onmousedown=e=>e.preventDefault();}
    const color=el('input',bar);color.type='color';color.title='选中文字颜色';color.onchange=()=>format('color',color.value);
    const formula=button(bar,'公式',()=>{const q=this.engine.richText?.quill;if(!q)return;const index=q.getSelection()?.index||0;textDialog(this.root,'LaTeX 公式','',latex=>{q.insertEmbed(index,'formula',latex);q.setSelection(index+1);q.focus();},'例如 E=mc^2',false);});formula.onmousedown=e=>e.preventDefault();
    button(bar,'完成',()=>this.flush());this.engine.on('before_show_text_edit',()=>{bar.hidden=false;});this.engine.on('hide_text_edit',()=>{bar.hidden=true;});
    const saveRich=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'&&this.engine.richText?.showTextEdit&&event.target instanceof this.root.ownerDocument.defaultView!.Node&&this.engine.richText.quill?.root?.contains(event.target)){event.preventDefault();void this.options.onSave().catch(e=>this.notice(String(e)));}};window.addEventListener('keydown',saveRich);this.cleanup.push(()=>window.removeEventListener('keydown',saveRich));
  }
  private installInertia(){let dragging=false,lastX=0,lastY=0,lastTime=0,vx=0,vy=0;const down=(e:PointerEvent)=>{cancelAnimationFrame(this.inertiaFrame);dragging=!!this.original.map.mwInertia&&!(e.target as Element).closest('.smm-node,.mw-free-tree,.mw-minimap,.mw-zoom')&&(e.button===0||e.button===2);lastX=e.clientX;lastY=e.clientY;lastTime=performance.now();vx=vy=0;};const move=(e:PointerEvent)=>{if(!dragging)return;const now=performance.now(),dt=Math.max(10,now-lastTime);vx=(e.clientX-lastX)/dt*16;vy=(e.clientY-lastY)/dt*16;lastX=e.clientX;lastY=e.clientY;lastTime=now;};const up=()=>{if(!dragging)return;dragging=false;if(performance.now()-lastTime>80)return;const step=()=>{if(this.disposed)return;vx*=.90;vy*=.90;this.engine.view.translateX(vx);this.engine.view.translateY(vy);if(Math.abs(vx)+Math.abs(vy)>.5)this.inertiaFrame=requestAnimationFrame(step);};this.inertiaFrame=requestAnimationFrame(step);};this.canvas.addEventListener('pointerdown',down);window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);this.cleanup.push(()=>{this.canvas.removeEventListener('pointerdown',down);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);cancelAnimationFrame(this.inertiaFrame);});}
  private setZen(enabled: boolean) {
    this.closeSearch?.(false);
    this.root.classList.toggle('mw-zen', enabled);
    this.exitZen.hidden = !enabled;
    this.zenButton.setAttribute('aria-pressed', String(enabled));
    (enabled ? this.exitZen : this.zenButton).focus({preventScroll:true});
  }
  private startPresentation() {
    if (this.presentation) return;
    this.flush();
    this.presentation = {
      mode:this.mode, view:structuredClone(this.engine.view.getTransformData()),
      scroll:this.outline.scrollTop, status:this.status.textContent ?? '',
      trigger:this.root.ownerDocument.activeElement as HTMLElement | null,
    };
    this.setMode('map');
    this.presentIndex=0;
    this.root.classList.add('mw-present');
    this.engine.resize();
    const controls=el('div',this.root,'mw-presentation-controls');
    button(controls,'← 上一步',()=>this.stepPresentation(-1));
    button(controls,'下一步 →',()=>this.stepPresentation(1));
    button(controls,'揭示填空',()=>this.root.classList.remove('mw-blank'));
    button(controls,'退出演示',()=>this.stopPresentation());
    this.root.focus({preventScroll:true});
    this.stepPresentation(0);
  }
  private stepPresentation(delta:number){const nodes:any[]=[];const walk=(n:any)=>{nodes.push(n);for(const c of n.children||[])walk(c);};walk(this.engine.renderer.root);this.presentIndex=Math.max(0,Math.min(nodes.length-1,this.presentIndex+delta));const n=nodes[this.presentIndex];this.canvas.querySelectorAll('.mw-present-current').forEach(x=>x.classList.remove('mw-present-current'));n.group.node.classList.add('mw-present-current');this.engine.renderer.moveNodeToCenter(n);this.setStatus(`演示 ${this.presentIndex+1} / ${nodes.length}`);}
  private stopPresentation() {
    const saved = this.presentation;
    if (!saved) return;
    this.presentIndex=-1;
    this.root.classList.remove('mw-present');
    this.root.classList.toggle('mw-blank',this.blank);
    this.root.querySelector('.mw-presentation-controls')?.remove();
    this.canvas.querySelectorAll('.mw-present-current').forEach(x=>x.classList.remove('mw-present-current'));
    this.setMode(saved.mode);
    this.engine.view.setTransformData(saved.view);
    this.outline.scrollTop=saved.scroll;
    this.presentation=undefined;
    this.setStatus(saved.status);
    (saved.trigger?.isConnected ? saved.trigger : this.root).focus({preventScroll:true});
  }
  private showContext(event: MouseEvent, node: any) {
    this.closeContext?.();
    const doc = this.root.ownerDocument;
    const menu = el('div',this.root,'mw-context');
    menu.setAttribute('aria-label','节点操作');
    menu.setAttribute('role','menu');
    let closed = false;
    const close = () => {
      // Removing a focused menu synchronously raises focusout on Chromium.
      if (closed) return;
      closed = true;
      doc.removeEventListener('pointerdown',outside,true);
      doc.removeEventListener('contextmenu',outside,true);
      menu.remove();
      this.closeContext = undefined;
    };
    const outside = (e: Event) => {
      if (e.composedPath().includes(menu)) return;
      if (e.composedPath().includes(this.canvas) && !(e.target as Element).closest('.smm-node,.mw-free-tree,.mw-minimap,.mw-zoom') &&
          (e.type === 'contextmenu' || (e as PointerEvent).button === 2)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.type !== 'contextmenu') return;
        this.canvas.focus({preventScroll:true});
      }
      close();
    };
    this.closeContext = close;
    const item = (label: string, action: () => void) => {
      const control = button(menu,label,()=>{close();this.canvas.focus({preventScroll:true});action();});
      control.setAttribute('role','menuitem');
      control.tabIndex=-1;
      return control;
    };
    item('添加子节点',()=>this.command('INSERT_CHILD_NODE',true,[node]));
    item('添加同级',()=>this.command(node.isRoot?'INSERT_CHILD_NODE':'INSERT_NODE',true,[node]));
    item('删除节点',()=>this.command('REMOVE_NODE',[node])).disabled=!!node.isRoot;
    item('展开 / 收起',()=>this.command('SET_NODE_EXPAND',node,node.getData('expand')===false)).disabled=!node.nodeData.children?.length;
    this.taskActions(node,item);
    item('聚焦分支',()=>this.focus(node));
    item('关闭',()=>this.canvas.focus({preventScroll:true}));
    menu.addEventListener('focusout',event=>{
      if (!menu.contains(event.relatedTarget as Node | null)) close();
    });
    menu.addEventListener('keydown',event=>{
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
      const index = items.indexOf(doc.activeElement as HTMLButtonElement);
      if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const next = event.key==='Home' ? 0 : event.key==='End' ? items.length-1
        : (index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;
      items[next].focus({preventScroll:true});
    });
    const rect=this.root.getBoundingClientRect();
    menu.style.left=`${Math.max(0,Math.min(event.clientX-rect.left,rect.width-menu.offsetWidth))}px`;
    menu.style.top=`${Math.max(0,Math.min(event.clientY-rect.top,rect.height-menu.offsetHeight))}px`;
    doc.addEventListener('pointerdown',outside,true);
    doc.addEventListener('contextmenu',outside,true);
    menu.querySelector('button')?.focus({preventScroll:true});
  }
  exportDialog(){
    this.flush();
    const focused = this.focused;
    const dialog=createDialog(this.root,'导出导图');
    const format = el('select', dialog.box);
    format.setAttribute('aria-label', '导出格式');
    const groups: Array<[string, Array<[string, string]>]> = [
      ['可编辑备份', [['chxmap', 'Chx MindMap 导图（.chxmap）'], ['json', '完整 JSON（.json）']]],
      ['图片与文档', [['png','PNG 图片'], ['jpg','JPEG 图片'], ['svg','SVG 矢量图'], ['pdf','PDF 文档'],
        ['md','Markdown 大纲'], ['txt','纯文本大纲'], ['docx','Word 文档'], ['xlsx','Excel 表格'], ['html','HTML 网页']]],
      ['其他导图软件', [['xmind','XMind（.xmind）'], ['mm','FreeMind（.mm）'], ['opml','OPML 大纲'],
        ['smm','SimpleMindMap（.smm）'], ['mermaid','Mermaid 图表']]],
    ];
    if (this.options.onVaultPreview) groups[1][1].unshift(['vault-png', '库内 PNG 预览与嵌入链接']);
    for (const [label, formats] of groups) {
      const group = el('optgroup', format);
      group.label = label;
      for (const [value, name] of formats) el('option', group, '', name).value = value;
    }
    format.value = 'png';
    const scope = el('fieldset', dialog.box, 'mw-export-scope');
    scope.hidden = !focused;
    el('legend',scope,'','导出范围');
    const name = 'mw-export-' + crypto.randomUUID();
    const radio = (value: string, label: string) => {
      const line = el('label',scope);
      const input = el('input',line);
      input.type = 'radio';
      input.name = name;
      input.value = value;
      el('span',line,'',label);
      return input;
    };
    const count = focused ? flattenNodes((this.engine as ExportEngine).getData(true).root).length : 0;
    const total = focused ? flattenNodes((this.getDisplayMap() as ExportMap).root).length : 0;
    const branch = radio('branch', `当前分支（${count} 个节点）`);
    const full = radio('full', `整张导图（${total} 个节点）`);
    const help = el('p', dialog.box, 'mw-muted');
    help.setAttribute('aria-live','polite');
    const describe = () => {
      const value = format.value;
      const backup = value === 'chxmap' || value === 'json';
      branch.disabled = backup;
      full.disabled = value === 'vault-png';
      if (backup) help.textContent = '完整备份包含主树、自由树、标注和样式。' + (focused ? '包括聚焦范围外的内容。' : '.chxmap 可直接放进笔记库打开。');
      else if (value === 'vault-png') help.textContent = '将当前树的 PNG 存入源文件所在文件夹，随后可复制笔记嵌入链接。';
      else {
        const range = focused && full.checked ? '包含聚焦范围外的节点。' : '';
        help.textContent = range + (['png','jpg','svg','pdf'].includes(value)
          ? '按节点展开状态生成画面。自由树请单独导出。'
          : '包含所选范围内的折叠子节点。完整备份请选择 .chxmap。');
      }
    };
    const resetScope = () => {
      // An explicit whole-document backup must not silently widen a later share.
      full.checked = !focused || format.value === 'chxmap' || format.value === 'json';
      branch.checked = !full.checked;
      describe();
    };
    format.onchange = resetScope;
    scope.onchange = describe;
    resetScope();
    const submit=button(dialog.box,'导出',async()=>{
      if(submit.disabled)return;
      cancel.focus({preventScroll:true});
      submit.disabled=true;
      try {
        if (focused !== this.focused) throw new Error('聚焦分支已改变，请重新导出');
        if (format.value === 'vault-png' && this.options.onVaultPreview) {
          await this.options.onVaultPreview();
        } else {
          await this.export(format.value,full.checked);
        }
        dialog.close();
      }
      finally {submit.disabled=false;}
    });
    submit.classList.add('mw-primary');
    const cancel=button(dialog.box,'取消',dialog.close);
    format.focus();
  }
  private exportDocument(full = false): MindMapDocument {
    this.flush();
    return this.focused && !full ? branchExportDocument((this.engine as ExportEngine).getData(true), this.focused) : this.getDocument();
  }

  /** The engine measures live SVG elements. Hidden outline/table canvases have zero bounds. */
  private async withExportCanvas<T>(doc: MindMapDocument, render: (engine: ExportEngine) => Promise<T>): Promise<T> {
    const draw = (editor: MapEditor) => {
      const engine = editor.engine as ExportEngine;
      const box = engine.draw.node.getBoundingClientRect();
      if (this.disposed || !editor.canvas.isConnected || !(box.width > 0 && box.height > 0)) {
        throw new Error('导图暂时无法测量，请在导图显示后重新导出');
      }
      return render(engine);
    };
    if (this.mode === 'map' && !this.focused && this.canvas.clientWidth && this.canvas.clientHeight) return draw(this);
    // Use a read-only snapshot for alternate views/scopes. Never leave focus or
    // unhide the live canvas, which would change selection, viewport and history.
    const stage = el('div',this.root.ownerDocument.body,'mw-export-stage');
    stage.inert = true;
    let snapshot: MapEditor | undefined;
    try {
      const {root,layout,mwFollowHostAppearance} = doc.map as ExportMap;
      const source = this.engine as ExportEngine;
      const map = {root,layout,mwFollowHostAppearance,theme:{config:source.getCustomThemeConfig()},
        mwRainbow:source.opt.rainbowLinesConfig?.open};
      snapshot = new MapEditor(stage,{schemaVersion:1,map},{
        readonly:true, allowFreeTrees:false, onChange:()=>{}, onSave:async()=>{},
      });
      const engine = snapshot.engine as ExportEngine;
      const win = stage.ownerDocument.defaultView!;
      await new Promise<void>((resolve,reject)=>{
        const done = () => {
          win.clearTimeout(timeout);
          engine.off('node_tree_render_end',done);
          resolve();
        };
        const timeout = win.setTimeout(()=>{
          engine.off('node_tree_render_end',done);
          reject(new Error('导图布局超时，请稍后重新导出'));
        },30_000);
        engine.on('node_tree_render_end',done);
      });
      return await draw(snapshot);
    } finally {
      snapshot?.destroy();
      stage.remove();
    }
  }

  async svg(doc = this.exportDocument()): Promise<string> {
    return this.withExportCanvas(doc,async engine=>{
      const result = await engine.doExport.getSvgData();
      result.node.css('background-color',engine.themeConfig.backgroundColor);
      return result.node.svg();
    });
  }
  private async pngUrl(engine: ExportEngine): Promise<string> {
    const url = await engine.doExport.png('ChxMindMap');
    if (!url?.startsWith('data:image/png;base64,')) throw new Error('PNG 导出失败');
    return url;
  }
  private pngBytes(url: string): Uint8Array {
    const data = atob(url.slice('data:image/png;base64,'.length));
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
    return bytes;
  }
  async png(): Promise<Uint8Array> {
    const url = await this.withExportCanvas(this.exportDocument(),engine=>this.pngUrl(engine));
    return this.pngBytes(url);
  }
  async export(format: string, full = false) {
    const doc = this.exportDocument(full || format === 'chxmap' || format === 'json');
    const name = (plainText((doc.map as ExportMap).root.data.text)||'思维导图').replace(/[\\/:*?"<>|]/g,'-').slice(0,80);
    this.notice('正在导出…');
    try {
      if (format === 'svg') {
        download(await this.svg(doc),'image/svg+xml',name+'.svg');
      } else if (format === 'pdf') {
        const file = await this.withExportCanvas(doc,async engine=>{
          const bounds = engine.draw.bbox();
          const links: PdfNodeLink[] = [];
          const walk = (node: RenderedNode) => {
            const url = node.getData('hyperlink');
            if (url) links.push({x:node.left,y:node.top,width:node.width,height:node.height,url:this.options.resolveExportLink?.(url)||url});
            for (const child of node.children||[]) walk(child);
          };
          walk(engine.renderer.root);
          return exportLinkedPdf(await this.pngUrl(engine),bounds,links,30);
        });
        download(file,'application/pdf',name+'.pdf');
      } else if (format === 'png' || format === 'jpg') {
        const url = await this.withExportCanvas(doc,engine=>this.pngUrl(engine));
        if (format === 'jpg') {
          const img = new Image();
          await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error('JPG 转换失败'));img.src=url;});
          const canvas = el('canvas');
          canvas.width=img.width;
          canvas.height=img.height;
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle='#fff';
          ctx.fillRect(0,0,img.width,img.height);
          ctx.drawImage(img,0,0);
          const blob = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.95));
          if (!blob) throw new Error('JPG 转换失败');
          download(new Uint8Array(await blob.arrayBuffer()),'image/jpeg',name+'.jpg');
        } else {
          download(this.pngBytes(url),'image/png',name+'.png');
        }
      } else {
        const result = await exportFile(format,doc,this.options.resolveExportLink);
        download(result.data,result.mime,name+'.'+result.extension);
        if (result.notice) { this.notice('导出完成 · '+result.notice); return; }
      }
      this.notice('导出完成');
    } catch (error) {
      this.setStatus('导出失败');
      throw error;
    }
  }
  destroy(){if(this.disposed)return;this.closeSearch?.(false);this.closeContext?.();this.freeTrees?.destroy();this.flush();this.disposed=true;clearTimeout(this.changeTimer);this.observer.disconnect();for(const fn of this.cleanup)fn();this.root.remove();if(this.engine)disposeEngine(this.engine,error=>this.options.onNotice?.(`导图关闭失败：${String(error)}`));}
}
function cleanHTML(html:string):string{
  const fragment=DOMPurify.sanitize(html,{FORBID_TAGS:['img','svg','iframe','object','style','script','video','audio','link'],FORBID_ATTR:['src','srcset','ping'],RETURN_DOM_FRAGMENT:true});
  const allowed=new Set(['font-family','font-size','font-weight','font-style','text-decoration','color','text-align','white-space']);
  for(const element of Array.from(fragment.querySelectorAll<HTMLElement>('[style]'))){const values=Array.from(element.style).filter(key=>allowed.has(key)).map(key=>[key,element.style.getPropertyValue(key)]);element.removeAttribute('style');for(const [key,value] of values)if(!/url\s*\(|expression\s*\(|@import|[<>]/i.test(value))element.style.setProperty(key,value);}
  const container=document.createElement('div');container.append(fragment);
  return container.innerHTML;
}

function formulaHTMLForEditing(html:string):string {
  const fragment=DOMPurify.sanitize(cleanHTML(html),{RETURN_DOM_FRAGMENT:true});
  for(const formula of Array.from(fragment.querySelectorAll('.ql-formula'))) {
    // The engine stores &, < and > escaped once in data-value. Decode just
    // that layer, then let DOM text serialization keep the source inert.
    const entities:Record<string,string>={amp:'&',lt:'<',gt:'>'};
    const source=(formula.getAttribute('data-value')||'').replace(/&(amp|lt|gt);/g,(_match,key:string)=>entities[key]);
    formula.replaceWith(formula.ownerDocument.createTextNode(`$${source}$`));
  }
  const container=document.createElement('div');
  container.append(fragment);
  return container.innerHTML;
}


// Persist only the numeric view fields the engine uses for two-dimensional pan and zoom.
function restoredViewport(view: any) {
  const state = view?.state;
  if (!state || !Number.isFinite(state.scale) || state.scale <= 0 ||
      !Number.isFinite(state.x) || !Number.isFinite(state.y)) return null;
  const {scale,x,y} = state;
  return {
    state: {scale,x,y,sx:x,sy:y},
    transform: {origin:[0,0],scale,translate:[x,y]}
  };
}
