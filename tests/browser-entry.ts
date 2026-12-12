import {verifyWorkspace} from './browser-workspace';
import {verifyEditSafety} from './browser-edit-safety';
import {verifyExports} from './browser-export';
import {verifyImportHistory, verifyInsertHistory} from './browser-insert-history';
import {checkWidthDragAndMenuCleanup} from './browser-lifecycle';
import {verifyCanvasAppearance} from './browser-canvas-appearance';
import {verifyOutlineEditing} from './browser-outline';
import {checkDialogKeyboardAndDrafts} from './browser-dialogs';
import {literalNodeText} from '../src/node-search';
import {MapEditor} from '../src/editor';
import {createDocument} from '../src/model';
import {exportFile} from '../src/formats';
import {prepareEditorSave} from '../src/save-policy';
const doc=createDocument('我的知识地图');
doc.map.root.children=[{data:{text:'项目计划',uid:'plan',tag:['重点']},children:[{data:{text:'明确目标',uid:'goal'},children:[]},{data:{text:'交付验证',uid:'verify',mwTask:false},children:[]}]},{data:{text:'学习笔记',uid:'learn',mwDescription:'从问题出发，连接知识'},children:[]},{data:{text:'生活灵感',uid:'life'},children:[]}];
doc.map.layout='mindMap';
const host=document.getElementById('app')!;let saved:any;
const editor=new MapEditor(host,doc,{onChange:value=>{saved=value;},onSave:async()=>{editor.flush();editor.setStatus('测试保存成功');},onOpenLink:url=>{document.getElementById('result')!.textContent=url;},onNotice:text=>{document.getElementById('result')!.textContent=text;}});
(window as any).mwEditor=editor;
document.getElementById('checks')!.onclick=async()=>{
 const result=document.getElementById('result')!;const checks:string[]=[];
 try{
  if(!host.querySelector('.smm-node'))throw new Error('节点未渲染');checks.push('初始渲染');
  const engine=editor.engine;engine.execCommand('SET_NODE_ACTIVE',engine.renderer.root,true);(editor as any).command('INSERT_CHILD_NODE',false,[engine.renderer.root],{text:'自动测试中文节点'},[]);
  await new Promise(r=>setTimeout(r,350));
  if(!JSON.stringify(editor.getDocument()).includes('自动测试中文节点'))throw new Error('添加节点未进入文档');checks.push('新增节点');
  engine.execCommand('BACK');await new Promise(r=>setTimeout(r,250));if(JSON.stringify(editor.getDocument()).includes('自动测试中文节点'))throw new Error('撤销失败: '+engine.command.activeHistoryIndex+'/'+engine.command.history.length+' histories:'+engine.command.history.map((h:string)=>h.includes('自动测试中文节点')));checks.push('撤销');
  engine.execCommand('FORWARD');await new Promise(r=>setTimeout(r,250));if(!JSON.stringify(editor.getDocument()).includes('自动测试中文节点'))throw new Error('重做失败');checks.push('重做');
  await verifyInsertHistory();checks.push('新增时的渲染快照、立即撤销与重做');
  await verifyImportHistory();checks.push('导入含比较符、字面标签、实体和公式的分支，连续两轮撤销重做');
  const svg=await editor.svg();if(!svg.includes('<svg'))throw new Error('SVG导出无内容');checks.push('SVG导出');
  editor.flush();if(!saved)throw new Error('变更未发送至保存层');checks.push('保存回调');
  const beforeCount=JSON.stringify(editor.getDocument()).split('项目计划').length;
  const branch=engine.renderer.root.children.find((n:any)=>n.getData('uid')==='plan');
  (editor as any).focus(branch);await new Promise(r=>setTimeout(r,250));engine.execCommand('BACK');await new Promise(r=>setTimeout(r,200));
  if(JSON.stringify(editor.getDocument()).split('项目计划').length!==beforeCount)throw new Error('聚焦后撤销破坏原树');
  (editor as any).exitFocus();await new Promise(r=>setTimeout(r,250));engine.execCommand('BACK');await new Promise(r=>setTimeout(r,200));
  if(editor.getDocument().map.root.data.uid==='plan')throw new Error('退出聚焦后撤销丢失根节点');checks.push('聚焦撤销隔离');
  const imported=createDocument('导入保留测试');imported.map.root.data.uid='old-import';imported.map.root.data.image='https://example.invalid/private-image.png';imported.map.root.children=[{data:{text:'关系一',uid:'one',associativeLineTargets:['two']},children:[]},{data:{text:'关系二',uid:'two'},children:[]}];
  engine.execCommand('CLEAR_ACTIVE_NODE');editor.importDocument(imported,true);await new Promise(r=>setTimeout(r,350));
  const importedNode=editor.getDocument().map.root.children.find((n:any)=>n.data.text.includes('导入保留测试'));if(importedNode?.data.image!=='https://example.invalid/private-image.png')throw new Error('安全渲染丢失原始图片引用');if(importedNode.children[0].data.associativeLineTargets[0]!==importedNode.children[1].data.uid)throw new Error('导入关联线丢失');checks.push('无损安全导入与关联线');
  const png=await editor.png();if(png[0]!==137||png[1]!==80)throw new Error('PNG无效');checks.push('PNG栅格导出');
  for(const format of ['xmind','docx','xlsx','opml','mm','mermaid','html']){const file=await exportFile(format,editor.getDocument());if(file.data.length<10)throw new Error(format+' 导出为空');}checks.push('浏览器多格式导出');
  (editor as any).freeTrees.add(createDocument('自由树保存验证').map);editor.flush();if(editor.getDocument().map.mwFreeTrees?.[0]?.map?.root?.data?.text!=='自由树保存验证')throw new Error('自由树没有保存');checks.push('自由树持久化');
  editor.importDocument(createDocument('主树再次导入'),true);await new Promise(r=>setTimeout(r,350));const child=(editor as any).freeTrees.children[0] as MapEditor;
  (child as any).command('SET_NODE_TEXT',child.engine.renderer.root,'自由树修改不会丢',false);child.flush();editor.flush();
  if(!JSON.stringify(editor.getDocument().map.mwFreeTrees).includes('自由树修改不会丢'))throw new Error('主树导入后自由树修改丢失');checks.push('导入后自由树保存');
  editor.setReadonly(true);if(!child.engine.opt.readonly)throw new Error('父只读没有同步自由树');editor.setReadonly(false);checks.push('只读状态传播');
  editor.inspector.hidden=true;await new Promise(r=>setTimeout(r,80));if(Math.abs(engine.elRect.width-editor.canvas.clientWidth)>2)throw new Error('收起属性后画布尺寸未更新');checks.push('属性面板尺寸同步');
  const miniSvg=host.querySelector('.mw-minimap svg');if(!miniSvg?.getAttribute('viewBox'))throw new Error('小地图缺少缩放视框');checks.push('小地图完整缩放');
  engine.execCommand('CLEAR_ACTIVE_NODE');const beforeChildren=editor.getDocument().map.root.children.length;const addButton=Array.from(host.querySelectorAll('.mw-toolbar button')).find(b=>b.textContent==='＋ 子节点') as HTMLButtonElement;addButton.click();await new Promise(r=>setTimeout(r,300));if(editor.getDocument().map.root.children.length!==beforeChildren+1)throw new Error('无选中时工具栏首次添加无效');editor.flush();checks.push('真实工具栏无选中首次添加');
  await engine.renderer.textEdit.show({node:engine.renderer.root});
  engine.richText.quill.setText('自动保存不可中断中文输入');
  for(let attempt=0;attempt<3;attempt++){if(prepareEditorSave(editor,true))throw new Error('文字编辑中仍执行后台保存');await new Promise(r=>setTimeout(r,350));}
  if(!engine.richText.showTextEdit||!engine.richText.getEditText().includes('自动保存不可中断中文输入'))throw new Error('后台保存关闭或丢失编辑框输入');checks.push('后台保存不打断文字编辑');
  if(!prepareEditorSave(editor,false)||!JSON.stringify(editor.getDocument()).includes('自动保存不可中断中文输入'))throw new Error('手动保存没有提交正在输入的文字');checks.push('手动保存提交输入');
  await child.engine.renderer.textEdit.show({node:child.engine.renderer.root});child.engine.richText.quill.setText('自由树输入同样不中断');
  if(prepareEditorSave(editor,true)||!child.engine.richText.showTextEdit)throw new Error('主树后台保存关闭自由树输入');
  prepareEditorSave(editor,false);if(!JSON.stringify(editor.getDocument().map.mwFreeTrees).includes('自由树输入同样不中断'))throw new Error('手动保存没有提交自由树输入');checks.push('自由树输入延后与提交');
  for (const mode of ['outline','table']) {
    const selector = editor.root.querySelectorAll<HTMLSelectElement>(':scope > .mw-toolbar select')[2];
    selector.value = mode;
    selector.dispatchEvent(new Event('change'));
    const title = editor.outline.querySelector<HTMLInputElement>('input:not([type=checkbox])')!;
    title.focus();
    title.value = '未失焦的中文标题 ' + mode;
    title.dispatchEvent(new Event('input', {bubbles:true}));
    prepareEditorSave(editor, false);
    if (document.activeElement !== title || !saved?.map.root.data.text.includes(title.value)) {
      throw new Error(mode + ' 手动保存没有提交当前输入或焦点被移走');
    }
  }
  checks.push('大纲与表格未失焦保存');
  result.textContent='PASS: '+checks.join(' / ');
 }catch(error){result.textContent='FAIL: '+checks.join(' / ')+' — '+String(error);throw error;}
};
document.getElementById('openedit')!.onclick=async(e)=>{e.stopPropagation();await editor.engine.renderer.textEdit.show({node:editor.engine.renderer.root});};
document.getElementById('flushcheck')!.onclick=()=>{editor.flush();const text=JSON.stringify(editor.getDocument());document.getElementById('result')!.textContent=text.includes('未提交中文输入')?'PASS: flush 保留编辑框中的中文输入':'FAIL: flush 没有保存编辑框文字';};

const formulaChecks = document.createElement('button');
formulaChecks.textContent = '运行公式安全验证';
document.getElementById('testbar')!.append(formulaChecks);
formulaChecks.onclick = async () => {
 const result = document.getElementById('result')!;
 const checks: string[] = [];
 const fixtureHost = document.createElement('div');
 fixtureHost.style.cssText = 'position:fixed;inset:0 0 80px;background:white;z-index:2000';
 document.body.append(fixtureHost);
 let fixture: MapEditor | undefined;
 const userAgentDescriptor = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
 try {
  const fixtureDoc = createDocument('公式安全验证');
  // A harmless image marker detects HTML re-interpretation without executing
  // code, fetching a URL, or touching any vault or persistent storage.
  const literal = '<img src="data:," data-mw-formula-marker="active">';
  const formula = document.createElement('span');
  formula.className = 'ql-formula';
  formula.setAttribute('data-value', literal);
  formula.textContent = 'formula';
  fixtureDoc.map.root.data.richText = true;
  fixtureDoc.map.root.data.text = `<p>${formula.outerHTML}</p>`;
  fixture = new MapEditor(fixtureHost, fixtureDoc, {onChange:()=>{}, onSave:async()=>{}});
  await new Promise(resolve => setTimeout(resolve, 250));
  const map = fixture.engine;
  const transformed = map.opt.transformRichTextOnEnterEdit(map.renderer.root.getData('text'));
  const inert = document.createElement('template');
  inert.innerHTML = transformed;
  if (inert.content.querySelector('img')) throw new Error('公式属性被重新解释为 HTML 元素');
  await map.renderer.textEdit.show({node:map.renderer.root});
  if (map.richText.quill.root.querySelector('img') || !map.richText.quill.getText().includes(literal)) throw new Error('导入公式内容没有作为纯文本编辑');
  checks.push('公式属性作为纯文本编辑');
  fixture.flush();

  await map.renderer.textEdit.show({node:map.renderer.root});
  const quill = map.richText.quill;
  quill.setText('');
  quill.insertEmbed(0, 'formula', 'x < y \\land y > 0');
  fixture.flush();
  if (!fixture.canvas.querySelector('math')) throw new Error('普通公式未以 MathML 渲染');
  await map.renderer.textEdit.show({node:map.renderer.root});
  if (!map.richText.quill.getText().includes('$x < y \\land y > 0$')) throw new Error('普通公式的比较符号编辑回转失败');
  fixture.flush();
  if (!fixture.canvas.querySelector('math')) throw new Error('普通公式完成编辑后未重新渲染');
  checks.push('普通公式渲染与编辑回转');
  fixture.destroy(); fixture = undefined;

  await checkWidthDragAndMenuCleanup();
  checks.push('节点宽度拖动、取消及焦点菜单关闭清理');
  await checkRapidEditorClose();
  checks.push('排队与进行中渲染关闭清理');

  Object.defineProperty(navigator, 'userAgent', {configurable:true, value:'Mozilla/5.0 Chrome/100.0.0.0 Safari/537.36'});
  fixture = new MapEditor(fixtureHost, createDocument('离线公式验证'), {onChange:()=>{}, onSave:async()=>{}});
  if (fixture.engine.formula.getKatexConfig().output !== 'mathml' || /url\s*\(/i.test(fixture.engine.formula.getStyleText())) throw new Error('公式触发远程字体回退');
  checks.push('公式无远程字体回退');
  result.textContent = 'PASS: '+checks.join(' / ');
 } catch (error) {
  result.textContent = 'FAIL: '+checks.join(' / ')+' — '+String(error);
 } finally {
  fixture?.destroy();
  fixtureHost.remove();
  if (userAgentDescriptor) Object.defineProperty(navigator, 'userAgent', userAgentDescriptor);
  else Reflect.deleteProperty(navigator, 'userAgent');
 }
};

async function checkRapidEditorClose():Promise<void> {
 const errors:string[]=[];
 const onError=(event:ErrorEvent)=>errors.push(event.message);
 const onRejection=(event:PromiseRejectionEvent)=>errors.push(String(event.reason));
 window.addEventListener('error',onError);
 window.addEventListener('unhandledrejection',onRejection);
 const hosts:HTMLElement[]=[];
 const editors:MapEditor[]=[];
 const counts:Array<()=>number>=[];
 const create=()=>{
  const host=document.createElement('div');host.style.cssText='width:800px;height:500px';document.body.append(host);hosts.push(host);
  const map=new MapEditor(host,createDocument('关闭验证'),{onChange:()=>{},onSave:async()=>{}});editors.push(map);
  let count=0;const original=map.engine.destroy.bind(map.engine);
  map.engine.destroy=()=>{count++;original();};counts.push(()=>count);
  return map;
 };
 try {
  const queued=create();queued.destroy();queued.destroy();
  if(queued.root.isConnected)throw new Error('关闭后编辑器仍留在页面');
  const active=create();
  await Promise.race([
   new Promise<void>(resolve=>active.engine.on('node_tree_render_start',()=>setTimeout(()=>{active.destroy();resolve();},0))),
   new Promise<never>((_resolve,reject)=>setTimeout(()=>reject(new Error('关闭测试未进入实际渲染')),1500)),
  ]);
  if(active.root.isConnected)throw new Error('进行中关闭没有立即移除编辑器');
  const nested=create();(nested as any).freeTrees.add(createDocument('快速关闭自由树').map);nested.destroy();
  await new Promise(resolve=>setTimeout(resolve,300));
  if(errors.length)throw new Error(`快速关闭产生未处理错误：${errors[0]}`);
  if(counts.some(count=>count()!==1))throw new Error('引擎未恰好销毁一次');
 } finally {
  for(const map of editors)map.destroy();
  for(const host of hosts)host.remove();
  window.removeEventListener('error',onError);
  window.removeEventListener('unhandledrejection',onRejection);
 }
}

const domChecks = document.createElement('button');
domChecks.textContent = '运行 DOM 安全验证';
document.getElementById('testbar')!.append(domChecks);
domChecks.onclick = async () => {
 const result = document.getElementById('result')!;
 const checks: string[] = [];
 const fixtureHost = document.createElement('div');
 fixtureHost.style.cssText = 'position:fixed;inset:0 0 80px;background:white;z-index:2000';
 document.body.append(fixtureHost);
 let fixture: MapEditor | undefined;
 try {
  checkDialogKeyboardAndDrafts();
  checks.push('弹窗焦点循环、关闭和草稿保护');
  const fixtureDoc = createDocument('DOM 安全验证');
  // The engine migrates older rich-text documents by removing inline styles.
  // Use its current export version to exercise supported rich-text formatting.
  fixtureDoc.map.root.smmVersion = '0.14.0-fix.3';
  const original = '<p><span data-review-text="safe" style="color:rgb(12,34,56);font-size:22px;font-weight:700;position:fixed;background-image:url(data:,marker)">保留样式与文字</span><img src="data:,"/><svg><circle/></svg></p>';
  fixtureDoc.map.root.data = {...fixtureDoc.map.root.data, richText:true, text:original, mwTask:false, mwCallout:'标注'};
  fixture = new MapEditor(fixtureHost, fixtureDoc, {onChange:()=>{}, onSave:async()=>{}});
  await new Promise(resolve=>setTimeout(resolve,250));
  const text = fixture.canvas.querySelector<HTMLElement>('.smm-richtext-node-wrap [data-review-text="safe"]');
  if (!text || text.textContent !== '保留样式与文字') throw new Error('净化后富文本内容丢失');
  const style = getComputedStyle(text);
  if (style.color !== 'rgb(12, 34, 56)' || style.fontSize !== '22px' || style.fontWeight !== '700') throw new Error('允许的富文本样式丢失');
  if (text.style.position || text.style.backgroundImage || fixture.canvas.querySelector('.smm-richtext-node-wrap img,.smm-richtext-node-wrap svg')) throw new Error('禁止的富文本样式或标签进入画布');
  if (fixture.getDocument().map.root.data.text !== original) throw new Error('安全渲染改写了原始导图内容');
  checks.push('富文本安全样式与原文保留');
  const searchSource = {text:'<p><strong>A.</strong><em>B</em> A.B</p><p class="ql-formula">A.B</p>', richText:true};
  const replaced = literalNodeText(searchSource, 'A.B', '$&');
  const resultDom = new DOMParser().parseFromString(replaced.text,'text/html');
  if (replaced.count !== 2 || resultDom.querySelector('strong')?.textContent !== '$&'
    || resultDom.querySelector('p')?.textContent !== '$& $&' || resultDom.querySelector('.ql-formula')?.textContent !== 'A.B'
    || literalNodeText(searchSource, 'BA').count !== 0) throw new Error('富文本字面替换破坏样式、段落或公式');
  const single = literalNodeText({richText:true, text:'<p><b>学</b><i>习</i> 学习</p>'}, '学习', '读书', 1);
  if (single.count !== 1 || single.text !== '<p><b>学</b><i>习</i> 读书</p>') {
    throw new Error('替换单处命中修改了同节点其他文字或格式');
  }
  checks.push('富文本跨样式字面替换');


  const mini = fixture.mini.querySelector('svg');
  if (!mini?.querySelector('rect,path') || !mini.getAttribute('viewBox') || mini.getAttribute('width') !== '150' || mini.getAttribute('height') !== '90') throw new Error('真实小地图未生成有效缩放图形');
  // Exercise our rendering boundary with the real engine output plus harmless
  // disallowed content. No code runs and no remote resource is requested.
  const calculate = fixture.engine.miniMap.calculationMiniMap;
  const snapshot = calculate.call(fixture.engine.miniMap,150,90);
  fixture.engine.miniMap.calculationMiniMap = () => ({...snapshot,svgHTML:snapshot.svgHTML.replace('</svg>','<foreignObject><p>unsupported markup</p></foreignObject></svg>')});
  try { (fixture as any).updateMini(); }
  finally { fixture.engine.miniMap.calculationMiniMap = calculate; }
  if (fixture.mini.querySelector('foreignObject,p') || !fixture.mini.querySelector('svg rect,svg path')) throw new Error('小地图净化未保留图形或未移除 HTML 内容');
  checks.push('小地图片段净化与完整缩放');

  const task = fixture.canvas.querySelector<SVGTextElement>('.mw-task');
  const callout = fixture.canvas.querySelector<SVGTextElement>('.mw-callout');
  if (!task || !callout || getComputedStyle(task).cursor !== 'pointer' || getComputedStyle(callout).cursor !== 'move') throw new Error(`待办或标注光标失效: ${task ? getComputedStyle(task).cursor : 'missing'} / ${callout ? getComputedStyle(callout).cursor : 'missing'}`);
  task.dispatchEvent(new MouseEvent('click',{bubbles:true}));
  fixture.flush();
  if (fixture.getDocument().map.root.data.mwTask !== true) throw new Error('待办点击未更新状态');
  checks.push('待办与标注样式及点击行为');
  checks.push(...await verifyCanvasAppearance());
  result.textContent = 'PASS: '+checks.join(' / ');
 } catch (error) {
  result.textContent = 'FAIL: '+checks.join(' / ')+' — '+String(error);
 } finally {
  fixture?.destroy();
  fixtureHost.remove();
 }
};

const outlineChecks = document.createElement('button');
outlineChecks.textContent = '验证跨视图编辑';
document.getElementById('testbar')!.append(outlineChecks);
outlineChecks.onclick = async () => {
  const result = document.getElementById('result')!;
  try { result.textContent = 'PASS: '+(await verifyOutlineEditing()).join(' / '); }
  catch (error) { result.textContent = 'FAIL: '+String(error); }
};

function addSuite(label:string, run:()=>Promise<string[]>) {
  const control = document.createElement('button');
  control.textContent = label;
  document.getElementById('testbar')!.append(control);
  control.onclick = async () => {
    const result = document.getElementById('result')!;
    result.textContent = '运行中…';
    try { result.textContent = 'PASS: '+(await run()).join(' / '); }
    catch (error) { result.textContent = 'FAIL: '+String(error); }
  };
}
addSuite('验证编辑安全',verifyEditSafety);
addSuite('验证导出范围',verifyExports);
addSuite('验证新版界面',verifyWorkspace);
