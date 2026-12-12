import {MapEditor, newWorkspaceDocument} from '../src/editor';
import {createDocument} from '../src/model';

const paint = () => new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
function check(value:unknown, message:string): asserts value { if(!value) throw new Error(message); }

export async function verifyWorkspace() {
  const host=document.createElement('div');
  host.style.cssText='position:fixed;top:0;left:0;width:1140px;height:700px;z-index:2300';
  document.body.append(host);
  const doc=createDocument('旧图');
  doc.map.root.children=[{data:{uid:'note',text:'读书笔记'},children:[]}];
  const editor:MapEditor=new MapEditor(host,doc,{onSave:async()=>editor.flush(),onChange:()=>{},onHistory:()=>{}});
  const checks:string[]=[];
  const {root}=editor;
  const ui=<T extends HTMLElement>(selector:string)=>{
    const node=root.querySelector<T>(selector);
    if(!node)throw new Error('未找到 '+selector);
    return node;
  };
  try{
    await paint();
    const group=ui('.mw-views');
    const views=Array.from(group.querySelectorAll('button'));
    check(views.length===3 && views[0].getAttribute('aria-pressed')==='true','没有明确的当前视图');
    views[1].click();await paint();
    check(!editor.outline.hidden && views[1].getAttribute('aria-pressed')==='true','无法直达大纲');
    const input=ui<HTMLInputElement>('[data-uid=note] input');
    input.value='保留当前输入';input.dispatchEvent(new Event('input'));
    views[2].click();await paint();
    check(editor.outline.classList.contains('mw-table')&&ui<HTMLInputElement>('[data-uid=note] input').value==='保留当前输入','切换表格丢失输入');
    views[0].click();await paint();
    check(!editor.canvas.hidden && views[0].getAttribute('aria-pressed')==='true','无法回到导图');
    checks.push('一键切换视图与编辑保存');
    ui('.mw-zoom-in').click();await paint();
    const zoom=ui('.mw-zoom-value');
    check(zoom.textContent===Math.round(editor.engine.view.scale*100)+'%','缩放比例未同步');
    zoom.click();await paint();
    check(editor.engine.view.scale===1 && String(zoom.textContent)==='100%','未还原到原始比例');
    checks.push('缩放反馈与还原');
    editor.engine.renderer.findNodeByUid('note').active();
    zoom.focus();
    for(const [key,keyCode] of [['Tab',9],['Enter',13],['Backspace',8]] as const){
      const event=new KeyboardEvent('keydown',{key,keyCode,cancelable:true,bubbles:true});
      zoom.dispatchEvent(event);await paint();
      const children=editor.getDocument().map.root.children;
      check(!event.defaultPrevented && children?.length===1 && children[0].data.uid==='note' &&
        !children[0].children?.length,'缩放按钮误触导图快捷键 '+key);
    }
    checks.push('缩放区键盘焦点与编辑隔离');
    ui('.mw-toolbar button[aria-label=搜索]').click();await paint();
    const replace=ui<HTMLInputElement>('.mw-search-controls label:nth-child(2) input');
    replace.value='待替换的内容';
    zoom.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true}));
    zoom.click();views[0].click();await paint();
    check(replace.isConnected && replace.value==='待替换的内容','搜索过程中丢失替换输入');
    zoom.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    check(!replace.isConnected,'Esc 未关闭搜索');
    checks.push('缩放与重复点击当前视图保留搜索输入');
    ui('.mw-toolbar button[aria-label=演示]').click();await paint();
    check(root.classList.contains('mw-present')&&!group.getClientRects().length,'演示中仍可切换视图');
    root.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await paint();
    check(!root.classList.contains('mw-present')&&group.getClientRects().length,'演示结束后视图切换未还原');
    checks.push('演示隐藏视图切换并在退出时还原');
    const picker=ui<HTMLSelectElement>('select[aria-label=主题]');
    check(picker.value==='' && !editor.getDocument().map.theme.config.lineColor,'旧图主题被改动');
    picker.value='鸢尾';picker.dispatchEvent(new Event('change'));await paint();
    check(editor.getDocument().map.theme.config.lineStyle==='curve','新主题未生效');
    check(newWorkspaceDocument().map.theme.config.lineColor===editor.getDocument().map.theme.config.lineColor,'新建导图未采用新主题');
    editor.engine.execCommand('BACK');await paint();
    check(!editor.getDocument().map.theme.config.lineColor,'撤销主题失败');
    checks.push('新配色可撤销且保留旧图原外观');
    // A desktop file view shares its lower-right corner with Obsidian's floating status bar.
    host.classList.add('mw-view');
    host.style.setProperty('--status-bar-height','32px');
    for(const width of [1420,1120,930,740,620,480,360,310]) {
      host.style.width=width+'px'; await paint();
      const zoomBounds=ui('.mw-zoom').getBoundingClientRect();
      check(zoomBounds.width>0 && (zoomBounds.right<=width-160 || zoomBounds.bottom<=host.getBoundingClientRect().bottom-32),
        width+' 缩放条被宿主状态栏覆盖');
      for(const row of [ui('.mw-header'),ui('.mw-toolbar')]){
        check(row.scrollWidth<=row.clientWidth+1 && row.scrollHeight<=row.clientHeight+1,width+' 工具溢出');
        for(const node of Array.from(row.querySelectorAll('button,select'))){
          const rect=node.getBoundingClientRect();
          if(!rect.width)continue;
          check(rect.width>=24 && rect.height>=24 && rect.right<=width+1 && rect.left>=-1,width+' 点击范围异常 '+node.textContent);
          check(node.getAttribute('aria-label')||node.textContent?.trim(),width+' 控件无名称');
        }
      }
    }
    checks.push('八档宽度的控件可见性和点击范围');
    return checks;
  } finally { editor.destroy();host.remove(); }
}
