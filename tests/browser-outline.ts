import {MapEditor} from '../src/editor';
import {createDocument} from '../src/model';

const delay = () => new Promise<void>(resolve => setTimeout(resolve,120));
function check(value:unknown, message:string):asserts value { if (!value) throw new Error(message); }

export async function verifyOutlineEditing(){
  const checks:string[]=[];
  for (const mode of ['outline','table']) {
    const doc=createDocument('旧导图');
    const branch=(uid:string,text:string)=>({data:{uid,text},children:[{data:{uid:uid+'1',text:text+'子任务'},children:[]}]});
    doc.map.root.children=[branch('a','甲'),branch('b','乙'),{data:{text:'没有旧 ID'},children:[]}];
    const host=document.createElement('div');
    host.style.cssText='position:fixed;inset:0;background:white;z-index:2300';
    document.body.append(host);
    let lastSave=doc;
    const ed=new MapEditor(host,doc,{onChange:()=>{},onSave:async()=>{ed.flush();lastSave=ed.getDocument();}});
    try{
      await delay();
      const toolbar=ed.root.querySelector('.mw-toolbar')!;
      const choose=(value:string)=>{
        const select=toolbar.querySelectorAll('select')[2];select.value=value;select.dispatchEvent(new Event('change'));
      };
      const click=async(label:string)=>{
        const button=Array.from(toolbar.querySelectorAll('button')).find(b=>b.textContent===label);
        check(button,'找不到 '+label);button.click();await delay();
      };
      const row=(uid:string)=>ed.outline.querySelector<HTMLElement>('[data-uid="'+uid+'"]');
      const title=(uid:string)=>row(uid)!.querySelector<HTMLInputElement>('input:not([type=checkbox])')!;
      const branches=()=>ed.getDocument().map.root.children.map((n:{data:{uid:string}})=>n.data.uid);
      const engine=ed.engine;
      choose(mode);
      const old=ed.getDocument().map.root.children[2].data.uid;
      check(old && row(old),'旧节点没有分配可用的行标识');
      await click('删除');check(branches().length===3,mode+' 无选区删除误改了分支');
      const rootId=ed.getDocument().map.root.data.uid;
      title(rootId).focus();await click('删除');check(branches().length===3,mode+' 删除根节点误清空子树');
      row(old)!.focus();
      row(old)!.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}));
      await delay();check(!row(old),mode+' 键盘删除的目标错误');
      toolbar.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}));
      await delay();check(!!row(old),mode+' 键盘撤销未恢复旧节点');
      checks.push(mode+' 无选区、根节点保护与键盘删除撤销');
      choose('map');
      engine.renderer.findNodeByUid('a').active();await delay();choose(mode);
      title('b').focus();
      check(ed.inspector.querySelector('.mw-selection')?.textContent==='乙','属性选区没有跟随行');
      await click('删除');
      check(branches().includes('a')&&!branches().includes('b')&&!!row('a1')&&!row('b'),mode+' 删除了错误分支或列表未刷新');
      await click('↶');check(!!row('a1')&&!!row('b1')&&branches()[1]==='b',mode+' 撤销未恢复顺序和子树');
      await click('↷');check(!row('b')&&!!row('a1'),mode+' 重做未刷新');
      await click('↶');check(!!row('b1'),mode+' 第二次撤销未恢复');
      checks.push(mode+' 删除、撤销与重做使用当前行');

      choose('map');engine.execCommand('SET_NODE_EXPAND',engine.renderer.findNodeByUid('a'),false);await delay();choose(mode);
      title('a1').focus();await click('＋ 子节点');
      const sub=ed.getDocument().map.root.children[0].children[0].children;
      check(sub.length===1 && !!row(sub[0].data.uid),mode+' 折叠节点的新增目标错误');
      const added=title(sub[0].data.uid);
      check(added===document.activeElement,mode+' 新行没有编辑焦点');
      added.dispatchEvent(new Event('compositionstart'));added.value='新增节点';added.dispatchEvent(new Event('input'));
      check(ed.isEditingText(),mode+' 中文输入法处理中断');
      added.dispatchEvent(new Event('compositionend'));ed.flush();await delay();
      check(ed.getDocument().map.root.children[0].children[0].children[0].data.text.includes('新增节点'),mode+' 新节点标题提交失败');
      check(added===document.activeElement,mode+' 提交后焦点被移走');
      if (mode==='table') {
        const box=row('a1')!.querySelector<HTMLInputElement>('input[type=checkbox]')!;
        check(box.getAttribute('aria-label')?.includes('甲子任务'),'待办没有行标题');
        box.click();await delay();check(ed.getDocument().map.root.children[0].children[0].data.mwTask===true,'待办目标错误');
      }
      checks.push(mode+' 折叠分支、即时插入与中文编辑');

      choose('map');
      const b=engine.renderer.findNodeByUid('b');
      await engine.renderer.textEdit.show({node:b});
      const q=engine.richText.quill;
      q.setText('强调 目标');q.formatText(0,2,'bold',true);q.formatText(3,2,'italic',true);q.insertEmbed(2,'formula','x^2');
      ed.flush();await delay();choose(mode);
      const rich=row('b')!.querySelector<HTMLButtonElement>('.mw-outline-rich');
      check(rich?.getAttribute('aria-label')?.includes('$x^2$'),mode+' 未提供可读的富文本编辑入口');
      rich!.click();await delay();check(engine.richText.showTextEdit,'富文本入口未打开');
      const editor=engine.richText.quill;
      editor.insertText(0,'首');editor.insertText(editor.getLength()-1,'尾');
      const end=editor.getText().indexOf('目标');
      check(end>=0,'未找到可局部修改的文本');
      editor.deleteText(end+1,1);editor.insertText(end+1,'录','italic',true);
      ed.flush();await delay();
      ed.root.querySelector<HTMLButtonElement>('.mw-header button')?.click();await delay();
      const html=lastSave.map.root.children[1].data.text;
      check(html.includes('目')&&html.includes('录')&&html.includes('首')&&html.includes('尾')&&html.includes('<strong>')&&html.includes('<em>')&&html.includes('ql-formula')&&html.includes('x^2'),mode+' 修改时破坏格式或公式：'+html);
      checks.push(mode+' 标题首尾与公式、加粗、斜体保存');
    } finally {ed.destroy();host.remove();}
  }
  return checks;
}
