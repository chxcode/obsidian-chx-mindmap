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
  tagLabels?: string[];
  description?: HTMLElement;
}

// Draw unbroken guides only for ancestors that have another child below.
// One decorative element per row keeps the DOM shallow even on deep maps.
function updateGuides(element:HTMLElement, depth:number, remaining:number[], table:boolean) {
  const level = Math.min(depth, table ? 6 : 10);
  const rails:string[] = [];
  for (let i=0; i<level; i++) {
    if (remaining[i] > 0) rails.push('calc(var(--mw-start) + '+i+' * var(--mw-step)) 0 currentColor');
  }
  element.style.setProperty('--mw-level', String(level));
  element.style.setProperty('--mw-rails', rails.join(',') || 'none');
  element.classList.toggle('mw-row-root', !depth);
  element.classList.toggle('mw-row-branch', remaining[depth] > 0);
  element.classList.toggle('mw-row-deep', depth > level);
  element.classList.toggle('mw-row-continuation', remaining[depth-1] > 0);
}

function renderTags(row:Row, tags:unknown) {
  if (!row.tags) return;
  const labels = (Array.isArray(tags) ? tags as unknown[] : [])
    .map(tag => typeof tag === 'object' && tag !== null && 'text' in tag ? tag.text : tag)
    .filter((tag):tag is string => typeof tag === 'string' && !!tag.trim());
  if (labels.length === row.tagLabels?.length && labels.every((text,i)=>text===row.tagLabels?.[i])) return;
  row.tagLabels = labels;
  row.tags.replaceChildren();
  for (const text of labels) {
    const badge = el('span',row.tags,'mw-row-tag',text);
    let hash=0;
    for (let i=0; i<text.length; i++) hash=(hash*31+text.charCodeAt(i))|0;
    badge.dataset.tone=String(Math.abs(hash)%5);
  }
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
    const present = new Set<string>(), remaining:number[] = [];
    let previous:Element|null = table ? this.host.firstElementChild : null;
    for (const {node,depth} of flattenNodes(root)) {
      const data = (node as MapNode).data;
      const uid = data.uid;
      if (!uid) continue;
      remaining.length = depth;
      if (depth) remaining[depth-1]--;
      remaining.push((node as MapNode).children?.length ?? 0);
      present.add(uid);
      let row = this.rows.get(uid);
      if (!row) {
        const element = this.host.ownerDocument.createElement('div');
        element.className = 'mw-outline-row';
        element.dataset.uid = uid;
        el('span',element,'mw-row-guides').setAttribute('aria-hidden','true');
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
          row.tags = el('span',element,'mw-row-tags');
          row.description = el('span',element,'mw-row-description');
        }
      }

      if (!row.title || row.text !== data.text || row.rich !== !!data.richText) {
        const {label,rich} = projectTitle(data,this.host.ownerDocument);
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
          input.title = label;
          input.placeholder = '未命名节点';
          input.setAttribute('aria-label','节点标题：'+label);
        } else {
          row.title.textContent = label || '未命名节点';
          row.title.title = '编辑富文本 · '+label;
          row.title.setAttribute('aria-label','编辑富文本：'+label);
        }
        row.text = data.text;
        row.rich = !!data.richText;
        row.label = label;
      }
      row.title.disabled = readonly;
      updateGuides(row.element,depth,remaining,table);
      row.element.classList.toggle('mw-row-selected',uid === this.selected);
      if (row.checkbox && row.tags && row.description) {
        row.checkbox.checked = taskState(data) === true;
        row.checkbox.disabled = readonly;
        row.checkbox.setAttribute('aria-label','待办：'+row.label);
        renderTags(row,data.tag);
        row.description.textContent = typeof data.mwDescription === 'string' ? data.mwDescription : '';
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
