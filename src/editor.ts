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
import {exportLinkedPdf} from './pdf-export';
import {createDocument, MAX_INPUT_BYTES, type MindMapDocument} from './model';
import {importFile,exportFile,taskState} from './formats';
import {flattenNodes,plainText,safeUrl,applyNumbering,applyLineNumbers,collectTags,sanitizeMapForRender,reconcileRenderedMap} from './editor-utils';
import {el,button,select,field,textDialog,createDialog,download} from './ui';
import {BoardHistory} from './board-history';
import {literalNodeText,nodeMatches} from './node-search';
import {FreeTreeBoard} from './free-trees';
import {cloneImportedMap} from './import-tree';
import {disposeEngine} from './engine-lifecycle';

for(const plugin of [Drag,Select,KeyboardNavigation,RichText,Formula,AssociativeLine,OuterFrame,Export,Painter,MiniMap,RainbowLines,NodeImgAdjust]) MindMap.usePlugin(plugin);

export const layouts:[string,string][]=[['logicalStructure','向右逻辑图'],['logicalStructureLeft','向左逻辑图'],['mindMap','思维导图'],['organizationStructure','组织结构'],['catalogOrganization','目录组织'],['timeline','水平时间轴'],['timeline2','交错时间轴'],['verticalTimeline','竖向时间轴'],['verticalTimeline2','竖向时间轴Ⅱ'],['verticalTimeline3','竖向时间轴Ⅲ'],['fishbone','鱼骨图'],['fishbone2','鱼骨图Ⅱ'],['rightFishbone','向右鱼骨图'],['rightFishbone2','向右鱼骨图Ⅱ']];
const palettes:Record<string,string[]>={ '海盐':['#147d92','#c8edf0','#f2fafb','#183b43'], '青竹':['#37745b','#dcead9','#f7faf5','#233a2b'], '暮色':['#6154a4','#e7e2f5','#f8f6fe','#363047'], '珊瑚':['#ba605b','#fae0da','#fff9f6','#553b38'], '夜航':['#9ab6ff','#354159','#202630','#e4eafa'], '中国色':['#b83b39','#f2e3c3','#faf6eb','#483b31'], '马卡龙':['#db8bb1','#f4dcec','#fcf8fb','#614756']};
export interface EditorOptions { onChange:(doc:MindMapDocument)=>void; onSave:()=>Promise<void>; onOpenLink?:(url:string)=>void; resolveExportLink?:(url:string)=>string; onPickNote?:(apply:(url:string,title:string)=>void)=>void; onHistory?:()=>void; onAI?:(topic:string)=>Promise<MindMapDocument>; onNotice?:(text:string)=>void; readonly?:boolean; allowFreeTrees?:boolean; }

export class MapEditor {
  private outlineDraft?: () => void;
  private outlineTimer?: ReturnType<typeof setTimeout>;
  private composingOutline = false;
  private writeControls: Array<HTMLButtonElement | HTMLSelectElement> = [];
  private closeContext?: () => void;
  private boardHistory?:BoardHistory;
  private freeTrees?:FreeTreeBoard;private inertiaFrame=0;
  engine:any; root:HTMLDivElement; canvas:HTMLDivElement; inspector:HTMLDivElement; outline:HTMLDivElement; status:HTMLElement; mini:HTMLElement;
  private observer:ResizeObserver;private original:MindMapDocument;private baseline:any;private active:any[]=[];private disposed=false;private loading=true;private changeTimer?:ReturnType<typeof setTimeout>;private mode='map';private blank=false;private focused:string|null=null;private focusRoot:any=null;private focusHistory?:{history:any[];index:number};private presentIndex=-1;private readonly:boolean;private cleanup:Array<()=>void>=[];
  constructor(host:HTMLElement,doc:MindMapDocument,private options:EditorOptions) {
    this.original=structuredClone(doc);for(const {node} of flattenNodes(this.original.map.root))node.data.uid ||= crypto.randomUUID();this.readonly=!!options.readonly;
    this.root=el('div',host,'mw-editor');this.root.tabIndex=0;
    const header=el('div',this.root,'mw-header');el('strong',header,'mw-brand','Chx MindMap');el('span',header,'mw-muted','思维导图');this.status=el('span',header,'mw-status','正在载入…');
    this.writeControls.push(button(header,'保存',()=>options.onSave()), button(header,'导入',()=>this.pickImport()));
    button(header,'导出',()=>this.exportDialog());
    if(options.onHistory)this.writeControls.push(button(header,'历史',options.onHistory));
    const toolbar=el('div',this.root,'mw-toolbar');
    this.writeControls.push(
      button(toolbar,'＋ 子节点',()=>this.command('INSERT_CHILD_NODE')),
      button(toolbar,'＋ 同级',()=>this.command('INSERT_NODE')),
      button(toolbar,'删除',()=>this.command('REMOVE_NODE')),
      button(toolbar,'↶',()=>this.command('BACK'),'撤销'),
      button(toolbar,'↷',()=>this.command('FORWARD'),'重做'),
      select(toolbar,layouts,doc.map.layout||'logicalStructure',v=>{if(!this.readonly){this.engine.setLayout(v);this.changed();}}),
      select(toolbar,[['','主题'],...Object.keys(palettes).map(k=>[k,k] as [string,string])],'',v=>this.theme(v)),
    );
    for(const control of this.writeControls) control.disabled=this.readonly;
    select(toolbar,[['map','导图'],['outline','大纲'],['table','表格']],'map',v=>this.setMode(v));
    button(toolbar,'搜索',()=>this.searchDialog());button(toolbar,'演示',()=>this.startPresentation());button(toolbar,'填空',()=>{this.blank=!this.blank;this.root.classList.toggle('mw-blank',this.blank);});button(toolbar,'专注',()=>this.root.classList.toggle('mw-zen'));button(toolbar,'适应',()=>this.engine.view.fit());button(toolbar,'−',()=>this.engine.view.narrow());button(toolbar,'＋',()=>this.engine.view.enlarge());button(toolbar,'属性',()=>{this.inspector.hidden=!this.inspector.hidden;});
    const body=el('div',this.root,'mw-body');this.canvas=el('div',body,'mw-canvas');this.canvas.tabIndex=0;this.outline=el('div',body,'mw-outline');this.outline.hidden=true;this.inspector=el('div',body,'mw-inspector');this.mini=el('div',this.canvas,'mw-minimap');
    const safe=sanitizeMapForRender(this.original.map,cleanHTML);this.baseline=structuredClone(safe);
    const viewData = restoredViewport(safe.view);
    this.engine=new MindMap({el:this.canvas,data:safe.root,layout:safe.layout||'logicalStructure',theme:'default',themeConfig:safe.theme?.config||{},readonly:this.readonly,fit:!viewData,viewData,defaultInsertSecondLevelNodeText:'分支主题',defaultInsertBelowSecondLevelNodeText:'子主题',enableShortcutOnlyWhenMouseInSvg:false,customCheckEnableShortcut:(e:KeyboardEvent)=>{
      const t=e.target as HTMLElement;const rich=this.engine?.richText;const editing=rich?.showTextEdit&&rich.quill?.root?.contains(t);return !this.readonly&&this.mode==='map'&&this.presentIndex<0&&(editing||((t===this.canvas||t===this.root||this.canvas.contains(t))&&t.closest('.mw-editor')===this.root&&!t.closest('input,textarea,select,.mw-dialog,.mw-inspector')));
    },beforeShortcutRun:(key:string)=>{if(!['Control+z','Control+y'].includes(key))this.engine?.command.originAddHistory();return false;},enableEditFormulaInRichTextEdit:true,getKatexOutputType:()=> 'mathml',enableNodeTransitionMove:false,addHistoryOnInit:true,nodeTextEditZIndex:1000,exportPaddingX:30,exportPaddingY:30,errorHandler:(_code:string,error:Error)=>this.notice(error?.message||'导图操作失败'),rainbowLinesConfig:{open:!!safe.mwRainbow},beforeTextEdit:()=>!this.readonly});
    // Formula's default edit transform interpolates data-value into HTML.
    // Keep its normal formula parsing on save, but use text nodes on entry.
    this.engine.opt.transformRichTextOnEnterEdit=formulaHTMLForEditing;
    this.engine.on('data_change',()=>this.changed());this.engine.on('node_active',(_node:any,list:any[])=>{this.active=list||[];this.showInspector();});
    this.engine.on('view_data_change',()=>this.changed());
    this.engine.on('node_tree_render_end',()=>{this.decorate();this.updateMini();});
    this.engine.on('node_contextmenu',(e:MouseEvent,node:any)=>{e.preventDefault();if(this.readonly)return;this.active=[node];this.showInspector();this.showContext(e,node);});
    this.installRichTools();
    this.canvas.addEventListener('click',this.linkClick,true);this.cleanup.push(()=>this.canvas.removeEventListener('click',this.linkClick,true));
    this.canvas.addEventListener('pointerdown',()=>this.canvas.focus({preventScroll:true}));
    this.root.addEventListener('keydown',e=>{if((e.target as HTMLElement).closest('.mw-editor')!==this.root)return;if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(this.readonly)return;void options.onSave().catch(err=>this.notice(String(err)));}if(e.key==='Escape'){if(this.closeContext){e.stopPropagation();this.closeContext();this.canvas.focus({preventScroll:true});return;}this.root.classList.remove('mw-zen');if(this.presentIndex>=0)this.stopPresentation();}if(this.presentIndex>=0&&['ArrowRight','ArrowLeft',' '].includes(e.key)){e.preventDefault();this.stepPresentation(e.key==='ArrowLeft'?-1:1);}});
    this.observer=new ResizeObserver(()=>{if(!this.disposed&&this.canvas.clientWidth>0){this.engine.resize();}});this.observer.observe(this.canvas);
    if(this.options.allowFreeTrees!==false){if(!Array.isArray(this.original.map.mwFreeTrees))this.original.map.mwFreeTrees=[];
    this.boardHistory=new BoardHistory(this.engine);
    this.freeTrees=new FreeTreeBoard(this.canvas,{record:edit=>this.boardHistory!.record(edit),getTrees:()=>this.original.map.mwFreeTrees,onChange:()=>this.changed(),readonly:()=>this.readonly,createEditor:(host,map,onChange)=>{const child=new MapEditor(host,{schemaVersion:1,map},{...this.options,onHistory:undefined,onChange:doc=>onChange(doc.map),onSave:async()=>{this.flush();await this.options.onSave();},readonly:this.readonly,allowFreeTrees:false});child.inspector.hidden=true;return child;}});this.freeTrees.render();}
    this.installInertia();
    this.showInspector();this.loading=false;this.root.classList.toggle('mw-readonly',this.readonly);this.setStatus('已载入 · Tab 添加子节点，Enter 添加同级');
  }
  private notice(text:string){this.options.onNotice?.(text);this.setStatus(text);}
  setStatus(text:string){this.status.textContent=text;}
  private linkClick=(event:MouseEvent)=>{const a=(event.target as Element).closest('a');if(!a)return;const url=a.getAttribute('href')||a.getAttribute('xlink:href')||'';event.preventDefault();event.stopPropagation();if(safeUrl(url))this.options.onOpenLink?.(url);};
  private getDisplayMap():any {
    let map={...this.engine.getData(true)};
    if(this.focused&&this.focusRoot){const full=structuredClone(this.focusRoot);const item=flattenNodes(full).find(v=>v.node.data.uid===this.focused);if(item){item.node.data=map.root.data;item.node.children=map.root.children;}map.root=full;}
    return map;
  }
  getDocument():MindMapDocument {return {...this.original,map:reconcileRenderedMap(this.original.map,this.baseline,this.getDisplayMap())};}
  isEditingText():boolean {return !this.disposed&&(this.composingOutline||!!this.engine.renderer.textEdit.isShowTextEdit()||!!this.freeTrees?.isEditingText());}
  private changed(){if(this.loading||this.disposed||this.readonly)return;clearTimeout(this.changeTimer);this.changeTimer=setTimeout(()=>{this.changeTimer=undefined;this.options.onChange(this.getDocument());this.setStatus('有修改 · 自动保存中…');},220);}
  flush(){if(this.disposed)return;this.commitOutline();this.freeTrees?.flush();if(!this.readonly){this.engine.renderer.textEdit.hideEditTextBox();this.engine.command.originAddHistory();}if(this.changeTimer){clearTimeout(this.changeTimer);this.changeTimer=undefined;if(!this.readonly)this.options.onChange(this.getDocument());}}
  setReadonly(value:boolean){if(value&&!this.readonly)this.flush();this.readonly=value;this.engine.setMode(value?'readonly':'edit');this.root.classList.toggle('mw-readonly',value);this.freeTrees?.setReadonly(value);
    for(const control of this.writeControls)control.disabled=value;
    this.closeContext?.();
    this.showInspector();
    if(this.mode!=='map')this.renderOutline();
  }
  private command(name:string,...args:any[]){if(this.readonly)return;if(!['BACK','FORWARD'].includes(name))this.engine.command.originAddHistory();if((name==='INSERT_CHILD_NODE'||name==='INSERT_NODE')&&args.length===0){const selected=this.engine.renderer.activeNodeList||[];if(!selected.length||(name==='INSERT_NODE'&&selected.every((node:any)=>node.isRoot))){this.engine.execCommand('INSERT_CHILD_NODE',true,[this.engine.renderer.root]);return;}}this.engine.execCommand(name,...args);if(name==='SET_NODE_DATA')this.engine.render();}
  private withNode(fn:(node:any)=>void){if(this.readonly)return;const n=this.active[0];if(!n){this.notice('请先选择节点');return;}fn(n);}
  private setNode(data:Record<string,any>){this.withNode(n=>this.command('SET_NODE_DATA',n,data));}
  private editableTarget(uid: string | undefined, action: string) {
    const reason = this.disposed ? '导图已关闭' : this.readonly ? '导图已变为只读' : undefined;
    const target = !reason && uid ? this.engine.renderer.findNodeByUid(uid) : undefined;
    if (!target) this.notice(`${reason ?? '原目标节点已删除或不可见'}，已取消${action}`);
    return target;
  }
  private changeWhole(fn:(root:any)=>void, refreshOutline = true){if(this.readonly)return;const map=this.engine.getData(true);fn(map.root);this.engine.updateData(map.root);this.engine.command.addHistory();this.changed();if(refreshOutline&&this.mode!=='map')this.renderOutline();}
  private theme(name:string){const p=palettes[name];if(!p||this.readonly)return;this.engine.setThemeConfig({backgroundColor:p[2],lineColor:p[0],root:{fillColor:p[0],color:'#ffffff',fontSize:26,borderRadius:14},second:{fillColor:p[1],color:p[3],fontSize:18,borderRadius:10},node:{fillColor:p[2],color:p[3],fontSize:16}});this.changed();}
  private showInspector(){
    this.renderInspector();
    if (this.readonly) {
      for (const control of Array.from(this.inspector.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,button,select'))) control.disabled = true;
    }
  }
  private renderInspector(){
    this.inspector.replaceChildren();const n=this.active[0];el('h4',this.inspector,'',n?'节点属性':'画布工具');
    if(!n){el('p',this.inspector,'mw-muted',this.readonly?'只读预览，可搜索、缩放和导出。':'双击编辑文字；拖动节点调整层级；按住 ⌘（Windows / Linux 用 Ctrl）点击多选。');this.globalTools();return;}
    const uid = n.getData('uid');
    const applyToTarget = (command: string, ...args: unknown[]) => {
      const target = this.editableTarget(uid, '属性修改');
      if (target) this.command(command, target, ...args);
    };
    el('p',this.inspector,'mw-selection',plainText(n.getData('text')||'').slice(0,90));
    button(this.inspector,'编辑文本',()=>textDialog(this.root,'节点文本',plainText(n.getData('text')||''),v=>applyToTarget('SET_NODE_TEXT',v,false)));
    button(this.inspector,'富文本 / 公式',()=>{this.engine.renderer.textEdit.show({node:n});},'双击节点可使用富文本编辑；$...$ 输入公式');
    const style=(key:string,label:string,type='text',fallback='')=>field(this.inspector,label,String(n.getStyle(key)||fallback),v=>this.command('SET_NODE_STYLE',n,key,type==='number'?Number(v):v),type);
    style('fillColor','背景','color','#e5f0f3');style('color','文字','color','#233d48');style('fontSize','字号','number','16');style('fontFamily','字体','text','system-ui');
    select(this.inspector,[['rectangle','矩形'],['roundedRectangle','圆角'],['diamond','菱形'],['ellipse','椭圆'],['circle','圆形'],['parallelogram','平行四边形'],['octagonalRectangle','八角'],['outerTriangularRectangle','箭头'],['innerTriangularRectangle','凹箭头']],n.getStyle('shape')||'roundedRectangle',v=>this.command('SET_NODE_SHAPE',n,v));
    const swatches=el('div',this.inspector,'mw-swatches');for(const c of ['#147d92','#9bc9b1','#d887aa','#e6ba75','#a59bd0','#edb4ac','#dde8f4','#c1d4bf','#b83b39','#f2e3c3','#576b87','#ffffff']){const b=button(swatches,'',()=>this.command('SET_NODE_STYLE',n,'fillColor',c),c);b.style.background=c;}
    button(this.inspector,'屏幕取色',async()=>{const Eye=(window as any).EyeDropper;if(!Eye){this.notice('当前内核不支持屏幕取色，可使用颜色选择器');return;}const result=await new Eye().open();applyToTarget('SET_NODE_STYLE','fillColor',result.sRGBHex);});
    button(this.inspector,'链接',()=>textDialog(this.root,'超链接',n.getData('hyperlink')||'',v=>{if(v&&!safeUrl(v))throw new Error('仅支持 http、https、mailto、Obsidian 和笔记链接');applyToTarget('SET_NODE_HYPERLINK',v,'');},'',false));
    if(this.options.onPickNote)button(this.inspector,'链接库内笔记',()=>this.options.onPickNote?.((url,title)=>applyToTarget('SET_NODE_HYPERLINK',url,title)));
    button(this.inspector,'添加图片',()=>this.pickImage(uid));button(this.inspector,'备注',()=>textDialog(this.root,'节点备注',plainText(n.getData('note')||''),v=>applyToTarget('SET_NODE_NOTE',v)));
    button(this.inspector,'描述',()=>textDialog(this.root,'节点描述',n.getData('mwDescription')||'',v=>applyToTarget('SET_NODE_DATA',{mwDescription:v})));
    button(this.inspector,'标注气泡',()=>textDialog(this.root,'标注（可拖动）',n.getData('mwCallout')||'',v=>applyToTarget('SET_NODE_DATA',{mwCallout:v})));
    button(this.inspector,'标签',()=>this.tagsDialog(n));button(this.inspector,'标记',()=>textDialog(this.root,'节点标记',n.getData('mwMarker')||'',v=>applyToTarget('SET_NODE_DATA',{mwMarker:v.slice(0,12)}),'可输入 emoji，例如 ⭐、⚠️、💡',false));
    const task=taskState(n.getData());button(this.inspector,task===undefined?'添加待办':'切换待办状态',()=>this.setNode({mwTask:task===undefined?false:!task}));if(task!==undefined)button(this.inspector,'移除待办',()=>this.setNode({mwTask:null}));
    button(this.inspector,'节点文本逐行编号',()=>this.changeWhole(root=>{const target=flattenNodes(root).find(x=>x.node.data.uid===n.getData('uid'))?.node;if(target)applyLineNumbers(target,!target.data.mwOriginalLineText);}));
    button(this.inspector,'关联线',()=>{if(!this.readonly)this.engine.associativeLine.createLine(n);});button(this.inspector,'概要',()=>this.command('ADD_GENERALIZATION'));button(this.inspector,'外框（含子节点）',()=>this.command('ADD_OUTER_FRAME',this.active,{fill:'rgba(20,125,146,0.08)',strokeColor:'#147d92'}));button(this.inspector,'外框（仅此节点）',()=>this.setNode({mwSelfFrame:!n.getData('mwSelfFrame')}));
    button(this.inspector,'格式刷',()=>this.engine.painter.startPainter());button(this.inspector,'聚焦此分支',()=>this.focus(n));button(this.inspector,n.getData('mwHideText')?'显示文字':'隐藏文字',()=>this.setNode({mwHideText:!n.getData('mwHideText')}));
    this.globalTools();
  }
  private globalTools(){el('hr',this.inspector);if(this.options.allowFreeTrees!==false)button(this.inspector,'＋ 自由树',()=>this.freeTrees?.add(createDocument('自由主题').map));button(this.inspector,'惯性拖动',()=>{if(this.readonly)return;this.original.map.mwInertia=!this.original.map.mwInertia;this.notice(this.original.map.mwInertia?'已开启惯性拖动':'已关闭惯性拖动');this.changed();});button(this.inspector,'整树编号 / 还原',()=>this.changeWhole(root=>applyNumbering(root,!root.data.mwOriginalText)));button(this.inspector,'彩虹连线',()=>{if(this.readonly)return;const enabled=!this.engine.opt.rainbowLinesConfig.open;this.engine.rainbowLines.updateRainLinesConfig({open:enabled});this.original.map.mwRainbow=enabled;this.changed();});button(this.inspector,'手绘风格',()=>{if(this.readonly)return;this.original.map.mwSketch=!this.original.map.mwSketch;this.decorate();this.changed();});button(this.inspector,'流动虚线',()=>{if(this.readonly)return;this.original.map.mwFlow=!this.original.map.mwFlow;this.decorate();this.changed();});button(this.inspector,'展开全部',()=>this.command('EXPAND_ALL'));button(this.inspector,'收起全部',()=>this.command('UNEXPAND_ALL'));button(this.inspector,'粘贴 Markdown / 文本',()=>textDialog(this.root,'粘贴大纲','',async v=>{const doc=await importFile('outline.md',new TextEncoder().encode(v));this.importDocument(doc,true);}));if(this.focused)button(this.inspector,'退出分支聚焦',()=>this.exitFocus());if(this.options.onAI)button(this.inspector,'AI 生成分支',()=>this.aiDialog());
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
    const uid = (this.active[0] ?? this.engine.renderer.root)?.getData('uid');
    if (!uid) { this.notice('没有可导入的目标节点'); return; }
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
        if (!this.editableTarget(uid, '导入分支')) return;
        this.importDocument(doc, true, uid);
        if (notice) this.notice(notice);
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
    let highlighted:any;
    const clearHighlight=()=>{highlighted?.closeHighlight();highlighted=undefined;};
    const {box,close}=createDialog(this.root,'搜索与替换',{onClose:clearHighlight});
    const query=field(box,'查找','',()=>{});
    const replace=field(box,'替换为','',()=>{});
    const info=el('p',box,'mw-muted','输入查找文字');
    info.setAttribute('role','status');
    let currentUid:string|undefined;
    let lastQuery='';
    const matches=()=>nodeMatches(this.engine.getData(),query.value);
    const summary=(list:ReturnType<typeof nodeMatches>)=>
      `匹配 ${list.reduce((n,m)=>n+m.count,0)} 处，涉及 ${list.length} 个节点`;
    const reset=()=>{
      currentUid=undefined;
      lastQuery=query.value;
      clearHighlight();
      info.textContent=query.value?summary(matches()):'输入查找文字';
    };
    query.addEventListener('input',reset);
    button(box,'查找 / 下一个',()=>{
      if(lastQuery!==query.value)reset();
      const list=matches();
      if(!list.length){info.textContent=summary(list);return;}
      const index=(list.findIndex(m=>m.data.uid===currentUid)+1)%list.length;
      currentUid=list[index].data.uid;
      clearHighlight();
      this.engine.execCommand('GO_TARGET_NODE',currentUid,(node:any)=>{
        if(!box.isConnected||node.getData('uid')!==currentUid)return;
        if(this.readonly){highlighted=node;node.highlight();}
      });
      info.textContent=`${summary(list)}，当前为第 ${index+1} 个节点`;
    });
    const apply=(all:boolean)=>{
      if(this.readonly)return;
      const root=this.engine.getData();
      const list=nodeMatches(root,query.value);
      const target=lastQuery===query.value&&currentUid?list.find(m=>m.data.uid===currentUid):undefined;
      const targets=all?list:[target??list[0]].filter(Boolean);
      let edits=0, changedNodes=0;
      for(const {data} of targets){
        const result=literalNodeText(data,query.value,replace.value);
        if(result.text===data.text)continue;
        data.text=result.text;
        edits+=result.count;
        changedNodes++;
      }
      if(edits){
        this.engine.command.originAddHistory();
        this.engine.updateData(root);
        this.engine.command.originAddHistory();
        this.changed();
        if(this.mode!=='map')this.renderOutline();
      }
      currentUid=undefined;
      lastQuery=query.value;
      clearHighlight();
      info.textContent=`${summary(list)}；已替换 ${edits} 处，修改 ${changedNodes} 个节点`;
    };
    const current=button(box,'替换当前',()=>apply(false));
    const all=button(box,'全部替换',()=>apply(true));
    current.disabled=all.disabled=replace.disabled=this.readonly;
    button(box,'关闭',close);
    query.focus();
  }
  private setMode(mode:string){this.mode=mode;this.canvas.hidden=mode!=='map';this.outline.hidden=mode==='map';if(mode==='map'){this.engine.resize();}else this.renderOutline();}
  private commitOutline(): void {
    clearTimeout(this.outlineTimer);
    const commit = this.outlineDraft;
    this.outlineDraft = undefined;
    commit?.();
  }

  private editOutlineTitle(input: HTMLInputElement, uid: string): void {
    let saved = input.value;
    const commit = () => {
      if (input.value === saved) return;
      saved = input.value;
      this.changeWhole(root => {
        const target = flattenNodes(root).find(item => item.node.data.uid === uid)?.node;
        if (target) {
          // Feed the rich-text engine its final paragraph representation. A
          // transient plain-text snapshot otherwise races the Markdown rerender.
          const paragraph = input.ownerDocument.createElement('p');
          paragraph.textContent = saved;
          target.data.text = paragraph.outerHTML;
          target.data.richText = true;
          delete target.data.resetRichText;
        }
      }, false);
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

  private renderOutline(){this.commitOutline();this.outline.replaceChildren();const table=this.mode==='table';this.outline.classList.toggle('mw-table',table);if(table){const h=el('div',this.outline,'mw-outline-row mw-table-head');['节点','待办','标签','描述'].forEach(s=>el('span',h,'',s));}
    for(const {node,depth} of flattenNodes(this.engine.getData())){const row=el('div',this.outline,'mw-outline-row');const input=el('input',row);input.value=plainText(node.data.text||'');input.style.paddingLeft=`${depth*20+8}px`;input.disabled=this.readonly;this.editOutlineTitle(input,node.data.uid!);if(table){const check=el('input',row);check.type='checkbox';check.checked=taskState(node.data)===true;check.disabled=this.readonly;check.onchange=()=>this.changeWhole(root=>{const n=flattenNodes(root).find(x=>x.node.data.uid===node.data.uid)?.node;if(n)n.data.mwTask=check.checked;});el('span',row,'',(node.data.tag||[]).join(', '));el('span',row,'',node.data.mwDescription||'');}}
  }
  private focus(node:any){if(this.focused){this.notice('请先退出当前分支聚焦');return;}this.flush();this.focusRoot=this.engine.getData();this.focused=node.getData('uid');const subtree=flattenNodes(this.focusRoot).find(x=>x.node.data.uid===this.focused)!.node;this.focusHistory={history:this.engine.command.history,index:this.engine.command.activeHistoryIndex};this.engine.command.pause();this.engine.updateData(structuredClone(subtree));this.engine.command.clearHistory();this.engine.command.recovery();this.engine.command.originAddHistory();this.engine.view.fit();this.showInspector();}
  private exitFocus(){if(!this.focused)return;this.flush();const boardEdits=this.boardHistory?.applied()??[];const root=this.getDisplayMap().root;this.focused=null;this.focusRoot=null;this.engine.command.pause();this.engine.updateData(root);if(this.focusHistory){this.engine.command.history=this.focusHistory.history;this.engine.command.activeHistoryIndex=this.focusHistory.index;}this.focusHistory=undefined;this.engine.command.recovery();this.engine.command.originAddHistory();for(const edit of boardEdits)this.boardHistory!.record(edit);this.engine.view.fit();this.changed();this.showInspector();}
  private decorate(){if(this.disposed)return;this.root.classList.toggle('mw-flow',!!this.original.map.mwFlow);this.root.classList.toggle('mw-sketch',!!this.original.map.mwSketch);const root=this.engine.renderer.root;if(!root)return;
    const svg=this.engine.svg.node as SVGSVGElement;let defs=svg.querySelector('defs');if(!defs){defs=document.createElementNS('http://www.w3.org/2000/svg','defs');svg.prepend(defs);}let filter=defs.querySelector('#mw-sketch-filter');if(!filter){filter=document.createElementNS('http://www.w3.org/2000/svg','filter');filter.id='mw-sketch-filter';const noise=document.createElementNS('http://www.w3.org/2000/svg','feTurbulence');noise.setAttribute('type','fractalNoise');noise.setAttribute('baseFrequency','.035');noise.setAttribute('numOctaves','3');noise.setAttribute('result','noise');const shift=document.createElementNS('http://www.w3.org/2000/svg','feDisplacementMap');shift.setAttribute('in','SourceGraphic');shift.setAttribute('in2','noise');shift.setAttribute('scale','1.8');filter.append(noise,shift);defs.append(filter);}
    const visit=(n:any)=>{const group=n.group?.node as SVGGElement|undefined;if(!group)return;group.querySelectorAll('.mw-node-decoration').forEach(x=>x.remove());const data=n.nodeData.data;group.classList.toggle('mw-hide-text',!!data.mwHideText);
      for(const line of n._lines||[])line.node.classList.add('smm-line');
      if(data.mwSelfFrame){const frame=document.createElementNS('http://www.w3.org/2000/svg','rect');frame.setAttribute('class','mw-node-decoration');for(const [k,v] of Object.entries({x:-6,y:-6,width:n.width+12,height:n.height+12,rx:8,fill:'none',stroke:'#147d92','stroke-width':1.5,'stroke-dasharray':'5 3'}))frame.setAttribute(k,String(v));group.prepend(frame);}
      const svgText=(text:string,x:number,y:number,cls='')=>{const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.setAttribute('class',`mw-node-decoration ${cls}`);t.setAttribute('x',String(x));t.setAttribute('y',String(y));t.setAttribute('font-size','12');t.setAttribute('fill',n.getStyle('color')||'#475569');t.textContent=text;group.append(t);return t;};
      if(data.mwDescription)svgText(data.mwDescription.slice(0,90),8,n.height+15,'mw-description');
      if(data.mwMarker)svgText(data.mwMarker,n.width-10,-6,'mw-marker');
      const task=taskState(data);if(task!==undefined){const t=svgText(task?'☑':'☐',-20,n.height/2+5,'mw-task');t.addEventListener('click',e=>{e.stopPropagation();if(!this.readonly){this.engine.execCommand('SET_NODE_DATA',n,{mwTask:!task});this.engine.render();}});}
      if(data.mwCallout){
        const label=svgText(`💬 ${data.mwCallout}`,data.mwCalloutX??n.width+18,data.mwCalloutY??14,'mw-callout');
        this.installCalloutDrag(label,n);
      }
      for(const child of n.children||[])visit(child);
    };visit(root);
  }
  private installCalloutDrag(label: SVGTextElement, node: any) {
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
          label.setAttribute('x',String(x)); label.setAttribute('y',String(y));
        }
      };
      label.addEventListener('pointermove',move);
      label.addEventListener('pointerup',finish);
      label.addEventListener('lostpointercapture',finish);
    };
  }
  private updateMini(){if(this.disposed||!this.engine?.miniMap)return;try{const data=this.engine.miniMap.calculationMiniMap(150,90);const fragment=DOMPurify.sanitize(data.svgHTML,{USE_PROFILES:{svg:true,svgFilters:true},RETURN_DOM_FRAGMENT:true});this.mini.replaceChildren(fragment);const svg=this.mini.querySelector('svg');if(svg){const width=parseFloat(svg.getAttribute('width')||'0'),height=parseFloat(svg.getAttribute('height')||'0');if(width>0&&height>0)svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('width','150');svg.setAttribute('height','90');}this.mini.onclick=()=>this.engine.view.fit();}catch{ /* minimap is ancillary during initial layout */ }}
  private installRichTools(){const bar=el('div',this.root,'mw-richbar');bar.hidden=true;const format=(key:string,value?:any)=>{if(this.readonly)return;const rich=this.engine.richText,q=rich?.quill;if(!q)return;const range=q.getSelection()||rich.range;const current=range?q.getFormat(range.index,range.length):q.getFormat();const next=value??!current[key];if(range?.length)q.formatText(range.index,range.length,key,next);else q.format(key,next);q.focus();};
    for(const [label,key] of [['B','bold'],['I','italic'],['U','underline'],['S','strike']]){const b=button(bar,label,()=>format(key));b.onmousedown=e=>e.preventDefault();}
    const color=el('input',bar);color.type='color';color.title='选中文字颜色';color.onchange=()=>format('color',color.value);
    const formula=button(bar,'公式',()=>{const q=this.engine.richText?.quill;if(!q)return;const index=q.getSelection()?.index||0;textDialog(this.root,'LaTeX 公式','',latex=>{q.insertEmbed(index,'formula',latex);q.setSelection(index+1);q.focus();},'例如 E=mc^2',false);});formula.onmousedown=e=>e.preventDefault();
    button(bar,'完成',()=>this.flush());this.engine.on('before_show_text_edit',()=>{bar.hidden=false;});this.engine.on('hide_text_edit',()=>{bar.hidden=true;});
    const saveRich=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'&&this.engine.richText?.showTextEdit&&this.engine.richText.quill?.root?.contains(event.target)){event.preventDefault();void this.options.onSave().catch(e=>this.notice(String(e)));}};window.addEventListener('keydown',saveRich);this.cleanup.push(()=>window.removeEventListener('keydown',saveRich));
  }
  private installInertia(){let dragging=false,lastX=0,lastY=0,lastTime=0,vx=0,vy=0;const down=(e:PointerEvent)=>{cancelAnimationFrame(this.inertiaFrame);dragging=!!this.original.map.mwInertia&&!(e.target as Element).closest('.smm-node,.mw-free-tree,.mw-minimap')&&(e.button===0||e.button===2);lastX=e.clientX;lastY=e.clientY;lastTime=performance.now();vx=vy=0;};const move=(e:PointerEvent)=>{if(!dragging)return;const now=performance.now(),dt=Math.max(10,now-lastTime);vx=(e.clientX-lastX)/dt*16;vy=(e.clientY-lastY)/dt*16;lastX=e.clientX;lastY=e.clientY;lastTime=now;};const up=()=>{if(!dragging)return;dragging=false;if(performance.now()-lastTime>80)return;const step=()=>{if(this.disposed)return;vx*=.90;vy*=.90;this.engine.view.translateX(vx);this.engine.view.translateY(vy);if(Math.abs(vx)+Math.abs(vy)>.5)this.inertiaFrame=requestAnimationFrame(step);};this.inertiaFrame=requestAnimationFrame(step);};this.canvas.addEventListener('pointerdown',down);window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);this.cleanup.push(()=>{this.canvas.removeEventListener('pointerdown',down);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);cancelAnimationFrame(this.inertiaFrame);});}
  private startPresentation(){this.setMode('map');this.presentIndex=0;this.root.classList.add('mw-present');let controls=this.root.querySelector('.mw-presentation-controls') as HTMLElement;if(!controls){controls=el('div',this.root,'mw-presentation-controls');button(controls,'← 上一步',()=>this.stepPresentation(-1));button(controls,'下一步 →',()=>this.stepPresentation(1));button(controls,'揭示填空',()=>this.root.classList.remove('mw-blank'));button(controls,'退出演示',()=>this.stopPresentation());}this.root.focus();this.stepPresentation(0);}
  private stepPresentation(delta:number){const nodes:any[]=[];const walk=(n:any)=>{nodes.push(n);for(const c of n.children||[])walk(c);};walk(this.engine.renderer.root);this.presentIndex=Math.max(0,Math.min(nodes.length-1,this.presentIndex+delta));const n=nodes[this.presentIndex];this.canvas.querySelectorAll('.mw-present-current').forEach(x=>x.classList.remove('mw-present-current'));n.group.node.classList.add('mw-present-current');this.engine.renderer.moveNodeToCenter(n);this.setStatus(`演示 ${this.presentIndex+1} / ${nodes.length}`);}
  private stopPresentation(){this.presentIndex=-1;this.root.classList.remove('mw-present');this.root.querySelector('.mw-presentation-controls')?.remove();this.canvas.querySelectorAll('.mw-present-current').forEach(x=>x.classList.remove('mw-present-current'));this.engine.view.fit();}
  private showContext(event: MouseEvent, node: any) {
    this.closeContext?.();
    const doc = this.root.ownerDocument;
    const menu = el('div',this.root,'mw-context');
    menu.setAttribute('aria-label','节点操作');
    const close = () => {
      doc.removeEventListener('pointerdown',outside,true);
      doc.removeEventListener('contextmenu',outside,true);
      menu.remove();
      this.closeContext = undefined;
    };
    const outside = (e: Event) => { if (!e.composedPath().includes(menu)) close(); };
    this.closeContext = close;
    const item = (label: string, action: () => void) => button(menu,label,()=>{close();action();});
    item('添加子节点',()=>this.command('INSERT_CHILD_NODE',true,[node]));
    item('添加同级',()=>this.command(node.isRoot?'INSERT_CHILD_NODE':'INSERT_NODE',true,[node]));
    item('删除节点',()=>this.command('REMOVE_NODE',[node])).disabled=!!node.isRoot;
    item('展开 / 收起',()=>this.command('SET_NODE_EXPAND',node,node.getData('expand')===false)).disabled=!node.nodeData.children?.length;
    item('待办',()=>this.command('SET_NODE_DATA',node,{mwTask:false}));
    item('聚焦分支',()=>this.focus(node));
    button(menu,'关闭',()=>{close();this.canvas.focus();});
    const rect=this.root.getBoundingClientRect();
    menu.style.left=`${Math.max(0,Math.min(event.clientX-rect.left,rect.width-menu.offsetWidth))}px`;
    menu.style.top=`${Math.max(0,Math.min(event.clientY-rect.top,rect.height-menu.offsetHeight))}px`;
    doc.addEventListener('pointerdown',outside,true);
    doc.addEventListener('contextmenu',outside,true);
    menu.querySelector('button')?.focus({preventScroll:true});
  }
  exportDialog(){
    const dialog=createDialog(this.root,'导出导图');
    el('p',dialog.box,'mw-muted','图片保留画面；跨格式导出以树结构为主，原生 JSON 保留完整数据。');
    const types=['png','jpg','svg','pdf','json','smm','md','txt','xmind','mm','opml','xlsx','docx','mermaid','html'];
    const format=select(dialog.box,types.map(x=>[x,x.toUpperCase()]),'png',()=>{});
    format.setAttribute('aria-label','导出格式');
    const submit=button(dialog.box,'导出',async()=>{
      if(submit.disabled)return;
      cancel.focus({preventScroll:true});
      submit.disabled=true;
      try {await this.export(format.value);dialog.close();}
      finally {submit.disabled=false;}
    });
    const cancel=button(dialog.box,'取消',dialog.close);
    format.focus();
  }
  async svg():Promise<string>{this.flush();const result=await this.engine.doExport.getSvgData();return result.str;}
  async png():Promise<Uint8Array>{this.flush();const url=await this.engine.doExport.png('ChxMindMap');if(!url)throw new Error('PNG 导出失败');return new Uint8Array(await (await fetch(url)).arrayBuffer());}
  async export(format:string){this.flush();this.notice('正在导出…');const name=(plainText(this.getDocument().map.root.data.text)||'思维导图').replace(/[\\/:*?"<>|]/g,'-').slice(0,80);
    if(format==='svg'){download(await this.svg(),'image/svg+xml',`${name}.svg`);}
    else if(['png','jpg','pdf'].includes(format)){this.flush();const png=await this.engine.doExport.png(name);if(!png)throw new Error('图像渲染失败');if(format==='pdf'){
        const bounds=this.engine.draw.bbox();const links:any[]=[];const walk=(n:any)=>{if(n.getData('hyperlink'))links.push({x:n.left,y:n.top,width:n.width,height:n.height,url:this.options.resolveExportLink?.(n.getData('hyperlink'))||n.getData('hyperlink')});for(const child of n.children||[])walk(child);};walk(this.engine.renderer.root);
        download(await exportLinkedPdf(png,bounds,links,30),'application/pdf',`${name}.pdf`);
      }else if(format==='jpg'){const img=new Image();await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error('JPG 转换失败'));img.src=png;});const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,img.width,img.height);ctx.drawImage(img,0,0);const blob=await new Promise<Blob|null>(r=>canvas.toBlob(r,'image/jpeg',0.95));if(!blob)throw new Error('JPG 转换失败');download(new Uint8Array(await blob.arrayBuffer()),'image/jpeg',`${name}.jpg`);}else{const res=await fetch(png);download(new Uint8Array(await res.arrayBuffer()),'image/png',`${name}.png`);}}
    else{const result=await exportFile(format,this.getDocument(),this.options.resolveExportLink);download(result.data,result.mime,`${name}.${result.extension}`);if(result.notice){this.notice('导出完成 · '+result.notice);return;}}this.notice('导出完成');
  }
  destroy(){if(this.disposed)return;this.closeContext?.();this.freeTrees?.destroy();this.flush();this.disposed=true;clearTimeout(this.changeTimer);this.observer.disconnect();for(const fn of this.cleanup)fn();this.root.remove();if(this.engine)disposeEngine(this.engine,error=>this.options.onNotice?.(`导图关闭失败：${String(error)}`));}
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
