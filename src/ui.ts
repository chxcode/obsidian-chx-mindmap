export function el<K extends keyof HTMLElementTagNameMap>(tag: K, parent?: HTMLElement, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = (parent?.ownerDocument ?? document).createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; parent?.append(node); return node;
}
export function button(parent: HTMLElement, text: string, action: () => unknown, title = text) {
  const b = el('button', parent, 'mw-button', text); b.type = 'button'; b.title = title;
  b.addEventListener('click', event => { event.stopPropagation(); Promise.resolve().then(action).catch(error => alert(error instanceof Error ? error.message : String(error))); }); return b;
}
export function select(parent: HTMLElement, options: [string,string][], value: string, action: (value:string)=>void, label?:string) {
  const s = el('select',parent); if(label){s.setAttribute('aria-label',label);s.title=label;} for(const [key,label] of options) { const o=el('option',s,'',label);o.value=key;} s.value=value; s.onchange=()=>action(s.value);return s;
}
export function field(parent:HTMLElement,label:string,value:string,action:(value:string)=>void,kind='text') {
  const l=el('label',parent,'mw-field');el('span',l,'',label);const input=el('input',l);input.type=kind;input.value=value;input.onchange=()=>action(input.value);return input;
}
interface DialogOptions {
  onClose?: () => void;
  hasDraft?: () => boolean;
}

export function createDialog(host: HTMLElement, title: string, options: DialogOptions = {}) {
  const doc = host.ownerDocument;
  const trigger = doc.activeElement as HTMLElement | null;
  const overlay = el('div', host, 'mw-dialog-overlay');
  const box = el('div', overlay, 'mw-dialog');
  box.tabIndex = -1;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', title);
  el('h3', box, '', title);
  const background = Array.from(host.children).filter((element): element is HTMLElement =>
    element !== overlay && element instanceof doc.defaultView!.HTMLElement && !element.inert);
  for (const element of background) element.inert = true;

  let confirmation: HTMLElement | undefined;
  function close() {
    if (!overlay.isConnected) return;
    overlay.remove();
    for (const element of background) element.inert = false;
    options.onClose?.();
    const target = trigger?.isConnected && host.contains(trigger) ? trigger : host;
    target.focus({ preventScroll: true });
  }
  function resume() {
    confirmation?.remove();
    confirmation = undefined;
    box.hidden = false;
    (box.querySelector<HTMLElement>('textarea,input,select') ?? box).focus();
  }
  function dismiss() {
    if (confirmation) return resume();
    if (!options.hasDraft?.()) return close();
    confirmation = el('div', overlay, 'mw-dialog');
    box.hidden = true;
    confirmation.setAttribute('role', 'alertdialog');
    confirmation.setAttribute('aria-modal', 'true');
    confirmation.setAttribute('aria-label', '放弃未应用的修改？');
    el('h3', confirmation, '', '放弃未应用的修改？');
    const actions = el('div', confirmation, 'mw-dialog-actions');
    const keep = button(actions, '继续编辑', resume);
    button(actions, '放弃修改', close);
    keep.classList.add('mw-primary');
    keep.focus();
  }
  overlay.addEventListener('pointerdown', event => {
    if (event.target === overlay) event.preventDefault();
  });
  for (const name of ['click', 'contextmenu']) {
    overlay.addEventListener(name, event => {
      if (event.target !== overlay) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    });
  }
  overlay.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = confirmation ?? box;
    const controls = Array.from(panel.querySelectorAll<HTMLElement>(
      'button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex="0"]'
    )).filter(element => element.getClientRects().length > 0);
    const first = controls[0], last = controls[controls.length - 1];
    if (!first || (event.shiftKey ? doc.activeElement === first : doc.activeElement === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  });
  box.focus({ preventScroll: true });
  return { overlay, box, close, dismiss };
}

export function textDialog(host: HTMLElement, title: string, initial: string,
  onApply: (value: string, signal: AbortSignal) => unknown, description = '', multiline = true) {
  const controller = new AbortController();
  const dialog = createDialog(host, title, {
    hasDraft: () => input.value !== initial,
    onClose: () => controller.abort(),
  });
  if (description) el('p', dialog.box, 'mw-muted', description);
  const input = multiline ? el('textarea', dialog.box) : el('input', dialog.box);
  input.value = initial;
  input.setAttribute('aria-label', title);
  const footer = el('div', dialog.box, 'mw-dialog-actions');
  const cancel = button(footer, '取消', dialog.dismiss);
  const apply = button(footer, '应用', async () => {
    if (apply.disabled) return;
    cancel.focus({preventScroll:true});
    apply.disabled = true;
    input.readOnly = true;
    try {
      await onApply(input.value, controller.signal);
      dialog.close();
    } finally { apply.disabled = false; input.readOnly = false; }
  });
  apply.classList.add('mw-primary');
  input.focus();
  return dialog.overlay;
}
export function download(data:string|Uint8Array,mime:string,name:string) {
  const content=typeof data==='string'?data:new Uint8Array(data).buffer;
  const blob=new Blob([content],{type:mime});const url=URL.createObjectURL(blob);const a=el('a',document.body);a.href=url;a.download=name;a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
