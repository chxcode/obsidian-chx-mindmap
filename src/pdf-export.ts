import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib';
import { safeUrl } from './editor-utils';

export interface PdfBounds { x: number; y: number; width: number; height: number }
export interface PdfNodeLink extends PdfBounds { url: string }

/** Embed the rendered map once and align PDF link annotations with its actual node boxes. */
export async function exportLinkedPdf(png: string | Uint8Array, bounds: PdfBounds, links: PdfNodeLink[], padding = 30): Promise<Uint8Array> {
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) throw new Error('PDF 导图边界无效');
  if (!Number.isFinite(padding) || padding < 0) throw new Error('PDF 导出边距无效');
  const sourceWidth = bounds.width + 2 * padding;
  const sourceHeight = bounds.height + 2 * padding;
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight)) throw new Error('PDF 导图边界超限');

  const pdf = await PDFDocument.create();
  pdf.setCreator('ChxMindMap');
  const image = await pdf.embedPng(png);
  const { width, height } = image;
  const scaleX = width / sourceWidth;
  const scaleY = height / sourceHeight;
  const page = pdf.addPage([width, height]);
  page.drawImage(image, { x: 0, y: 0, width, height });
  const annotations = [];

  for (const link of links) {
    if (!safeUrl(link.url) || ![link.x, link.y, link.width, link.height].every(Number.isFinite) || link.width <= 0 || link.height <= 0) continue;
    const left = (link.x - bounds.x + padding) * scaleX;
    const top = height - (link.y - bounds.y + padding) * scaleY;
    const right = left + link.width * scaleX;
    const bottom = top - link.height * scaleY;
    if (![left, right, top, bottom].every(Number.isFinite)) continue;
    const x0 = Math.max(0, left), y0 = Math.max(0, bottom);
    const x1 = Math.min(width, right), y1 = Math.min(height, top);
    if (x1 <= x0 || y1 <= y0) continue;
    const annotation = pdf.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [x0, y0, x1, y1], Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFHexString.fromText(link.url.trim()) },
    });
    annotations.push(pdf.context.register(annotation));
  }
  if (annotations.length) page.node.set(PDFName.of('Annots'), pdf.context.obj(annotations));
  return pdf.save();
}
