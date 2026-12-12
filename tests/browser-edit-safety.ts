import {MapEditor} from '../src/editor';
import {createDocument} from '../src/model';

const tick = (ms=140) => new Promise<void>(resolve => setTimeout(resolve,ms));
function check(condition:unknown, message:string) {
  if (!condition) throw new Error(message);
}

export async function verifyEditSafety() {
  const passed:string[] = [], failed:string[] = [];
  async function scenario(name:string, run:(ed:MapEditor)=>Promise<void>) {
    const doc = createDocument('城市漫步');
    doc.map.root.children = [
      {data:{uid:'a',text:'路线规划'},children:[{data:{uid:'a1',text:'沿河散步'},children:[]}]},
      {data:{uid:'b',text:'出发准备'},children:[]},
    ];
    const host = document.createElement('div');
    host.style.cssText='position:fixed;inset:0;z-index:2300;background:white';
    document.body.append(host);
    const ed=new MapEditor(host,doc,{onChange:()=>{},onSave:async()=>{ed.flush();}});
    try {
      await tick();
      await run(ed);
      passed.push(name);
    } catch (error) {
      failed.push(name+' '+String(error));
    } finally { ed.destroy(); host.remove(); }
  }
  const click=async (root:Element, label:string) => {
    const button=Array.from(root.querySelectorAll('button')).find(b=>b.textContent===label);
    if(!button || button.disabled || !button.getClientRects().length) throw new Error('找不到可用的'+label);
    button.click();
    await tick(35);
  };
  const mode=async (ed:MapEditor,value:string) => {
    const picker=ed.root.querySelector<HTMLSelectElement>('[aria-label=视图]')!;
    picker.value=value;
    picker.dispatchEvent(new Event('change'));
    await tick();
  };
  const find=async(ed:MapEditor,text:string)=>{
    await click(ed.root,'搜索');
    const panel=ed.root.querySelector('[role=search]')!;
    const [query,replace]=Array.from(panel.querySelectorAll('input'));
    query.value=text;
    query.dispatchEvent(new Event('input'));
    query.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    await tick();
    return {panel,replace};
  };
  for (const [key,keyCode] of [['Backspace',8],['Delete',46]] as const) {
    await scenario('画布保护 '+key,async ed=>{
      const e=ed.engine;
      e.renderer.root.active();
      const press=()=>ed.canvas.dispatchEvent(new KeyboardEvent('keydown',{key,keyCode,bubbles:true,cancelable:true}));
      press();
      ed.flush();
      check(ed.getDocument().map.root.children.length===2,'中心主题下内容被删除');
      e.execCommand('SELECT_ALL');
      press();
      check(ed.getDocument().map.root.children.length===2,'混选误删');
      e.execCommand('CLEAR_ACTIVE_NODE');
      e.renderer.findNodeByUid('a').active();
      press();
      check(ed.getDocument().map.root.children.length===1,'普通节点无法删除');
      e.execCommand('BACK');
      check(ed.getDocument().map.root.children[0].children[0].data.uid==='a1','立即撤销未恢复整条分支');
    });
  }
  for(const label of ['替换此处','全部替换']){
    await scenario(label+'保留编辑中追加的文字',async ed=>{
      const {panel,replace}=await find(ed,'路线');
      replace.value='行程';
      const e=ed.engine;
      await e.renderer.textEdit.show({node:e.renderer.findNodeByUid('a')});
      e.richText.quill.setText('路线规划补充');
      await click(panel,label);
      ed.flush();
      const title=()=>ed.getDocument().map.root.children[0].data.text;
      check(title().includes('行程规划补充'),'保存覆盖了替换结果');
      e.execCommand('BACK');
      check(title().includes('路线规划补充'),'撤销替换丢失了草稿');
      e.execCommand('FORWARD');
      check(title().includes('行程规划补充'),'重做未恢复替换');
    });
  }
  for (const draft of ['旧路线或新路线','路线甲和路线规划']) await scenario('命中被改动后须重新定位 '+draft,async ed=>{
    const {panel,replace}=await find(ed,'路线');
    replace.value='行程';
    const e=ed.engine;
    await e.renderer.textEdit.show({node:e.renderer.findNodeByUid('a')});
    e.richText.quill.setText(draft);
    await click(panel,'替换此处');
    check(!e.richText.showTextEdit&&ed.getDocument().map.root.children[0].data.text.includes(draft),'使用过时位置替换了另一个匹配');
  });
  for(const view of ['map','outline','table']){
    await scenario(view+' 查找后删除目标确认',async ed=>{
      ed.engine.renderer.findNodeByUid('a').active();
      await tick();
      if(view!=='map')await mode(ed,view);
      const {panel}=await find(ed,'出发准备');
      await click(ed.root,'删除');
      check(ed.getDocument().map.root.children.length===2,'搜索后误删原选区');
      await click(panel,'选中此结果');
      await tick();
      await click(ed.root,'删除');
      const children=ed.getDocument().map.root.children;
      check(children.length===1 && children[0].data.uid==='a','选择命中后没有删除正确节点');
    });
  }
  await scenario('快速撤销待办只还原勾选',async ed=>{
    await mode(ed,'table');
    const input=ed.outline.querySelector<HTMLInputElement>('[data-uid=a] input')!;
    input.value='标题已定稿';
    input.dispatchEvent(new Event('change'));
    await tick(220);
    const checkbox=ed.outline.querySelector<HTMLInputElement>('[data-uid=b] input[type=checkbox]')!;
    checkbox.click();
    checkbox.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'z',bubbles:true}));
    await tick();
    const nodes=()=>ed.getDocument().map.root.children;
    check(nodes()[0].data.text.includes('标题已定稿') && !nodes()[1].data.mwTask,'连带撤销了上一条标题');
    await click(ed.root,'↷');
    check(nodes()[1].data.mwTask===true,'待办重做丢失');
  });
  await scenario('窄分栏节点可见与逐层关闭',async ed=>{
    ed.root.style.width='583px';
    await tick();
    ed.engine.view.fit();
    const target=ed.engine.renderer.findNodeByUid('a1');
    target.active();
    await tick();
    await click(ed.root,'属性');
    await tick();
    const rect=target.group.node.getBoundingClientRect();
    check(!ed.inspector.hidden && rect.right<=ed.inspector.getBoundingClientRect().left,'属性挡住当前节点');
    await click(ed.root,'搜索');
    const escape=()=>ed.canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    escape();
    check(!ed.inspector.hidden && !ed.root.querySelector('[role=search]'),'Esc 应仅关闭最上层搜索');
    escape();
    check(ed.inspector.hidden,'Esc 未收起侧栏');
    await click(ed.root,'属性');
    ed.canvas.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
    check(ed.inspector.hidden,'右键空白未收起侧栏');
    await click(ed.root,'属性');
    ed.inspector.querySelector<HTMLButtonElement>('[aria-label=关闭属性]')?.click();
    await tick();
    check(ed.inspector.hidden,'关闭按钮无效');
  });
  if(failed.length) throw new Error(failed.join(' | '));
  return passed;
}
