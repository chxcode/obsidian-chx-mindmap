import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import LZString from 'lz-string';
import { createDocument, parseDocument, serializeDocument, type MapNode } from '../src/model';
import { importFile, exportFile } from '../src/formats';

const bytes = (text: string) => new TextEncoder().encode(text);
const labels = (node: any): unknown => [node.data.text, ...(node.children ?? []).map(labels)];
const sample = () => parseDocument(JSON.stringify({root:{data:{text:'计划 🐈',uid:'r'},children:[{data:{text:'学习 & <练习>',note:'笔记\n第二行',hyperlink:'https://example.com/?a=1&b=2'},children:[{data:{text:'完成'},children:[]}]}]},layout:'mindMap',theme:{template:'default',config:{}},custom:{future:true}}));

test('native serialization preserves unknown fields and Unicode without mutating input', () => {
  const original = '{"schemaVersion":1,"map":{"root":{"data":{"text":"猫 🐈","uid":"abc","future":{"alpha":[1,true]}},"children":[]},"layout":"logicalStructure","futureMap":{"foo":"bar"}},"futureEnvelope":{"x":1}}';
  assert.deepEqual(JSON.parse(serializeDocument(parseDocument(original))), JSON.parse(original));
  assert.equal(createDocument('新主题').map.root.data.text, '新主题');
});

test('public chxmap files round-trip and private legacy maps remain importable', async () => {
  const doc = sample();
  doc.map.mwFreeTrees = [{
    id: 'separate', x: 30, y: 48, width: 480, height: 320,
    map: createDocument('独立主题').map,
  }];
  doc.map.root.data.mwCallout = '请复核预算';
  const output = await exportFile('chxmap', doc);
  assert.equal(output.extension, 'chxmap');
  for (const filename of ['example.chxmap', 'private-legacy.mindweave']) {
    assert.deepEqual(await importFile(filename, bytes(String(output.data))), doc);
  }
});

test('malformed models reject rather than silently becoming a new map', () => {
  for (const value of ['{}','null','[]','{"schemaVersion":2,"map":{}}','{"root":{"data":{"text":42}}}','{"root":{"data":{"text":"x"},"children":{}}}','{"root":{"data":{"text":"x","__proto__":{}}}}']) assert.throws(() => parseDocument(value));
  const cyclic = createDocument(); cyclic.map.root.children.push(cyclic.map.root);
  assert.throws(() => serializeDocument(cyclic));
});

test('rejects deeply nested and excessive node imports', () => {
  let node:any = {data:{text:'leaf'},children:[]};
  for(let i=0;i<150;i++) node = {data:{text:'branch'},children:[node]};
  assert.throws(() => parseDocument(JSON.stringify({root:node})), /depth|层级/i);
  assert.throws(() => parseDocument(JSON.stringify({root:{data:{text:'root'},children:Array.from({length:20001},()=>({data:{text:'x'}}))}})), /node|节点/i);
});

test('imports public SMM JSON and compressed smm.md code fences', async () => {
  const raw=JSON.stringify(sample().map);
  assert.deepEqual(labels((await importFile('example.smm',bytes(raw))).map.root), ['计划 🐈',['学习 & <练习>',['完成']]]);
  const compressed=LZString.compressToBase64(raw);
  const doc=await importFile('example.smm.md',bytes('---\nmindmap-plugin: basic\n---\n```smm\n'+compressed+'\n```'));
  assert.equal(doc.map.custom.future,true);
  await assert.rejects(importFile('broken.smm.md',bytes('```smm\nnot-valid-compression\n```')));
});

test('Markdown headings and indented list outline preserve tree structure', async () => {
  const doc=await importFile('outline.md',bytes('# 旅行\n\n## 日程\n- 交通\n  - 火车\n- 酒店\n## 行李\n'));
  assert.deepEqual(labels(doc.map.root), ['旅行',['日程',['交通',['火车']],['酒店']],['行李']]);
  const out=await exportFile('md',sample());
  const reread=await importFile('roundtrip.md',bytes(String(out.data)));
  assert.deepEqual(labels(reread.map.root), labels(sample().map.root));
});

test('plain text indentation preserves Unicode hierarchy', async () => {
  assert.deepEqual(labels((await importFile('outline.txt',bytes('项目\n  研发\n    实现\n  验证'))).map.root), ['项目',['研发',['实现']],['验证']]);
});

test('FreeMind and OPML roundtrip escaped XML labels, links, notes', async () => {
  for(const format of ['mm','opml']) {
    const output=await exportFile(format,sample());
    assert.ok(String(output.data).includes('&amp;'));
    const document=await importFile('map.'+format,bytes(String(output.data)));
    assert.deepEqual(labels(document.map.root),labels(sample().map.root));
    assert.equal(document.map.root.children[0].data.hyperlink,'https://example.com/?a=1&b=2');
  }
  await assert.rejects(importFile('evil.mm',bytes('<!DOCTYPE map [<!ENTITY x SYSTEM "file:///etc/passwd">]><map><node TEXT="&x;"/></map>')));
  await assert.rejects(importFile('bad.mm',bytes('<map><node TEXT="x"></map>')));
});

test('XMind modern archive and legacy XML import have compatible trees', async () => {
  const exported=await exportFile('xmind',sample());
  const modern=await importFile('map.xmind',exported.data as Uint8Array);
  assert.deepEqual(labels(modern.map.root),labels(sample().map.root));
  const zip=new JSZip();zip.file('content.xml','<?xml version="1.0"?><xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0"><sheet id="s"><title>Sheet</title><topic id="r"><title>旧格式</title><children><topics type="attached"><topic id="c"><title>子节点</title></topic></topics></children></topic></sheet></xmap-content>');
  const legacy=await importFile('old.xmind',await zip.generateAsync({type:'uint8array'}));
  assert.deepEqual(labels(legacy.map.root),['旧格式',['子节点']]);
});

test('compressed archive bombs and malformed archives are rejected', async () => {
  await assert.rejects(importFile('bad.xmind',bytes('not a zip')));
  const bomb=new JSZip();bomb.file('content.json',' '.repeat(17*1024*1024));
  await assert.rejects(importFile('bomb.xmind',await bomb.generateAsync({type:'uint8array',compression:'DEFLATE'})),/limit|large|大小|超限|限制/i);
  const bad=new JSZip();bad.file('content.json','[{"rootTopic":{"title":99}}]');
  await assert.rejects(importFile('bad.xmind',await bad.generateAsync({type:'uint8array'})));
});

test('spreadsheet outline uses explicit depth and preserves text without formulas', async () => {
  const document=sample();document.map.root.children[0].data.text='=HYPERLINK("https://example.com")';
  const exported=await exportFile('xlsx',document);
  const reread=await importFile('outline.xlsx',exported.data as Uint8Array);
  assert.deepEqual(labels(reread.map.root),labels(document.map.root));
});

test('HTML and Mermaid export cannot turn labels into active markup or statements', async () => {
  const document=createDocument('</script><img src=x onerror=alert(1)>"\nend');
  const html=String((await exportFile('html',document)).data);
  assert.ok(!html.includes('<img src=x'));assert.ok(html.includes('&lt;img'));
  const mermaid=String((await exportFile('mermaid',document)).data);
  assert.ok(!mermaid.includes('</script>'));assert.ok(!mermaid.includes('\nend'));
});

test('DOCX export is a real OpenXML document with escaped text', async () => {
  const file=await exportFile('docx',sample());
  assert.equal(file.extension,'docx');
  const zip=await JSZip.loadAsync(file.data);
  const xml=await zip.file('word/document.xml')!.async('string');
  assert.ok(xml.includes('计划'));assert.ok(xml.includes('&lt;练习&gt;'));
});

test('unsupported formats and oversized input fail with actionable errors', async () => {
  await assert.rejects(importFile('picture.png',bytes('x')),/支持|unsupported/i);
  await assert.rejects(exportFile('unknown',sample()),/支持|unsupported/i);
  await assert.rejects(importFile('huge.json',new Uint8Array(17*1024*1024)),/limit|large|大小|超限|限制/i);
});

test('smm.md prefers the metadata fence over preview or unrelated JSON', async () => {
  const wrong=JSON.stringify(createDocument('preview'));
  const encoded=LZString.compressToBase64(JSON.stringify(sample().map));
  const text='```json\n'+wrong+'\n```\n# metadata\n```metadata\n'+encoded+'\n```\n# svgdata\n```svgData\ninvalid-image-data\n```';
  assert.equal((await importFile('legacy.smm.md',bytes(text))).map.root.data.text,'计划 🐈');
  const exported=String((await exportFile('smm.md',sample())).data);
  assert.match(exported, /```metadata\n/);
  assert.deepEqual(labels((await importFile('again.smm.md',bytes(exported))).map.root),labels(sample().map.root));
});

test('spreadsheet malformed duplicate cell addresses cannot silently replace a label', async () => {
  const zip=new JSZip();
  zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>');
  zip.file('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>original</t></is></c><c r="A1" t="inlineStr"><is><t>replacement</t></is></c></row></sheetData></worksheet>');
  await assert.rejects(importFile('ambiguous.xlsx',await zip.generateAsync({type:'uint8array'})),/重复|duplicate/i);
});

test('compressed SMM expansion is bounded before JSON parsing', async () => {
  // Precomputed lz-string fixture: 17 MiB of spaces; keeps the regression test fast.
  const encoded="AQ18ZXTt/DFOS1b0c17Pd/wYUcSaWeRZVdTbXfQ408y62+x519z73/wMFDhI0WPETJU6TNlz5CxUuUrVa9Rs1btO3Xv0HDR4ydNnzFy1es3bd+w8dPnL12/cfPX7z99//AYFBwSGhYeERkVHRMbFx8QmJSckpqWnpGZlZ2Tm5efkFhUXFJaVl5RWVVdU1tXX1DY1NzS2tbe0dnV3dPb19/QODQ8Mjo2PjE5NT0zOzc/MLi0vLK6tr6xubW9s7u3v7B4dHxyenZ+cXl1fXN7d39w+PT88vr2/vH59f3z+/f/8AwFA4Eg0Fg8EQyFQ6Ew2Fw+EIxFI5Eo1Fo9EYzFY7E43F4/EEwlE4kk0lk8kUylU6k02l0+kMxlM5ks1ls9kczlc7k83l8/kCwVC4Ui0Vi8USyVS6Uy2Vy+UKxVK5Uq1Vq9UazVa7U63V6/UGw1G40m01m80Wy1W602212+0Ox1O50u11u90ez1e70+31+/0BwNB4Mh0Nh8MRyNR6Mx2Nx+MJxNJ5Mp1Np9MZzNZ7M53N5/MFwtF4sl0tl8sVytV6s12t1+sNxtN5st1tt9sdztd7s93t9/sDwdD4cj0dj8cTydT6cz2dz+cLxdL5cr1dr9cbzdb7c73d7/cHw9H48n09n88Xy9X683293+8Px9P58v19v98fz9f78/39//8AYBQHASBoFgeBEGQVB0EwbBcHwQhiFIchKGoWh6EYZhWHYThuF4fhBGEURxEkaRZHkRRlFUdRNG0XR9EMYxTHMSxrFsexHGcVx3E8bxfH8QJglCcJImiWJ4kSZJUnSTJslyfJCmKUpykqapanqRpmladpOm6Xp+kGYZRnGSZplmeZFmWVZ1k2bZdn2Q5jlOc5LmuW57keZ5XneT5vl+f5AWBUFwUhaFYXhRFkVRdFMWxXF8UJYlSXJSlqVpelGWZVl2U5bleX5QVhVFcVJWlWV5UVZVVXVTVtV1fVDWNU1zUta1bXtR1nVdd1PW9X1/UDYNQ3DSNo1jeNE2TVN00zbNc3zQti1LctK2rWt60bZtW3bTtu17ftB2HUdx0nadZ3nRdl1XddN23Xd90PY9T3PS9r1ve9H2fV930/b9f3/QDgNA8DIOg2D4MQ5DUPQzDsNw/DCOI0jyMo6jaPoxjmNY9jOO43j+ME4TRPEyTpNk+TFOU1T1M07TdP0wzjNM8zLOs2z7Mc5zXPczzvN8/zAuC0Lwsi6LYvixLktS9LMuy3L8sK4rSvKyrqtq+rGua1r2s67rev6wbhtG8bJum2b5sW5bVvWzbtt2/bDuO07zsu67bvux7nte97Pu+37/sB4HQfByHodh+HEeR1H0cx7HcfxwnidJ8nKep2n6cZ5nWfZznud5/nBeF0Xxcl6XZflxXldV9XNe13X9cN43TfNy3rdt+3Hed133c973ff9wPg9D8PI+j2P48T5PU/TzPs9z/PC+L0vy8r6va/rxvm9b9vO+73v+8H4fR/Hyfp9n+fF+X1f1837fd/3w/j9P8/L+v2/78f5/X/fz/v9///ADAFAOASA0BYDwEQMgVA6BMDYFwPgQgxBSDkEoNQWg9BGDMFYOwTg3BeD8EEMIUQ4hJDSFkPIRQyhVDqE0NoXQ+hDDGFMOYSw1hbD2EcM4Vw7hPDeF8P4QIwRQjhEiNEWI8REjJFSOkTI2Rcj5EKMUUo5RKjVFqPURozRWjtE6N0Xo/RBjDFGOMSY0xZjzEWMsVY6xNjbF2PsQ4xxTjnEuNcW49xHjPFeO8T43xfj/EBMCUE4JITQlhPCREyJUTokxNiXE+JCTElJOSSk1JaT0kZMyVk7JOTcl5PyQUwpRTiklNKWU8pFTKlVOqTU2pdT6kNMaU05pLTWltPaR0zpXTuk9N6X0/pAzBlDOGSM0ZYzxkTMmVM6ZMzZlzPmQsxZSzlkrNWWs9ZGzNlbO2Ts3Zez9kHMOUc45JzTlnPORcy5Vzrk3NuXc+5DzHlPOeS815bz3kfM+V875Pzfl/P+QCwFQLgUgtBWC8FELIVQuhTC2FcL4UIsRUi5FKLUVovRRizFWLsU4txXi/FBLCVEuJSS0lZLyUUspVS6lNLaV0vpQyxlTLmUstZWy9lHLOVcu5Ty3lfL+UCsFUK4VIrRVivFRKyVUrpUytlXK+VCrFVKuVSq1Var1Uas1Vq7VOrdV6v1Qaw1RrjUmtNWa81FrLVWutTa21dr7UOsdU651LrXVuvdR6z1XrvU+t9X6/1AbA1BuDSG0NYbw0RsjVG6NMbY1xvjQmxNSbk0ptTWm9NGbM1ZuzTm3Neb80FsLUW4tJbS1lvLRWytVbq01trXW+tDbG1NubS21tbb20ds7V27tPbe19v7QOwdQ7h0jtHWO8dE7J1TunTO2dc750LsXUu5dK7V1rvXRuzdW7t07t3Xu/dB7D1HuPSe09Z7z0XsvVe69N7b13vvQ+x9T7n0vtfW+99H7P1fu/T+39f7/0AcA0B4DIHQNgfAxByDUHoMwdg3B+DCHENIeQyh1DaH0MYcw1h7DOHcN4fwwRwjRHiMkdI2R8jFHKNUeozR2jdH6MMcY0x5jLHWNsfYxxzjXHuM8d43x/jAnBNCeEyJ0TYnxMSck1J6TMnZNyfkwpxTSnlMqdU2p9TGnNNae0zp3Ten9MGcM0Z4zJnTNmfMxZyzVnrM2ds3Z+zDnHNOecy51zbn3Mec8157zPnfN+f8wFwLQXgshdC2F8LEXItReizF2LcX4sJcS0l5LKXUtpfSxlzLWXss5dy3l/LBXCtFeKyV0rZXysVcq1V6rNXat1fqw1xrTXmstda219rHXOtde6z13rfX+sDcG0N4bI3RtjfGxNybU3pszdm3N+bC3FtLeWyt1ba31sbc21t7bO3dt7f2wdw7R3jsndO2d87F3LtXeuzd27d37sPce0957L3Xtvfex9z7X3vs/d+39/7APAdA+ByD0HYPwcQ8h1D6HMPYdw/hwjxHSPkco9R2j9HGPMdY+xzj3HeP8cE8J0T4nJPSdk/JxTynVPqc09p3T+nDPGdM+Zyz1nbP2cc851z7nPPed8/5wLwXQvhci9F2L8XEvJdS+lzL2Xcv5cK8V0r5XKvVdq/VxrzXWvtc6913r/XBvDdG+Nyb03ZvzcW8t1b63Nvbd2/tw7x3Tvncu9d2793HvPde+9z733fv/cB8D0H4PIfQ9h/DxHyPUfo8x9j3H+PCfE9J+Tyn1Paf08Z8z1n7POfc95/zwXwvRfi8l9L2X8vFfK9V+rzX2vdf68N8b035vLfW9t/bx3zvXfu899733/vA/B9D+HyP0fY/x8T8n1P6fM/Z9z/nwvxfS/l8r9X2v9fG/N9b+3zv3fe/98H8P0f4/J/T9n/Pxfy/V/r839v3f+/D/H9P+fy/1/b/38f8/1/7/P/f9///wAYAUAcASAaAWAeARAZAVAdATAbAXAfAQgYgUgcgSgagWgegRgZgVgdgTgbgXgfgQQYQUQcQSQaQWQeQRQZQVQdQTQbQXQfQQwYwUwcwSwawWwewRwZwVwdwTwbwXwfwQIYIUIcISIaIWIeIRIZIVIdITIbIXIfIQoYoUocoSoaoWoeoRoZoVodoToboXofoQYYYUYcYSYaYWYeYRYZYVYdYTYbYXYfYQ4Y4U4c4S4a4W4e4R4Z4V4d4T4b4X4f4QEYEUEcESEaEWEeEREZEVEdETEbEXEfEQkYkUkckSkakWkekRkZkVkdkTkbkXkfkQUYUUUcUSUaUWUeURUZUVUdUTUbUXUfUQ0Y0U0c0S0a0W0e0R0Z0V0d0T0b0X0f0QMYMUMcMSMaMWMeMRMZMVMdMTMbMXMfMQsYsUscsSsasWsesRsZsVsdsTsbsXsfsQcYcUcccScacWcecRcZcVcdcTcbcXcfcQ8Y8U8c8S8a8W8e8R8Z8V8d8T8b8X8f8QCYCUCcCSCaCWCeCRCZCVCdCTCbCXCfCQiYiUiciSiaiWieiRiZiVidiTibiXifiQSYSUScSSSaSWSeSRSZSVSdSTSbSXSfSQyYyUycySyayWyeyRyZyVydyTybyXyfyQKYKUKcKSKaKWKeKRKZKVKdKTKbKXKfKQqYqUqcqSqaqWqeqRqZqVqdqTqbqXqfqQaYaUacaSaaaWaeaRaZaVadaTabaXafaQ6Y6U6c6S6a6W6e6R6Z6V6d6T6b6X6f6QGYGUGcGSGaGWGeGRGZGVGdGTGbGXGfGQmYmUmcmSmamWmemRmZmVmdmTmbmXmfmQWYWUWcWSWaWWWeWRWZWVWdWTWbWXWfWQ2Y2U2c2S2a2W2e2R2Z2V2d2T2b2X2f2QOYOUOcOSOaOWOeOROZOVOdOTObOXOfOQuYuUucuSuauWueuRuZuVuduTubuXufuQeYeUeceSeaeWeeeReZeVedeTebeXefeQ+Y+U+c+S+a+W+e+R+Z+V+d+T+b+X+f+QBYBUBcBSBaBWBeBRBZBVBdBTBbBXBfBQhYhUhchShahWhehRhZhVhdhThbhXhfhQRYRURcRSRaRWReRRRZRVRdRTRbRXRfRQxYxUxcxSxaxWxexRxZxVxdxTxbxXxfxQJYJUJcJSJaJWJeJRJZJVJdJTJbJXJfJQpYpUpcpSpapWpepRpZpVpdpTpbpXpfpQZYZUZcZSZaZWZeZRZZZVZdZTZbZXZfZQ5Y5U5c5S5a5W5e5R5Z5V5d5T5b5X5f5QFYFUFcFSFaFWFeFRFZFVFdFTFbFXFfFQlYlUlclSlalWlelRlZlVldlTlblXlflQVYVUVcVSVaVWVeVRVZVVVdVTVbVXVfVQ1Y1U1c1S1a1W1e1R1Z1V1d1T1b1X1f1QNYNUNcNSNaNWNeNRNZNVNdNTNbNXNfNQtYtUtctStatWtetRtZtVtdtTtbtXtftQdYdUdcdSdadWdedRdZdVdddTdbdXdfdQ9Y9U9c9S9a9W9e9R9Z9V9d9T9b9X9f9QDYDUDcDSDaDWDeDRDZDVDdDTDbDXDfDQjYjUjcjSjajWjejRjZjVjdjTjbjXjfjQTYTUTcTSTaTWTeTRTZTVTdTTTbTXTfTQzYzUzczSzazWzezRzZzVzdzTzbzXzfzQLYLULcLSLaLWLeLRLZLVLdLTLbLXLfLQrYrUrcrSrarWrerRrZrVrdrTrbrXrfrQbYbUbcbSbabWbebRbZbVbdbTbbbXbfbQ7Y7U7c7S7a7W7e7R7Z7V7d7T7b7X7f7QHYHUHcHSHaHWHeHRHZHVHdHTHbHXHfHQnYnUncnSnanWnenRnZnVndnTnbnXnfnQXYXUXcXSXaXWXeXRXZXVXdXTXbXXXfXQ3Y3U3c3S3a3W3e3R3Z3V3d3T3b3X3f3QPYPUPcPSPaPWPePRPZPVPdPTPbPXPfPQvYvUvcvSvavWvevRvZvVvdvTvbvXvfvQfYfUfcfSfafWfefRfZfVfdfTfbfXfffQ/Y/U/c/S/a/W/e/R/Z/V/d/T/b/X/f/QA4A0A8AyA6A2A+AxA5A1A9AzA7A3A/Awg4g0g8gyg6g2g+gxg5g1g9gzg7g3g/gwQ4Q0Q8QyQ6Q2Q+QxQ5Q1Q9QzQ7Q3Q/Qww4w0w8wyw6w2w+wxw5w1w9wzw7w3w/wwI4I0I8IyI6I2I+IxI5I1I9IzI7I3I/Iwo4o0o8oyo6o2o+oxo5o1o9ozo7o3o/owY4Y0Y8YyY6Y2Y+YxY5Y1Y9YzY7Y3Y/Yw4440484y46424+4x4541494z47434/4wE4E0E8EyE6E2E+ExE5E1E9EzE7E3E/Ewk4k0k8kyk6k2k+kxk5k1k9kzk7k3k/kwU4U0U8UyU6U2U+UxU5U1U9UzU7U3U/Uw0400080y06020+0x0501090z07030/0wM4M0M8MyM6M2M+MxM5M1M9MzM7M3M/Mws4s0s8sys6s2s+sxs5s1s9szs7s3s/swc4c0c8cyc6c2c+cxc5c1c9czc7c3c/cw8480888y86828+8x8581898z87838/8wC4C0C8CyC6C2C+CxC5C1C9CzC7C3C/Cwi4i0i8iyi6i2i+ixi5i1i9izi7i3i/iwS4S0S8SyS6S2S+SxS5S1S9SzS7S3S/Swy4y0y8yyy6y2y+yxy5y1y9yzy7y3y/ywK4K0K8KyK6K2K+KxK5K1K9KzK7K3K/Kwq4q0q8qyq6q2q+qxq5q1q9qzq7q3q/qwa4a0a8aya6a2a+axa5a1a9aza7a3a/aw6460686y66626+6x6561696z67636/6wG4G0G8GyG6G2G+GxG5G1G9GzG7G3G/Gwm4m0m8mym6m2m+mxm5m1m9mzm7m3m/mwW4W0W8WyW6W2W+WxW5W1W9WzW7W3W/Ww2420282y26222+2x2521292z27232/2wO4O0O8OyO6O2O+OxO5O1O9OzO7O3O/Owu4u0u8uyu6u2u+uxu5u1u9uzu7u3u/uwe4e0e8eye6e2e+exe5e1e9eze7e3e/ew+4+0+8+y+6+2+++x+5+1+9+z+7+3+/+wB4B0B8ByB6B2B+BxB5B1B9BzB7B3B/Bwh4h0h8hyh6h2h+hxh5h1h9hzh7h3h/hwR4R0R8RyR6R2R+RxR5R1R9RzR7R3R/Rwx4x0x8xyx6x2x+xxx5x1x9xzx7x3x/xwJ4J0J8JyJ6J2J+JxJ5J1J9JzJ7J3J/Jwp4p0p8pyp6p2p+pxp5p1p9pzp7p3p/pwZ4Z0Z8ZyZ6Z2Z+ZxZ5Z1Z9ZzZ7Z3Z/Zw5450585y56525+5x5551595z57535/5wF4F0F8FyF6F2F+FxF5F1F9FzF7F3F/Fwl4l0l8lyl6l2l+lxl5l1l9lzl7l3l/lwV4V0V8VyV6V2V+VxV5V1V9VzV7V3V/Vw1410181y16121+1x1511191z17131/1wN4N0N8NyN6N2N+NxN5N1N9NzN7N3N/Nwt4t0t8tyt6t2t+txt5t1t9tzt7t3t/twd4d0d8dyd6d2d+dxd5d1d9dzd7d3d/dw9490989y96929+9x9591999z97939/9wD4D0D8DyD6D2D+DxD5D1D9DzD7D3D/Dwj4j0j8jyj6j2j+jxj5j1j9jzj7j3j/jwT4T0T8TyT6T2T+TxT5T1T9TzT7T3T/Twz4z0z8zyz6z2z+zxz5z1z9zzz7z3z/zwL4L0L8LyL6L2L+LxL5L1L9LzL7L3L/Lwr4r0r8ryr6r2r+rxr5r1r9rzr7r3r/rwb4b0b8byb6b2b+bxb5b1b9bzb7b3b/bw7470787y76727+7x7571797z77737/7wH4H0H8HyH6H2H+HxH5H1H9HzH7H3H/Hwn4n0n8nyn6n2n+nxn5n1n9nzn7n3n/nwX4X0X8XyX6X2X+XxX5X1X9XzX7X3X/Xw3430383y36323+3x3531393z37333/3wP4P0P8PyP6P2P+PxP5P1P9PzP7P3P/Pwv4v0v8vyv6v2v+vxv5v1v9vzv7v3v/vwf4f0f8fyf6f2f+fxf5f1f9fzf7f3f/fw/4/0/8/y/6/2/+/x/5/1/9/z/7/3///wAMAFADgBIA0AWAPAEQDIBUA6ATANgFwD4BCAxAUgOQEoDUBaA9ARgMwFYDsBOA3AXgPwEEDCBRA4gSQNIFkDyBFAygVQOoE0DaBdA+gQwMYFMDmBLA1gWwPYEcDOBXA7gTwN4F8D+BAgwQUIOEEiDRBYg8QRIMkFSDpBMg2QXIPkEKDFBSg5QSoNUFqD1BGgzQVoO0E6DdBeg/QQYMMFGDjBJg0wWYPMEWDLBVg6wTYNsF2D7BDgxwU4OcEuDXBbg9wR4M8FeDvBPg3wX4P8EBDAhQQ4ISENCFhDwhEQyIVEOiExDYhcQ+IQkMSFJDkhKQ1IWkPSEZDMhWQ7ITkNyF5D8hBQwoUUOKElDShZQ8oRUMqFVDqhNQ2oXUPqENDGhTQ5oS0NaFtD2hHQzoV0O6E9DehfQ/oQMMGFDDhhIw0YWMPGETDJhUw6YTMNmFzD5hCwxYUsOWErDVhaw9YRsM2FbDthOw3YXsP2EHDDhRw44ScNOFnDzhFwy4VcOuE3Dbhdw+4Q8MeFPDnhLw14W8PeEfDPhXw74T8N+F/D/hAIwEUCOBEgjQRYI8ERCMhFQjoRMI2EXCPhEIjERSI5ESiNRFoj0RGIzEViOxE4jcReI/EQSMJFEjiRJI0kWSPJEUjKRVI6kTSNpF0j6RDIxkUyOZEsjWRbI9kRyM5FcjuRPI3kXyP5ECjBRQo4USKNFFijxREoyUVKOlEyjZRco+UQqMVFKjlRKo1UWqPVEajNRWo7UTqN1F6j9RBow0UaONEmjTRZo80RaMtFWjrRNo20XaPtEOjHRTo50S6NdFuj3RHoz0V6O9E+jfRfo/0QGMDFBjgxIY0MWGPDERjIxUY6MTGNjFxj4xCYxMUmOTEpjUxaY9MRmMzFZjsxOY3MXmPzEFjCxRY4sSWNLFljyxFYysVWOrE1jaxdY+sQ2MbFNjmxLY1sW2PbEdjOxXY7sT2N7F9j+xA4wcUOOHEjjRxY48cROMnFTjpxM42cXOPnELjFxS45cSuNXFrj1xG4zcVuO3E7jdxe4/cQeMPFHjjxJ408WePPEXjLxV468TeNvF3j7xD4x8U+OfEvjXxb498R+M/FfjvxP438X+P/EATAJQE4CSBNAlgTwJEEyCVBOgkwTYJcE+CQhMQlITkJKE1CWhPQkYTMJWE7CThNwl4T8JBEwiUROIkkTSJZE8iRRMolUTqJNE2iXRPokMTGJTE5iSxNYlsT2JHEziVxO4k8TeJfE/iQJMElCThJIk0SWJPEkSTJJUk6STJNklyT5JCkxSUpOUkqTVJak9SRpM0laTtJOk3SXpP0kGTDJRk4ySZNMlmTzJFkyyVZOsk2TbJdk+yQ5MclOTnJLk1yW5PckeTPJXk7yT5N8l+T/JAUwKUFOCkhTQpYU8KRFMilRTopMU2KXFPikJTEpSU5KSlNSlpT0pGUzKVlOyk5TcpeU/KQVMKlFTipJU0qWVPKkVTKpVU6qTVNql1T6pDUxqU1OaktTWpbU9qR1M6ldTupPU3qX1P6kDTBpQ04aSNNGljTxpE0yaVNOmkzTZpc0+aQtMWlLTlpK01aWtPWkbTNpW07aTtN2l7T9pB0w6UdOOknTTpZ086RdMulXTrpN026XdPukPTHpT056S9NelvT3pH0z6V9O+k/Tfpf0/6QDMBlAzgZIM0GWDPBkQzIZUM6GTDNhlwz4ZCMxGUjORkozUZaM9GRjMxlYzsZOM3GXjPxkEzCZRM4mSTNJlkzyZFMymVTOpk0zaZdM+mQzMZlMzmZLM1mWzPZkczOZXM7mTzN5l8z+ZAswWULOFkizRZYs8WRLMllSzpZMs2WXLPlkKzFZSs5WSrNVlqz1ZGszWVrO1k6zdZes/WQbMNlGzjZJs02WbPNkWzLZVs62TbNtl2z7ZDsx2U7OdkuzXZbs92R7M9lezvZPs32X7P9kBzA5Qc4OSHNDlhzw5EcyOVHOjkxzY5cc+OQnMTlJzk5Kc1OWnPTkZzM5Wc7OTnNzl5z85BcwuUXOLklzS5Zc8uRXMrlVzq5Nc2uXXPrkNzG5Tc5uS3Nbltz25HczuV3O7k9ze5fc/uQPMHlDzh5I80eWPPHkTzJ5U86eTPNnlzz55C8xeUvOXkrzV5a89eRvM3lbzt5O83eXvP3kHzD5R84+SfNPlnzz5F8y+VfOvk3zb5d8++Q/MflPzn5L81+W/PfkfzP5X87+T/N/l/z/5ACwBUAuAUgLQFYC8BRAsgVQLoFMC2BXAvgUILEFSC5BSgtQVoL0FGCzBVguwU4LcFeC/BQQsIVELiFJC0hWQvIUULKFVC6hTQtoV0L6FDCxhUwuYUsLWFbC9hRws4VcLuFPC3hXwv4UCLBFQi4RSItEViLxFEiyRVIukUyLZFci+RQosUVKLlFKi1RWovUUaLNFWi7RTot0V6L9FBiwxUYuMUmLTFZi8xRYssVWLrFNi2xXYvsUOLHFTi5xS4tcVuL3FHizxV4u8U+LfFfi/xQEsCVBLglIS0JWEvCURLIlUS6JTEtiVxL4lCSxJUkuSUpLUlaS9JRksyVZLslOS3JXkvyUFLClRS4pSUtKVlLylFSypVUuqU1LaldS+pQ0saVNLmlLS1pW0vaUdLOlXS7pT0t6V9L+lAywZUMuGUjLRlYy8ZRMsmVTLplMy2ZXMvmULLFlSy5ZSstWVrL1lGyzZVsu2U7Ldley/ZQcsOVHLjlJy05WcvOUXLLlVy65TctuV3L7lDyx5U8ueUvLXlby95R8s+VfLvlPy35X8v+UArAVQK4FSCtBVgrwVEKyFVCuhUwrYVcK+FQisRVIrkVKK1FWivRUYrMVWK7FTitxV4r8VBKwlUSuJUkrSVZK8lRSspVUrqVNK2lXSvpUMrGVTK5lSytZVsr2VHKzlVyu5U8reVfK/lQKsFVCrhVIq0VWKvFUSrJVUq6VTKtlVyr5VCqxVUquVUqrVVaq9VRqs1VartVOq3VXqv1UGrDVRq41SatNVmrzVFqy1VautU2rbVdq+1Q6sdVOrnVLq11W6vdUerPVXq71T6t9V+r/VAawNUGuDUhrQ1Ya8NRGsjVRro1Ma2NXGvjUJrE1Sa5NSmtTVpr01GazNVmuzU5rc1ea/NQWsLVFri1Ja0tWWvLUVrK1Va6tTWtrV1r61DaxtU2ubUtrW1ba9tR2s7Vdru1Pa3tX2v7UDrB1Q64dSOtHVjrx1E6ydVOunUzrZ1c6+dQusXVLrl1K61dWuvXUbrN1W67dTut3V7r91B6w9UeuPUnrT1Z689ResvVXrr1N629XevvUPrH1T659S+tfVvr31H6z9V+u/U/rf1f6/9QBsA1AbgNIG0DWBvA0QbINUG6DTBtg1wb4NCGxDUhuQ0obUNaG9DRhsw1YbsNOG3DXhvw0EbCNRG4jSRtI1kbyNFGyjVRuo00baNdG+jQxsY1MbmNLG1jWxvY0cbONXG7jTxt418b+NAmwTUJuE0ibRNYm8TRJsk1SbpNMm2TXJvk0KbFNSm5TSptU1qb1NGmzTVpu006bdNem/TQZsM1GbjNJm0zWZvM0WbLNVm6zTZts12b7NDmxzU5uc0ubXNbm9zR5s81ebvNPm3zX5v80BbAtQW4LSFtC1hbwtEWyLVFui0xbYtcW+LQlsS1JbktKW1LWlvS0ZbMtWW7LTlty15b8tBWwrUVuK0lbStZW8rRVsq1VbqtNW2rXVvq0NbGtTW5rS1ta1tb2tHWzrV1u609betfW/rQNsG1DbhtI20bWNvG0TbJtU26bTNtm1zb5tC2xbUtuW0rbVta29bRts21bbttO23bXtv20HbDtR247SdtO1nbztF2y7Vduu03bbtd2+7Q9se1PbntL217W9ve0fbPtX277T9t+1/b/tAOwHUDuB0g7QdYO8HRDsh1Q7odMO2HXDvh0I7EdSO5HSjtR1o70dGOzHVjux047cdeO/HQTsJ1E7idJO0nWTvJ0U7KdVO6nTTtp1076dDOxnUzuZ0s7WdbO9nRzs51c7udPO3nXzv50C7BdQu4XSLtF1i7xdEuyXVLul0y7Zdcu+XQrsV1K7ldKu9kkAA==";
  await assert.rejects(importFile('bomb.smm.md',bytes('```metadata\n'+encoded+'\n```')),/超限|损坏|截断|无效/);
});

test('ZIP inflated bytes are bounded even if central-directory size lies', async () => {
  const zip=new JSZip();zip.file('content.json',' '.repeat(17*1024*1024));
  const data=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
  const patched=data.slice();const view=new DataView(patched.buffer);
  for(let i=0;i<patched.length-46;i++) if(view.getUint32(i,true)===0x02014b50) view.setUint32(i+24,10,true);
  await assert.rejects(importFile('forged.xmind',patched),/超限|size mismatch/i);
});

test('Excel exports literal strings for formulas and reads shared strings from external XLSX', async () => {
  const document=createDocument('=HYPERLINK("https://example.com")');
  const out=await exportFile('xlsx',document);
  const exported=await JSZip.loadAsync(out.data);
  const xml=await exported.file('xl/worksheets/sheet1.xml')!.async('string');
  assert.ok(xml.includes('t="inlineStr"'));assert.ok(!xml.includes('<f>'));
  const zip=new JSZip();
  zip.file('xl/workbook.xml','<workbook xmlns:r="x"><sheets><sheet name="外部" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/sharedStrings.xml','<sst><si><t>外部根节点</t></si><si><r><t>中文</t></r><r><t>子节点 🐈</t></r></si></sst>');
  zip.file('xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="B2" t="s"><v>1</v></c></row></sheetData></worksheet>');
  assert.deepEqual(labels((await importFile('external.xlsx',await zip.generateAsync({type:'uint8array'}))).map.root),['外部根节点',['中文子节点 🐈']]);
});

test('Markdown preserves checked, unchecked and deleted tasks, including a task root', async () => {
  const doc = await importFile('tasks.md', bytes('- [X] 已办\n  - [ ] 待办\n  - 普通\n'));
  assert.equal(doc.map.root.data.mwTask, true);
  assert.equal(doc.map.root.children[0].data.mwTask, false);
  assert.equal(doc.map.root.children[1].data.mwTask, undefined);
  doc.map.root.children.push(
    {data:{text:'旧版待办',task:{done:true}},children:[]},
    {data:{text:'已移除',task:{done:true},mwTask:null},children:[]},
    {data:{text:'覆盖旧值',task:{done:true},mwTask:false},children:[]},
  );
  const out = await exportFile('md', doc);
  assert.equal(out.data, '- [x] 已办\n  - [ ] 待办\n  - 普通\n  - [x] 旧版待办\n  - 已移除\n  - [ ] 覆盖旧值\n');
  const read = await importFile('again.md', bytes(String(out.data)));
  assert.deepEqual(labels(read.map.root), labels(doc.map.root));
  assert.deepEqual(read.map.root.children.map((n: MapNode) => n.data.mwTask), [false, undefined, true, undefined, false]);
});

test('modern and legacy XMind retain floating topics, descendants, geometry and link through export', async () => {
  const position = {x:-30,y:64};
  const topic = {title:'浮动', position, href:'https://example.org', children:{attached:[{title:'行动项'}]}};
  const modern = new JSZip();
  modern.file('content.json', JSON.stringify([{rootTopic:{title:'主题',children:{attached:[{title:'常规'}], detached:[topic]}}}]));
  const old = new JSZip();
  old.file('content.xml', '<xmap-content xmlns:xlink="http://www.w3.org/1999/xlink"><sheet><topic><title>主题</title><children><topics type="attached"><topic><title>常规</title></topic></topics><topics type="detached"><topic xlink:href="https://example.org"><title>浮动</title><position x="-30" y="64"/><children><topics type="attached"><topic><title>行动项</title></topic></topics></children></topic></topics></children></topic></sheet></xmap-content>');
  for (const archive of [modern, old]) {
    const notices:string[] = [];
    const doc = await importFile('floating.xmind', await archive.generateAsync({type:'uint8array'}), n => notices.push(n));
    assert.deepEqual(labels(doc.map.root), ['主题',['常规'],['浮动',['行动项']]]);
    assert.match(notices.join(''), /1 个 XMind 浮动主题/);
    const output = await exportFile('xmind', doc);
    const zip = await JSZip.loadAsync(output.data);
    const root = JSON.parse(await zip.file('content.json')!.async('string'))[0].rootTopic;
    assert.deepEqual(root.children.attached.map((t:{title:string})=>t.title), ['常规']);
    const [floating] = root.children.detached;
    assert.equal(floating.title, '浮动');
    assert.equal(floating.children.attached[0].title, '行动项');
    assert.deepEqual(floating.position, position);
    assert.equal(floating.href, 'https://example.org');
  }
});

test('structured exports convert vault links to encoded Obsidian URIs and report invalid links', async () => {
  const doc = createDocument('导图');
  const path = '测试/课堂 & 1.md';
  const uri = 'vault://' + encodeURIComponent(path);
  doc.map.root.children = [uri,'https://example.org','vault://%ZZ','vault://..%2Foutside.md'].map((hyperlink,i) => ({data:{text:String(i),hyperlink},children:[]}));
  for (const format of ['xmind','opml','mm']) {
    for (const useResolver of [false,true]) {
      const expected = 'obsidian://open?' + (useResolver ? 'vault=Test&' : '') + 'file=' + encodeURIComponent(path);
      const output = await exportFile(format, doc, useResolver ? url => 'obsidian://open?vault=Test&file='+url.slice(8) : undefined);
      const converted = await importFile('file.' + format, typeof output.data === 'string' ? bytes(output.data) : output.data);
      assert.deepEqual(converted.map.root.children.map((n:MapNode)=>n.data.hyperlink), [expected,'https://example.org',undefined,undefined]);
      assert.match(output.notice ?? '', /1 个库内链接/);
      assert.match(output.notice ?? '', /2 个无效/);
    }
  }
  assert.equal(doc.map.root.children[0].data.hyperlink, uri);
});
