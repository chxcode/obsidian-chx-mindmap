import {MapEditor} from '../src/editor';
import {createDocument} from '../src/model';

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
    return ['标注、标记与主机及导出纸色','属性首屏、主题颜色与控件名称','独立分栏按需展开属性与小地图'];
  } finally {editor.destroy();owner.remove();}
}
