// Obsidian's Chromium color picker accepts opaque six-digit sRGB colors.
// Normalize CSS shorthand, named and rgb() colors without changing the document.
export function pickerColor(document: Document, value: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    return '#' + [...value.slice(1)].map(digit => digit + digit).join('').toLowerCase();
  }
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return '#000000';
  context.fillStyle = value;
  if (/^#[0-9a-f]{6}$/i.test(context.fillStyle)) return context.fillStyle;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return '#' + [r, g, b].map(c => c.toString(16).padStart(2, '0')).join('');
}

export function paperInk(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(start => {
    const v = parseInt(hex.slice(start, start + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 > 1.05 / (light + 0.05) ? '#000000' : '#ffffff';
}
