import {MapEditor} from '../src/editor';
import {createDocument} from '../src/model';

export async function checkWidthDragAndMenuCleanup() {
  const host = document.createElement('div');
  host.style.cssText='width:800px;height:500px';
  document.body.append(host);
  const editor = new MapEditor(host, createDocument('拖动节点宽度'), {onChange:()=>{},onSave:async()=>{}});
  try {
    const engine = editor.engine;
    await new Promise<void>(resolve => {
      const done = () => { engine.off('node_tree_render_end', done); resolve(); };
      if (engine.renderer.root?.group?.node.isConnected) resolve();
      else engine.on('node_tree_render_end', done);
    });
    const node = engine.renderer.root;
    engine.execCommand('SET_NODE_ACTIVE',node,true);
    const idle = engine.event.listenerCount('node_mouseup');
    const start = () => {
      const handle = node._dragHandleNodes[1].node;
      handle.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0,clientX:100}));
      window.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,buttons:1,clientX:180}));
      if (!node.isDragHandleMousedown || engine.event.listenerCount('node_mouseup') !== idle+1) {
        throw new Error('节点宽度拖动开始时没有绑定会话');
      }
    };
    start();
    window.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0,clientX:180}));
    const committed = node.getData('customTextWidth');
    if (!committed || node.isDragHandleMousedown || engine.event.listenerCount('node_mouseup') !== idle) {
      throw new Error('节点宽度拖动没有提交或释放鼠标事件');
    }
    for (const cancellation of [new KeyboardEvent('keydown',{key:'Escape'}),new Event('blur'),new Event('pointercancel')]) {
      start();
      window.dispatchEvent(cancellation);
      if (node.customTextWidth !== committed || node.getData('customTextWidth') !== committed ||
          node.isDragHandleMousedown || engine.event.listenerCount('node_mouseup') !== idle) {
        throw new Error('取消节点宽度拖动未复原或未清理监听');
      }
    }
    start();
    // Removing a menu containing focus emits focusout synchronously in Electron/Chromium.
    engine.emit('node_contextmenu',new MouseEvent('contextmenu',{cancelable:true}),node);
    if (!host.querySelector('.mw-context')?.contains(document.activeElement)) throw new Error('菜单没有取得焦点');
    editor.destroy();
    await new Promise(resolve=>setTimeout(resolve,150));
    if(node.isDragHandleMousedown || document.body.style.cursor === 'ew-resize' || host.querySelector('.mw-context')) {
      throw new Error('关闭持有鼠标的编辑器或聚焦菜单时没有完成清理');
    }
  } finally {
    editor.destroy();host.remove();
  }
}
