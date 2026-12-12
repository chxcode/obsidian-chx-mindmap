import {MapEditor} from '../src/editor';
import {createDocument,parseDocument,serializeDocument} from '../src/model';

const nextPaint=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));

async function verifyThemeAndTaskHistory() {
  const host=document.createElement('div');
  host.style.cssText='position:fixed;inset:0 0 80px;z-index:2300';
  document.body.append(host);
  const doc=createDocument('原标题');
  const start='<p>原标题</p>', edited='<p>标题已修改</p>';
  const options={onSave:async()=>{},onChange:()=>{}};
  let editor=new MapEditor(host,doc,options);
  const theme=()=>editor.root.querySelector<HTMLSelectElement>('select[aria-label=主题]')!;
  const setTheme=async(value:string)=>{
    theme().value=value;
    theme().dispatchEvent(new Event('change'));
    await nextPaint();
  };
  const click=async(label:string,scope:Element=editor.root)=>{
    const b=Array.from(scope.querySelectorAll('button')).find(b=>b.textContent===label);
    if(!b || b.disabled)throw new Error('按钮不可用 '+label);
    b.click();await nextPaint();
  };
  const reopen=async()=>{
    editor.flush();
    const saved=parseDocument(serializeDocument(editor.getDocument()));
    editor.destroy();
    editor=new MapEditor(host,saved,options);
    await nextPaint();
  };
  const check=(name:string,title:string)=>{
    const data=editor.getDocument().map;
    if(theme().value!==name || data.root.data.text!==title)throw new Error('主题与标题不一致，期望 '+name+' / '+title+'，实际 '+theme().value+' / '+data.root.data.text);
    if(!name && Object.keys(data.theme.config).length)throw new Error('默认主题残留自定义配色');
    if(name==='夜航' && data.theme.config.backgroundColor!=='#202630')throw new Error('夜航纸色未还原');
  };
  const taskMenu=async(label:string,expected:boolean|null)=>{
    const node=editor.engine.renderer.root;
    editor.engine.emit('node_contextmenu',new MouseEvent('contextmenu'),node);
    const menu=editor.root.querySelector('[role=menu]')!;
    if(!Array.from(editor.inspector.querySelectorAll('button')).some(b=>b.textContent===label))throw new Error('属性任务操作与菜单不一致');
    await click(label,menu);
    if(editor.getDocument().map.root.data.mwTask!==expected)throw new Error('菜单待办状态错误 '+label);
  };
  try {
    await nextPaint();
    const mode=editor.root.querySelector<HTMLSelectElement>('select[aria-label=视图]')!;
    mode.value='outline';mode.dispatchEvent(new Event('change'));
    const title=editor.outline.querySelector<HTMLInputElement>('input:not([type=checkbox])')!;
    if(!title)throw new Error('未找到可编辑大纲行 '+editor.getDocument().map.root.data.text);
    title.value='标题已修改';title.dispatchEvent(new Event('input'));
    mode.value='map';mode.dispatchEvent(new Event('change'));
    await setTheme('夜航');check('夜航',edited);
    await click('↶');check('',edited);
    await click('↶');check('',start);
    await click('↷');check('',edited);
    await click('↷');check('夜航',edited);
    await reopen();check('夜航',edited);
    await click('恢复默认并跟随 Obsidian');check('',edited);
    if(!editor.canvas.classList.contains('mw-follow-host'))throw new Error('恢复默认后未跟随宿主');
    await click('↶');check('夜航',edited);
    await setTheme('');await reopen();check('',edited);
    await taskMenu('添加待办',false);
    await taskMenu('标为完成',true);
    await taskMenu('标为未完成',false);
    await click('↶');
    if(editor.getDocument().map.root.data.mwTask!==true)throw new Error('一次撤销未恢复已完成任务');
    await reopen();
    await taskMenu('移除待办',null);
    await reopen();
    await taskMenu('添加待办',false);
    editor.destroy();
    const imported=createDocument('导入');
    imported.map.theme.config={backgroundColor:'#884488',backgroundImage:'https://example.invalid/bg.png'};
    imported.map.root.children=[{data:{uid:'branch',text:'分支'},children:[]}];
    editor=new MapEditor(host,imported,{...options,allowFreeTrees:false});
    await nextPaint();
    const branch=()=>editor.getDocument().map.root.children[0];
    const originalBranch=JSON.stringify(branch());
    await setTheme('夜航');
    editor.engine.emit('node_contextmenu',new MouseEvent('contextmenu'),editor.engine.renderer.findNodeByUid('branch'));
    await click('聚焦分支');
    await setTheme('海盐');
    await click('退出分支聚焦');
    if(JSON.stringify(branch())!==originalBranch)throw new Error('仅切换聚焦主题改写了分支');
    await click('↶');
    if(theme().value!=='夜航')throw new Error('聚焦主题未单独记录');
    await click('↶');
    if(theme().value!=='custom'||editor.engine.getCustomThemeConfig().backgroundImage ||
       editor.getDocument().map.theme.config.backgroundImage!==imported.map.theme.config.backgroundImage)throw new Error('导入主题未安全恢复');
  } finally {editor.destroy();host.remove();}
}

export async function verifyCanvasAppearance(): Promise<string[]> {
  const owner=document.createElement('div');
  owner.classList.add('theme-dark');
  owner.style.cssText='position:fixed;top:0;left:0;width:850px;height:580px;z-index:2200;--background-primary:#1c1c1c;--text-normal:#ddd';
  document.body.append(owner);
  const doc=createDocument('可读性');
  Object.assign(doc.map.root.data,{mwCallout:'请复核预算',mwMarker:'★'});
  const editor=new MapEditor(owner,doc,{onSave:async()=>{},onChange:()=>{}});
  try {
    const waitLayout=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    await waitLayout();
    editor.engine.renderer.root.group.node.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    await waitLayout();
    if(getComputedStyle(editor.canvas).backgroundColor!=='rgb(28, 28, 28)')throw new Error('默认画布没有跟随深色外观');
    const toolbar=editor.root.querySelector('.mw-toolbar')!;
    for(const label of ['布局','主题','视图'])if(!toolbar.querySelector(`select[aria-label="${label}"]`))throw new Error('工具栏下拉框没有名称');
    const quick=editor.inspector.querySelector('.mw-node-actions');
    for(const label of ['标注气泡','标记','添加待办','链接']){
      const control=Array.from(quick?.querySelectorAll('button')??[]).find(b=>b.textContent===label);
      if(!control||!control.getClientRects().length||control.getBoundingClientRect().bottom>editor.inspector.getBoundingClientRect().bottom)throw new Error('节点常用操作未显示在首屏');
    }
    const textColor=editor.inspector.querySelector<HTMLInputElement>('label:nth-child(2) input[type=color]');
    if(textColor?.value!=='#ffffff')throw new Error('默认根节点文字色未正确回显');
    const getGlyph=(cls:string)=>editor.canvas.querySelector<SVGElement>(':scope > svg '+cls)!;
    if(getComputedStyle(getGlyph('.mw-marker')).fill!=='rgb(221, 221, 221)')throw new Error('深色纸面标记未跟随宿主文字色');
    const paper=editor.inspector.querySelector<HTMLInputElement>('.mw-host-appearance input')!;
    paper.click();editor.flush();
    if(getComputedStyle(editor.canvas).backgroundColor!=='rgb(250, 250, 250)'||editor.getDocument().map.mwFollowHostAppearance!==false)throw new Error('保留文档纸色设置无效');
    const pin=editor.canvas.querySelector('.mw-callout')?.getAttribute('fill');
    const svg=new DOMParser().parseFromString(await editor.svg(),'image/svg+xml');
    if(!pin||svg.querySelector('.mw-callout')?.getAttribute('fill')!==pin||svg.querySelector('.mw-callout-bg')?.getAttribute('fill')===pin||!svg.querySelector('.mw-callout-bg'))throw new Error('导出没有保留标注颜色与气泡');
    for(const [theme,expected] of [['夜航','rgb(32, 38, 48)'],['马卡龙','rgb(252, 248, 251)']]){
      const select=toolbar.querySelector<HTMLSelectElement>('select[aria-label=主题]')!;
      select.value=theme;select.dispatchEvent(new Event('change'));await waitLayout();
      if(editor.engine.getCustomThemeConfig().root.color!=='#000000'||getComputedStyle(editor.canvas).backgroundColor!==expected)throw new Error('预设根节点或显式纸色错误');
    }
    owner.style.width='618px';await waitLayout();
    if(!editor.inspector.hidden||getComputedStyle(editor.mini).display!=='none'||editor.canvas.clientWidth<600)throw new Error('独立分栏未收起侧栏和小地图');
    const properties=Array.from(toolbar.querySelectorAll('button')).find(b=>b.textContent==='属性')!;
    properties.click();await waitLayout();
    if(editor.inspector.hidden||properties.getAttribute('aria-expanded')!=='true')throw new Error('窄栏内不能重新打开属性');
    await verifyThemeAndTaskHistory();
    return ['标注、标记与主机及导出纸色','属性首屏、主题颜色与控件名称','独立分栏按需展开属性与小地图','标题及主题依次撤销、重做、重开与恢复默认','右键与属性待办操作、撤销和重开','聚焦切换主题保留分支并安全恢复自定义配色'];
  } finally {editor.destroy();owner.remove();}
}
