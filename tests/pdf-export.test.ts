import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber } from 'pdf-lib';
import { exportLinkedPdf } from '../src/pdf-export';

// Known 120 x 100 white RGB PNG, created independently with zlib and PNG chunks.
const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAHgAAABkCAIAAADCEmNlAAAA70lEQVR4nO3QQREAMAjAMPybHi6yB42CXueFmN8BVzQaaTTSaKTRSKORRiONRhqNNBppNNJopNFIo5FGI41GGo00Gmk00mik0UijkUYjjUYajTQaaTTSaKTRSKORRiONRhqNNBppNNJopNFIo5FGI41GGo00Gmk00mik0UijkUYjjUYajTQaaTTSaKTRSKORRiONRhqNNBppNNJopNFIo5FGI41GGo00Gmk00mik0UijkUYjjUYajTQaaTTSaKTRSKORRiONRhqNNBppNNJopNFIo5FGI41GGo00Gmk00mik0UijkUYjjUYajTQaaTSyeCMblWRSwAUAAAAASUVORK5CYII=', 'base64'));
const bounds = { x: 10, y: 20, width: 100, height: 80 };
const rect = (annotation: PDFDict) => {
  const array = annotation.lookup(PDFName.of('Rect'), PDFArray);
  return Array.from({ length: 4 }, (_, index) => array.lookup(index, PDFNumber).asNumber());
};

test('PDF places clickable annotations on actual node rectangles and embeds one map page', async () => {
  const data = await exportLinkedPdf(png, bounds, [{ x: 20, y: 30, width: 30, height: 20, url: 'https://example.com/path?q=1&x=2' }], 10);
  const pdf = await PDFDocument.load(data);
  assert.equal(pdf.getPageCount(), 1);
  const page = pdf.getPage(0);
  assert.deepEqual(page.getSize(), { width: 120, height: 100 });
  const annotations = page.node.lookup(PDFName.of('Annots'), PDFArray);
  assert.equal(annotations.size(), 1);
  const annotation = annotations.lookup(0, PDFDict);
  assert.deepEqual(rect(annotation), [20, 60, 50, 80]);
  assert.equal(annotation.lookup(PDFName.of('Subtype'), PDFName).asString(), '/Link');
  const action = annotation.lookup(PDFName.of('A'), PDFDict);
  assert.equal(action.lookup(PDFName.of('S'), PDFName).asString(), '/URI');
  assert.equal(action.lookup(PDFName.of('URI'), PDFHexString).decodeText(), 'https://example.com/path?q=1&x=2');
  const resources = page.node.Resources()!;
  assert.equal(resources.lookup(PDFName.of('XObject'), PDFDict).keys().length, 1);
});

test('PDF normalizes both axes independently and accepts a PNG data URI', async () => {
  const uri = 'data:image/png;base64,' + Buffer.from(png).toString('base64');
  const data = await exportLinkedPdf(uri, { x: 10, y: 20, width: 40, height: 80 }, [{ x: 20, y: 30, width: 10, height: 20, url: 'obsidian://open?vault=Test&file=Note' }], 10);
  const pdf = await PDFDocument.load(data);
  const annotations = pdf.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  assert.deepEqual(rect(annotations.lookup(0, PDFDict)), [40, 60, 60, 80]);
});

test('PDF skips unsafe and invalid links and clips a partially visible node to the page', async () => {
  const data = await exportLinkedPdf(png, bounds, [
    { x: 10, y: 20, width: 10, height: 10, url: 'javascript:alert(1)' },
    { x: NaN, y: 20, width: 10, height: 10, url: 'https://example.com' },
    { x: 10, y: 20, width: -10, height: 10, url: 'https://example.com' },
    { x: 900, y: 900, width: 10, height: 10, url: 'https://example.com' },
    { x: -20, y: 100, width: 40, height: 40, url: 'https://example.com/visible' },
  ], 10);
  const pdf = await PDFDocument.load(data);
  const annotations = pdf.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  assert.equal(annotations.size(), 1);
  assert.deepEqual(rect(annotations.lookup(0, PDFDict)), [0, 0, 20, 10]);
});

test('PDF rejects invalid bounds, padding and PNG input rather than creating corrupt output', async () => {
  for (const badBounds of [{ ...bounds, width: 0 }, { ...bounds, height: -1 }, { ...bounds, x: Infinity }, { ...bounds, width: NaN }]) {
    await assert.rejects(exportLinkedPdf(png, badBounds, []), /边界|bounds/i);
  }
  await assert.rejects(exportLinkedPdf(png, bounds, [], -1), /padding|边距/i);
  await assert.rejects(exportLinkedPdf(png, bounds, [], Infinity), /padding|边距/i);
  await assert.rejects(exportLinkedPdf(new Uint8Array([1, 2, 3]), bounds, []));
});
