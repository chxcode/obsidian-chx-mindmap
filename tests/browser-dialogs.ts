import {createDialog, textDialog} from '../src/ui';

export function checkDialogKeyboardAndDrafts() {
  const host = document.createElement('div');
  const trigger = document.createElement('button');
  host.append(trigger);
  document.body.append(host);
  trigger.focus();
  function press(target: Element, key: string, shiftKey = false) {
    target.dispatchEvent(new KeyboardEvent('keydown', {key, shiftKey, bubbles:true, cancelable:true}));
  }
  try {
    const {box, overlay} = createDialog(host, '搜索与替换');
    const input = box.appendChild(document.createElement('input'));
    const last = box.appendChild(document.createElement('button'));
    input.focus();
    press(input, 'Tab', true);
    if (document.activeElement !== last) throw new Error('Shift+Tab 离开了对话框');
    press(last, 'Tab');
    if (document.activeElement !== input) throw new Error('Tab 没有回到首项');
    press(input, 'Escape');
    if (overlay.isConnected || document.activeElement !== trigger || trigger.inert) throw new Error('弹窗关闭后焦点未恢复');

    const draft = textDialog(host, '标注', '已有文字', () => { throw new Error('取消不应写入'); });
    const text = draft.querySelector('textarea')!;
    text.value = '尚未应用的草稿';
    draft.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true}));
    const prompt = draft.querySelector('[role="alertdialog"]');
    if (!prompt || text.value !== '尚未应用的草稿') throw new Error('右击遮罩丢失草稿');
    press(prompt, 'Escape');
    if (draft.querySelector('[role="alertdialog"]') || document.activeElement !== text) throw new Error('未能返回草稿继续编辑');
    text.value = '已有文字';
    draft.dispatchEvent(new MouseEvent('click', {bubbles:true,cancelable:true}));
    if (draft.isConnected || document.activeElement !== trigger) throw new Error('未改动的草稿无法点空白关闭');
  } finally { host.remove(); }
}
