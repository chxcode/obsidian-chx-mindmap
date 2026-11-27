// The upstream node supplies the geometry and commit operation. Only the active handle
// needs window events, including when the pointer leaves its SVG during the drag.
export function beginNodeWidthDrag(node) {
  const map = node.mindMap;
  const doc = node.group.node.ownerDocument;
  const win = doc.defaultView;
  const controller = new win.AbortController();
  const options = {signal: controller.signal};
  const originalWidth = node.customTextWidth;
  const originalLeft = node.left;

  function detach() {
    controller.abort();
    map.off('beforeDestroy', onDestroy);
    map.off('node_mouseup', commit);
    map.off('node_tree_render_end', checkNode);
  }
  function cancel(redraw) {
    detach();
    node.isDragHandleMousedown = false;
    doc.body.style.cursor = node.dragHandleMousedownBodyCursor;
    node.customTextWidth = originalWidth;
    node.left = originalLeft;
    if (redraw && node.group?.node.isConnected) {
      node.group.css({cursor:'default'});
      node.reRender();
      map.render();
    }
  }
  function onDestroy() { cancel(false); }
  function checkNode() { if (!node.group?.node.isConnected) cancel(false); }
  function commit() {
    if (!node.group?.node.isConnected) { cancel(false); return; }
    detach();
    node.onDragMouseupHandle();
  }
  win.addEventListener('mousemove', event => {
    if (node.group?.node.isConnected) node.onDragMousemoveHandle(event);
    else cancel(false);
  }, options);
  win.addEventListener('mouseup', commit, options);
  win.addEventListener('blur', () => cancel(true), options);
  win.addEventListener('pointercancel', () => cancel(true), options);
  win.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); cancel(true); }
  }, options);
  map.on('beforeDestroy', onDestroy);
  map.on('node_mouseup', commit);
  map.on('node_tree_render_end', checkNode);
}
