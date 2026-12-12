import {button, el} from './ui';

// Local, stroke-based icons share a 24 px grid. Labels stay in the DOM when a pane narrows.
const paths = {
  map: 'M3 9h7v6H3z M15 3h6v5h-6z M15 16h6v5h-6z M10 12h2.5V7q0-1.5 1.5-1.5h1 M12.5 12v5q0 1.5 1.5 1.5h1',
  outline: 'M4 5h4m3 0h9 M7 9v9q0 1 1 1h2 M7 12h3m3 0h7 M13 19h7',
  table:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2 M3 9h18 M3 14h18 M10 9v11',
  save:'M4 5a1 1 0 0 1 1-1h11l4 4v11q0 1-1 1H5q-1 0-1-1z M8 4v6h7V4 M8 20v-6h8v6',
  history:'M3 11a9 9 0 1 1 2.6 7.3 M3 5v6h6 M12 7v5l3.5 2',
  import:'M12 3v12m-5-5 5 5 5-5 M4 15v4q0 1 2 1h12q2 0 2-1v-4',
  export:'M12 15V3M7 8l5-5 5 5 M4 15v4q0 1 2 1h12q2 0 2-1v-4',
  back:'M9 5 3.5 10.5 9 16 M4 10.5h10a6 6 0 0 1 6 6V19',
  forward:'M15 5l5.5 5.5L15 16 M20 10.5H10a6 6 0 0 0-6 6V19',
  child:'M3 4h9v6H3z M7.5 10v5q0 2 2 2H12 M17 13v8m-4-4h8',
  sibling:'M9 3h12v6H9z M3 5v10q0 2 2 2h3 M3 6h6 M15 13v8m-4-4h8',
  trash:'M3.5 6.5h17M9 6V4q0-1 1-1h4q1 0 1 1v2 M6 7l1 12q.1 2 2 2h6q1.9 0 2-2l1-12 M10 10v7m4-7v7',
  search:'M17 10.5a6.75 6.75 0 1 1-13.5 0 6.75 6.75 0 1 1 13.5 0 M15.5 15.5 21 21',
  present:'M3 4h18 M5 4v11h14V4 M12 15v4m0 0-4 2m4-2 4 2 M10 7l4 2.5-4 2.5z',
  blank:'M4 5h16M4 12h3m10 0h3M4 19h16 M10 10h4v4h-4z',
  zen:'M4 9V5q0-1 1-1h4m6 0h4q1 0 1 1v4M4 15v4q0 1 1 1h4m6 0h4q1 0 1-1v-4 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  panel:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2 M14 4v16',
  fit:'M3.5 8V5q0-1.5 1.5-1.5h3m8 0h3q1.5 0 1.5 1.5v3 M3.5 16v3q0 1.5 1.5 1.5h3m8 0h3q1.5 0 1.5-1.5v-3 M8 9h8v6H8z',
  plus:'M5 12h14M12 5v14', minus:'M5 12h14', down:'M7 10l5 5 5-5',close:'M6 6l12 12M6 18 18 6',
  note:'M6 4h12q3 0 3 3v8q0 3-3 3h-8l-5 3v-3q-2 0-2-3V7q0-3 3-3 M7.5 9h9m-9 4h6',
  flag:'M5 21V4q3-2 7 0t7 0v10q-3 2-7 0t-7 0',
  check:'M20 12v6q0 2-2 2H6q-2 0-2-2V6q0-2 2-2h9 M9 11l3 3 9-9',
  link:'M9.5 14.5l5-5 M8.5 10.5 6 13a4.25 4.25 0 0 0 6 6l2.5-2.5 M15.5 13.5 18 11a4.25 4.25 0 0 0-6-6L9.5 7.5',
  style:'M14 20a8.75 8.75 0 1 1 6.75-10q.5 4-3.5 4H15q-3 0-1.5 2.5 2 3 .5 3.5 M7 10h.5M10 7h.5M15 7.5h.5M17 11h.5',
  edit:'M4 5h16M4 11h10M4 17h6 M13 20l.5-3L20 10.5l2 2-6.5 6.5z',
  sliders:'M4 7h3m4 0h9M4 17h9m4 0h3M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  branch:'M6 8V3M6 16V8 M6 15c0-4 12 0 12-7 M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  image:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M3 17l5-5 4 4 4-5 5 6 M14 8h.1',
  layers:'M3 8l9-5 9 5-9 5zM3 12l9 5 9-5 M3 16l9 5 9-5',
  bolt:'M13 3 5 14h6l-1 7 9-12h-7z',
  list:'M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10',
  expand:'M6 10l6-6 6 6M6 14l6 6 6-6',
  collapse:'M6 4l6 6 6-6M6 20l6-6 6 6',
  eyedropper:'M15 4l5 5m-8-2 5 5m-1-2 5-5-2-2-5 5M13 9l-9 9v3h3l9-9',
  pin:'M8 4h8l-1 6 3 4H6l3-4zM12 14v7',
  redo:'M4 10a8.5 8.5 0 1 1 1.5 7M4 4v6h6',
  keyboard:'M5 5h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M7 9h.1M10 9h.1M13 9h.1M16 9h.1M7 12h.1M10 12h.1M13 12h.1M16 12h.1M9 15h6',
  number:'M10 6h11M10 12h11M10 18h11 M4 4h1v4 M4 15q1-2 2 0l-2 4h3',
  compass:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 8l-2.5 5.5L8 16l2.5-5.5z',
};
export type Glyph=keyof typeof paths;
const svgNS='http://www.w3.org/2000/svg';
export function glyph(host:Element,name:Glyph) {
  const svg=host.ownerDocument.createElementNS(svgNS,'svg');
  svg.setAttribute('class','mw-glyph mw-glyph-'+name);
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('fill','none');
  svg.setAttribute('stroke','currentColor');
  svg.setAttribute('stroke-width','1.8');
  svg.setAttribute('stroke-linecap','round');
  svg.setAttribute('stroke-linejoin','round');
  const path=host.ownerDocument.createElementNS(svgNS,'path');
  path.setAttribute('d',paths[name]);
  svg.append(path);
  host.append(svg);
  return svg;
}

export function illustrate(b:HTMLButtonElement, icon:Glyph, compact=false) {
  const text=b.textContent??'';
  b.replaceChildren();
  glyph(b,icon);
  const label=el('span',b,'mw-label');
  if(text.startsWith('＋ ')) el('span',label,'mw-prefix','＋ ');
  label.append(text.replace(/^＋ /,''));
  b.classList.add('mw-action');
  if(compact) b.classList.add('mw-icon-only');
  b.setAttribute('aria-label',compact?b.title:text);
  return b;
}
export function tool(host:HTMLElement, name:Glyph, text:string, run:()=>unknown, title=text, iconOnly=false){
  return illustrate(button(host,text,run,title),name,iconOnly);
}

export function brand(host:HTMLElement) {
  const mark=el('span',host,'mw-logo');
  const svg=glyph(mark,'map');
  svg.firstElementChild!.setAttribute('d','M6 12h3q3 0 3-3V8q0-2 2-2h4 M9 12q3 0 3 3v1q0 2 2 2h4');
  for(const [x,y] of [[6,12],[18,6],[18,18]]) {
    const dot=host.ownerDocument.createElementNS(svgNS,'circle');
    dot.setAttribute('cx',String(x));dot.setAttribute('cy',String(y));dot.setAttribute('r','2.1');
    dot.setAttribute('fill','currentColor');svg.append(dot);
  }
  el('strong',host,'mw-brand','Chx MindMap');
}

export function picker(host:HTMLElement, control:HTMLSelectElement, icon:Glyph) {
  const field=el('div',host,'mw-picker');
  glyph(field,icon);
  const label=el('span',field,'mw-picker-label');
  label.setAttribute('aria-hidden','true');
  glyph(field,'down');
  field.append(control);
  const sync=()=>{
    label.textContent=control.selectedOptions[0]?.textContent??'';
    control.title=(control.getAttribute('aria-label')??'')+' · '+label.textContent;
  };
  control.addEventListener('change',sync);
  sync();
  return sync;
}

// Keep the native picker and its keyboard handling. Show the actual fill, including transparency.
export function colorPreview(input:HTMLInputElement, title:string, initial:string) {
  const wrap=el('span',input.parentElement!,'mw-color-value');
  const swatch=el('span',wrap,'mw-color-preview');
  const caption=el('span',wrap,'mw-color-caption');
  caption.setAttribute('aria-hidden','true');
  glyph(wrap,'down');
  wrap.append(input);
  input.setAttribute('aria-label',title);
  const sync=(color:string)=>{
    swatch.style.backgroundColor=color;
    const value=color==='transparent'?'透明':/^#[a-f0-9]{6}$/i.test(color)?color.toUpperCase():color;
    caption.textContent=value;
    input.title=value;
  };
  input.addEventListener('input',()=>sync(input.value));
  sync(initial);
}

export const views:[Glyph,string][]=[['map','导图'],['outline','大纲'],['table','表格']];
export function viewSwitch(header:HTMLElement,change:(mode:string)=>void) {
  const group=el('div',header,'mw-views');
  group.setAttribute('role','group');
  group.setAttribute('aria-label','切换视图');
  const items=views.map(([id,title])=>{
    const item=tool(group,id,title,()=>{
      if(item.getAttribute('aria-pressed')!=='true')change(id);
    });
    return item;
  });
  group.addEventListener('keydown',event=>{
    if(event.altKey || event.ctrlKey || event.metaKey || event.isComposing)return;
    if(event.key!=='ArrowRight' && event.key!=='ArrowLeft')return;
    const index=items.findIndex(item=>item===event.target);
    if(index<0)return;
    event.preventDefault();event.stopPropagation();
    const next=items[(index+(event.key==='ArrowRight'?1:-1)+items.length)%items.length];
    next.focus();next.click();
  });
  return (mode:string)=>items.forEach((item,index)=>{
    item.setAttribute('aria-pressed',String(views[index][0]===mode));
  });
}

interface Viewport {
  scale:number;
  fit():void;
  enlarge():void;
  narrow():void;
  setScale(value:number,x:number,y:number):void;
}
export function zoomTools(canvas:HTMLElement,view:Viewport) {
  const bar=el('div',canvas,'mw-zoom');
  bar.setAttribute('role','group');
  bar.setAttribute('aria-label','画布缩放');
  for(const event of ['pointerdown','mousedown','dblclick','wheel','contextmenu']) {
    bar.addEventListener(event,e=>e.stopPropagation());
  }
  tool(bar,'minus','−',()=>view.narrow(),'缩小',true);
  const value=button(bar,'100%',()=>view.setScale(1,canvas.clientWidth/2,canvas.clientHeight/2),'还原到 100%');
  value.classList.add('mw-zoom-value');
  tool(bar,'plus','＋',()=>view.enlarge(),'放大',true).classList.add('mw-zoom-in');
  el('span',bar,'mw-separator');
  tool(bar,'fit','适应',()=>view.fit(),'适应画布',true);
  const sync=()=>{
    const percent=Math.round(view.scale*100)+'%';
    if(value.textContent===percent && value.hasAttribute('aria-label'))return;
    value.textContent=percent;
    value.setAttribute('aria-label','当前缩放 '+percent+'，还原到 100%');
  };
  sync();
  return sync;
}

export const irisTheme = {
  lineStyle:'curve', lineWidth:2, lineColor:'#a49bdd', rootLineStartPositionKeepSameInCurve:true,
  root:{fillColor:'#6953ce',color:'#ffffff',fontSize:23,fontWeight:'bold',borderRadius:14,paddingX:22,paddingY:14},
  second:{fillColor:'#ede9ff',borderWidth:0,color:'#42357b',fontSize:17,fontWeight:'bold',borderRadius:10,
    paddingX:16,paddingY:10,marginX:74,marginY:34},
  node:{fillColor:'transparent',fontSize:15,color:'#34394d',paddingX:12,paddingY:6,marginX:54,marginY:12},
};
