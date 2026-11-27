import {el,button} from './ui';
import type {BoardEdit} from './board-history';
export interface FreeTree {id:string;x:number;y:number;width:number;height:number;map:any}
interface BoardOptions {getTrees:()=>FreeTree[];record:(edit:BoardEdit)=>void;onChange:()=>void;readonly:()=>boolean;createEditor:(host:HTMLElement,map:any,onChange:(map:any)=>void)=>{destroy():void;flush():void;isEditingText():boolean;setReadonly(value:boolean):void;engine:any}}
/** Independent trees share the native document but keep their own layout and edit history. */
export class FreeTreeBoard {
 private children:Array<{destroy():void;flush():void;isEditingText():boolean;setReadonly(value:boolean):void}>=[];private elements:HTMLElement[]=[];
 constructor(private host:HTMLElement,private options:BoardOptions){}
 private editMembership(tree:FreeTree, index:number, add:boolean) {
   const apply = (present:boolean) => {
     this.flush();
     const trees = this.options.getTrees();
     const current = trees.findIndex(item=>item.id===tree.id);
     if (present && current < 0) trees.splice(Math.min(index,trees.length),0,tree);
     else if (!present && current >= 0) [tree] = trees.splice(current,1);
     else return;
     this.render();
     this.options.onChange();
   };
   apply(add);
   this.options.record({undo:()=>apply(!add), redo:()=>apply(add)});
 }
 add(map:any) {
   if(this.options.readonly()) return;
   const count=this.options.getTrees().length;
   if(count>=16) throw new Error('每张导图最多 16 棵自由树');
   this.editMembership({id:crypto.randomUUID(),x:30+count*16,y:30+count*16,width:580,height:440,map},count,true);
 }
 render(){this.clear();for(const tree of this.options.getTrees().slice(0,16)){
   if(!tree?.map?.root)continue;const card=el('div',this.host,'mw-free-tree');this.elements.push(card);const clamp=(v:number,min:number,max:number)=>Number.isFinite(v)?Math.min(max,Math.max(min,v)):min;
   card.style.left=`${clamp(tree.x,0,4000)}px`;card.style.top=`${clamp(tree.y,0,4000)}px`;card.style.width=`${clamp(tree.width,340,1200)}px`;card.style.height=`${clamp(tree.height,280,1000)}px`;
   const bar=el('div',card,'mw-free-title');el('strong',bar,'','自由树 · 拖动标题移动');button(bar,'收起',()=>card.classList.toggle('mw-free-collapsed'));const remove=button(bar,'移除',()=>{
     if(this.options.readonly())return;
     const index=this.options.getTrees().findIndex(item=>item.id===tree.id);
     if(index>=0)this.editMembership(tree,index,false);
   });
   remove.classList.add('mw-free-remove');
   remove.disabled=this.options.readonly();
   const content=el('div',card,'mw-free-content');const child=this.options.createEditor(content,tree.map,map=>{if(this.options.readonly())return;const current=this.options.getTrees().find(item=>item.id===tree.id);if(current){current.map=map;this.options.onChange();}});this.children.push(child);
   for(const name of ['pointerdown','mousedown','wheel','contextmenu'])card.addEventListener(name,e=>e.stopPropagation());
   bar.onpointerdown=e=>{if(this.options.readonly()||(e.target as HTMLElement).closest('button'))return;e.preventDefault();const x=e.clientX,y=e.clientY,ox=parseFloat(card.style.left),oy=parseFloat(card.style.top);bar.setPointerCapture(e.pointerId);bar.onpointermove=p=>{if(this.options.readonly())return;tree.x=clamp(ox+p.clientX-x,0,4000);tree.y=clamp(oy+p.clientY-y,0,4000);card.style.left=`${tree.x}px`;card.style.top=`${tree.y}px`;};bar.onpointerup=()=>{bar.onpointermove=null;this.options.onChange();};};
   const grip=el('div',card,'mw-free-resizer','◢');grip.hidden=this.options.readonly();grip.onpointerdown=e=>{if(this.options.readonly())return;e.preventDefault();e.stopPropagation();const x=e.clientX,y=e.clientY,w=card.offsetWidth,h=card.offsetHeight;grip.setPointerCapture(e.pointerId);grip.onpointermove=p=>{if(this.options.readonly())return;tree.width=clamp(w+p.clientX-x,340,1200);tree.height=clamp(h+p.clientY-y,280,1000);card.style.width=`${tree.width}px`;card.style.height=`${tree.height}px`;};grip.onpointerup=()=>{grip.onpointermove=null;this.options.onChange();};};
 }}
 private clear(){for(const child of this.children)child.destroy();this.children=[];for(const element of this.elements)element.remove();this.elements=[];}
 setReadonly(value:boolean) {
   for(const child of this.children)child.setReadonly(value);
   for(const card of this.elements) {
     const remove=card.querySelector<HTMLButtonElement>('.mw-free-remove');
     if(remove)remove.disabled=value;
     const grip=card.querySelector<HTMLElement>('.mw-free-resizer');
     if(grip)grip.hidden=value;
   }
 }
 isEditingText(){return this.children.some(child=>child.isEditingText());}
 flush(){for(const child of this.children)child.flush();}
 destroy(){this.clear();}
}
