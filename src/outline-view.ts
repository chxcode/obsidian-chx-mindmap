import DOMPurify from 'dompurify';
import {flattenNodes, plainText} from './editor-utils';
import {taskState} from './formats';
import {button, el} from './ui';
import type {MapNode, NodeData} from './model';

interface Actions {
  select(uid:string):void;
  bindTitle(input:HTMLInputElement, uid:string):void;
  editRich(uid:string):void;
  task(uid:string, checked:boolean):void;
  remove():void;
}

interface Row {
  element: HTMLDivElement;
  title?: HTMLInputElement | HTMLButtonElement;
  text?: string;
  rich?: boolean;
  label: string;
  checkbox?: HTMLInputElement;
  tags?: HTMLElement;
  description?: HTMLElement;
}

// The engine wraps even plain titles in one paragraph. Anything richer must
// retain its structure and be edited with the same rich editor as the canvas.
const plainParagraph = /^<p>([^<>]*)<\/p>$/i;

export function hasRichTitle(data:NodeData) {
  return !!data.richText && data.text.includes('<') && !plainParagraph.test(data.text);
}

function projectTitle(data:NodeData, doc:Document) {
  if (!data.richText) return {rich:false, label:data.text};
  const simple = plainParagraph.exec(data.text);
  if (!data.text.includes('<')) return {rich:false, label:data.text};
  if (simple && !simple[1].includes('&')) return {rich:false, label:simple[1]};
  const fragment = DOMPurify.sanitize(data.text,{RETURN_DOM_FRAGMENT:true});
  if (simple) return {rich:false, label:fragment.textContent ?? ''};
  for (const formula of Array.from(fragment.querySelectorAll('.ql-formula'))) {
    formula.replaceWith(doc.createTextNode('$'+(formula.getAttribute('data-value') ?? '')+'$'));
  }
  const container = doc.createElement('div');
  container.append(fragment);
  return {rich:true, label:plainText(container.innerHTML)};
}

export class OutlineView {
  private rows = new Map<string, Row>();
  private table?: boolean;
  selected?: string;

  constructor(private host:HTMLElement, private actions:Actions) {}

  select(uid?:string) {
    if (this.selected === uid) return;
    if (this.selected) this.rows.get(this.selected)?.element.classList.remove('mw-row-selected');
    this.selected = uid;
    if (uid) this.rows.get(uid)?.element.classList.add('mw-row-selected');
  }

  focusTitle(uid:string) {
    const title = this.rows.get(uid)?.title;
    title?.focus();
    if (title?.tagName === 'INPUT') (title as HTMLInputElement).select();
  }

  render(root:MapNode, table:boolean, readonly:boolean) {
    if (table !== this.table) {
      this.rows.clear();
      this.host.replaceChildren();
      this.host.classList.toggle('mw-table',table);
      this.table = table;
      if (table) {
        const header = el('div',this.host,'mw-outline-row mw-table-head');
        for (const label of ['节点','待办','标签','描述']) el('span',header,'',label);
      }
    }
    const present = new Set<string>();
    let previous:Element|null = table ? this.host.firstElementChild : null;
    for (const {node,depth} of flattenNodes(root)) {
      const uid = node.data.uid;
      if (!uid) continue;
      present.add(uid);
      let row = this.rows.get(uid);
      if (!row) {
        const element = this.host.ownerDocument.createElement('div');
        element.className = 'mw-outline-row';
        element.dataset.uid = uid;
        element.tabIndex = -1;
        element.addEventListener('click',event => {
          if (!(event.target as Element).closest('input,button')) element.focus({preventScroll:true});
        });
        element.addEventListener('keydown',event => {
          if (event.target === element && ['Backspace','Delete'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            this.actions.remove();
          }
        });
        const activate = () => this.actions.select(uid);
        element.addEventListener('focusin',activate);
        element.addEventListener('click',activate);
        row = {element,label:''};
        this.rows.set(uid,row);
        if (table) {
          row.checkbox = el('input',element);
          row.checkbox.type = 'checkbox';
          const checkbox = row.checkbox;
          checkbox.onchange = () => this.actions.task(uid,checkbox.checked);
          row.tags = el('span',element);
          row.description = el('span',element);
        }
      }

      if (!row.title || row.text !== node.data.text || row.rich !== !!node.data.richText) {
        const {label,rich} = projectTitle(node.data,this.host.ownerDocument);
        if (!row.title || (row.title.tagName === 'BUTTON') !== rich) {
          row.title?.remove();
          if (rich) {
            row.title = button(row.element,'',() => this.actions.editRich(uid));
            row.title.classList.add('mw-outline-rich');
          } else {
            row.title = el('input',row.element);
            this.actions.bindTitle(row.title,uid);
          }
          row.element.prepend(row.title);
        }
        if (row.title.tagName === 'INPUT') {
          const input = row.title as HTMLInputElement;
          if (input.value !== label) input.value = label;
          input.setAttribute('aria-label','节点标题：'+label);
        } else {
          row.title.textContent = label || '未命名节点';
          row.title.title = '编辑富文本';
          row.title.setAttribute('aria-label','编辑富文本：'+label);
        }
        row.text = node.data.text;
        row.rich = !!node.data.richText;
        row.label = label;
      }
      row.title.disabled = readonly;
      row.title.style.paddingLeft = (depth*20+8)+'px';
      row.element.classList.toggle('mw-row-selected',uid === this.selected);
      if (row.checkbox && row.tags && row.description) {
        row.checkbox.checked = taskState(node.data) === true;
        row.checkbox.disabled = readonly;
        row.checkbox.setAttribute('aria-label','待办：'+row.label);
        row.tags.textContent = (node.data.tag || []).map((tag:string | {text:string}) => typeof tag === 'string' ? tag : tag.text).join(', ');
        row.description.textContent = node.data.mwDescription || '';
      }
      const next:Element|null = previous ? previous.nextElementSibling : this.host.firstElementChild;
      if (next !== row.element) this.host.insertBefore(row.element,next);
      previous = row.element;
    }
    for (const [uid,row] of this.rows) {
      if (present.has(uid)) continue;
      row.element.remove();
      this.rows.delete(uid);
    }
    if (this.selected && !present.has(this.selected)) this.select(undefined);
  }
}
