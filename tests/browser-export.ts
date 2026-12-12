import {MapEditor} from '../src/editor';
import {createDocument} from '../src/model';
import {PDFDocument} from 'pdf-lib';

const delay = () => new Promise<void>(resolve => setTimeout(resolve, 150));
function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }

// Inspect the real file passed to the browser without leaving downloads behind.
async function captureExport(run: () => Promise<void>) {
  let capture: Promise<{name: string; blob: Blob}> | undefined;
  const intercept = (event: MouseEvent) => {
    if (!(event.target instanceof HTMLAnchorElement) || !event.target.download) return;
    event.preventDefault();
    const name = event.target.download;
    capture = fetch(event.target.href).then(async response => ({name, blob:await response.blob()}));
  };
  document.addEventListener('click', intercept, true);
  try {
    await run();
    check(capture, '导出没有生成文件');
    return await capture;
  } finally { document.removeEventListener('click', intercept, true); }
}

async function checkImage(blob: Blob) {
  const image = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const pixels = new Uint32Array(ctx.getImageData(0, 0, image.width, image.height).data.buffer);
    check(pixels.some(pixel => pixel !== pixels[0]), '导出图片只有背景');
  } finally { image.close(); }
}

export async function verifyExports() {
  const checks: string[] = [];
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;background:white;z-index:2300';
  document.body.append(host);
  const source = createDocument('整图标题');
  source.map.root.children = [
    {data:{uid:'plan',text:'计划'},children:[{data:{uid:'goal',text:'目标'}}]},
    {data:{uid:'other',text:'其他分支',note:'其他备注',hyperlink:'https://example.invalid/private'}},
  ];
  const editor = new MapEditor(host,source,{onChange:()=>{}, onSave:async()=>{}});
  try {
    await delay();
    const mode = editor.root.querySelector<HTMLSelectElement>('select[aria-label="视图"]')!;
    const choose = (value: string) => { mode.value=value; mode.dispatchEvent(new Event('change')); };
    for (const value of ['outline', 'table']) {
      choose(value);
      const title = editor.outline.querySelector<HTMLInputElement>('[data-uid="plan"] input:not([type=checkbox])')!;
      title.focus();
      title.value = '计划' + value;
      title.dispatchEvent(new Event('input',{bubbles:true}));
      const png = await editor.png();
      await checkImage(new Blob([new Uint8Array(png).buffer],{type:'image/png'}));
      const jpg = await captureExport(()=>editor.export('jpg'));
      check(jpg.blob.type==='image/jpeg', 'JPEG 导出类型错误');
      await checkImage(jpg.blob);
      const pdf = await captureExport(()=>editor.export('pdf'));
      const page = (await PDFDocument.load(await pdf.blob.arrayBuffer())).getPage(0);
      check(page.getWidth()>120 && page.node.Annots()?.size()===1, 'PDF 缺少画面或链接');
      const svg = new DOMParser().parseFromString(await editor.svg(),'image/svg+xml');
      check(Number.parseFloat(svg.documentElement.getAttribute('width') || '') > 60
        && svg.documentElement.textContent?.includes('计划'+value), '导出边界或最新标题错误');
      check(mode.value===value && editor.canvas.hidden && !editor.outline.hidden, '导出改变了当前视图');
      checks.push(value+' 导出实际图片、最新标题与原视图');
    }
    choose('map');
    await delay();
    const node = editor.engine.renderer.findNodeByUid('plan');
    editor.engine.emit('node_contextmenu',new MouseEvent('contextmenu'),node);
    const focus = Array.from(editor.root.querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find(item=>item.textContent==='聚焦分支')!;
    focus.click();
    await delay();
    editor.exportDialog();
    const box = editor.root.querySelector<HTMLElement>('[role=dialog]')!;
    const format = box.querySelector('select')!;
    const branch = box.querySelector<HTMLInputElement>('input[value=branch]')!;
    const full = box.querySelector<HTMLInputElement>('input[value=full]')!;
    check(branch.checked && !full.checked && !full.disabled, '聚焦应默认导出当前分支');
    const change = (value: string) => { format.value=value; format.dispatchEvent(new Event('change')); };
    change('json');
    check(full.checked && branch.disabled,'备份应明确选择完整文档');
    change('md');
    check(branch.checked && !full.checked, '从备份切回分享模式时范围错误');
    change('svg');
    full.click();
    const original = JSON.stringify(editor.getDocument());
    const complete = await captureExport(async()=>{
      const submit = Array.from(box.querySelectorAll('button')).find(button=>button.textContent==='导出')!;
      submit.click();
      for (let i=0; i<40 && box.isConnected; i++) await delay();
    });
    const completeText = await complete.blob.text();
    check(complete.name==='整图标题.svg' && completeText.includes('其他分支') && completeText.includes('目标'), '手动选择整张导图时漏掉节点');
    check(!editor.engine.renderer.findNodeByUid('other'), '导出整图改变了聚焦状态');
    const pdf = await captureExport(()=>editor.export('pdf'));
    const page = (await PDFDocument.load(await pdf.blob.arrayBuffer())).getPage(0);
    check(!page.node.Annots()?.size(), '分支 PDF 泄漏其他节点的链接');
    for (const kind of ['md','svg','html','opml','smm']) {
      const file = await captureExport(()=>editor.export(kind));
      const text = await file.blob.text();
      check(file.name.startsWith('计划table.') && text.includes('目标') && !/整图标题|其他分支|其他备注|private/.test(text), kind+' 聚焦导出范围错误');
    }
    const backup = await captureExport(()=>editor.export('chxmap'));
    check((await backup.blob.text()).includes('其他分支'),'完整备份漏掉未聚焦的节点');
    check(JSON.stringify(editor.getDocument())===original && !document.querySelector('.mw-export-stage'), '导出改变原文或残留临时编辑器');
    checks.push('聚焦分支默认范围、下载文件、完整备份与隔离');
    return checks;
  } finally { editor.destroy(); host.remove(); }
}
