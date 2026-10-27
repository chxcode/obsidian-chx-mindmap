export function el<K extends keyof HTMLElementTagNameMap>(tag: K, parent?: HTMLElement, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; parent?.append(node); return node;
}
export function button(parent: HTMLElement, text: string, action: () => unknown, title = text) {
  const b = el('button', parent, 'mw-button', text); b.type = 'button'; b.title = title;
  b.addEventListener('click', event => { event.stopPropagation(); Promise.resolve().then(action).catch(error => alert(error instanceof Error ? error.message : String(error))); }); return b;
}
export function select(parent: HTMLElement, options: [string,string][], value: string, action: (value:string)=>void) {
  const s = el('select',parent); for(const [key,label] of options) { const o=el('option',s,'',label);o.value=key;} s.value=value; s.onchange=()=>action(s.value);return s;
}
export function field(parent:HTMLElement,label:string,value:string,action:(value:string)=>void,kind='text') {
  const l=el('label',parent,'mw-field');el('span',l,'',label);const input=el('input',l);input.type=kind;input.value=value;input.onchange=()=>action(input.value);return input;
}
export function textDialog(host:HTMLElement,title:string,initial:string,onApply:(value:string)=>unknown,description='',multiline=true) {
  const overlay=el('div',host,'mw-dialog-overlay');const box=el('div',overlay,'mw-dialog');box.setAttribute('role','dialog');box.setAttribute('aria-label',title);
  el('h3',box,'',title);if(description)el('p',box,'mw-muted',description);
  const input=multiline?el('textarea',box):el('input',box);input.value=initial;const footer=el('div',box,'mw-dialog-actions');
  button(footer,'取消',()=>overlay.remove());button(footer,'应用',async()=>{await onApply(input.value);overlay.remove();});input.focus();
  overlay.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')overlay.remove();});return overlay;
}
export function download(data:string|Uint8Array,mime:string,name:string) {
  const content=typeof data==='string'?data:new Uint8Array(data).buffer;
  const blob=new Blob([content],{type:mime});const url=URL.createObjectURL(blob);const a=el('a',document.body);a.href=url;a.download=name;a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
