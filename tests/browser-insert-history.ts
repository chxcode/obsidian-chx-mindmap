import {MapEditor} from '../src/editor';
import {createDocument} from '../src/model';
import type {MapNode} from '../src/model';

function nextRender(engine: MapEditor['engine']): Promise<void> {
  return new Promise(resolve=>{
    const done=()=>{engine.off('node_tree_render_end',done);resolve();};
    engine.on('node_tree_render_end',done);
  });
}

export async function verifyInsertHistory(): Promise<void> {
  const host=document.createElement('div');
  host.style.cssText='position:fixed;inset:0 0 80px;z-index:2100';
  document.body.append(host);
  const editor=new MapEditor(host,createDocument('撤销核对'),{onChange:()=>{},onSave:async()=>{}});
  const engine=editor.engine;
  const toolbar=editor.root.querySelector('.mw-toolbar')!;
  const add=Array.from(toolbar.querySelectorAll('button')).find(b=>b.textContent==='＋ 子节点')!;
  const undo=toolbar.querySelector<HTMLButtonElement>('button[title="撤销"]')!;
  const redo=toolbar.querySelector<HTMLButtonElement>('button[title="重做"]')!;
  const count=()=>editor.getDocument().map.root.children.length;
  try {
    await nextRender(engine);
    // Deterministically place a history tick after insertion but before the
    // queued SVG render has wrapped the title and consumed the edit-box flag.
    const tick=(name:string)=>{
      if(name==='INSERT_CHILD_NODE')engine.command.originAddHistory();
    };
    engine.on('afterExecCommand',tick);
    const inserted=nextRender(engine);add.click();await inserted;
    engine.command.originAddHistory();
    if(count()!==1)throw new Error('新增节点未进入文档');
    const undone=nextRender(engine);undo.click();await undone;
    if(count()!==0)throw new Error('单次撤销未移除新增节点');
    const redone=nextRender(engine);redo.click();await redone;
    if(count()!==1)throw new Error('单次重做未恢复新增节点');
    engine.off('afterExecCommand',tick);
    // Here undo arrives before either the history throttle or renderer.
    const fresh=nextRender(engine);add.click();undo.click();await fresh;
    if(count()!==1)throw new Error('快速撤销丢失已有节点或保留了新节点');
  } finally {editor.destroy();host.remove();}
}

export async function verifyImportHistory(): Promise<void> {
  const initial=createDocument('导入撤销');
  const rich='<p><strong>格式标题</strong><span class="ql-formula" data-value="x^2"></span></p>';
  initial.map.root.smmVersion='0.14.0-fix.3';
  initial.map.root.children=[{data:{uid:'old-rich',richText:true,text:rich},children:[]}];
  const host=document.createElement('div');
  host.style.cssText='position:fixed;inset:0 0 80px;z-index:2100';
  document.body.append(host);
  const editor=new MapEditor(host,initial,{onChange:()=>{},onSave:async()=>{}});
  const engine=editor.engine;
  const children=():MapNode[]=>editor.getDocument().map.root.children;
  const tick=(name:string)=>{if(name==='INSERT_CHILD_NODE')engine.command.originAddHistory();};
  try {
    await nextRender(engine);
    const originalRich=children()[0].data.text;
    if (!originalRich.includes('data-value="x^2"')||!originalRich.includes('<strong>')) throw new Error('原始富文本/公式缺失');
    const labels=['a < b & c','<b>字面标签</b> &lt;'];
    const descendant='<abbr>子标题</abbr> &amp;';
    const ids:string[]=['old-rich'];
    engine.on('afterExecCommand',tick);
    for (const label of labels) {
      const imported=createDocument(label);
      imported.map.root.children=[
        {data:{text:descendant},children:[]},
        {data:{text:rich,richText:true},children:[]},
      ];
      const rendered=nextRender(engine);
      editor.importDocument(imported,true,engine.renderer.root.getData('uid'));
      await rendered;
      engine.command.originAddHistory();
      ids.push(children().at(-1)!.data.uid!);
    }
    function checkState(length:number) {
      const nodes=children();
      if (JSON.stringify(nodes.map(n=>n.data.uid))!==JSON.stringify(ids.slice(0,length))) throw new Error('连续撤销/重做指向了错误的分支，期望数量 '+length+'，得到 '+nodes.length);
      if (nodes[0].data.text!==originalRich) throw new Error('连续撤销/重做改写了已有格式或公式');
      for (const [index,node] of nodes.slice(1).entries()) {
        const title=document.createElement('template');
        for (const [data,label] of [[node.data,labels[index]],[node.children![0].data,descendant]] as const) {
          title.innerHTML=data.text;
          if (title.content.textContent!==label || title.content.querySelector('b,abbr')) throw new Error('导入的字面标签或实体被解释为 HTML '+label);
        }
        if (node.children![1].data.text!==rich) throw new Error('导入的富文本或公式被改写');
      }
    }
    checkState(3);
    const historyLength=engine.command.history.length;
    for (let pass=0;pass<2;pass++) {
      for (const [cmd,count] of [['BACK',2],['BACK',1],['FORWARD',2],['FORWARD',3]] as const) {
        const rendered=nextRender(engine);
        engine.execCommand(cmd);
        await rendered;
        engine.command.originAddHistory();
        checkState(count);
        if (engine.command.history.length!==historyLength) throw new Error('重放时截断或重复创建了历史');
      }
    }
  } finally {
    engine.off('afterExecCommand',tick);
    editor.destroy();
    host.remove();
  }
}
