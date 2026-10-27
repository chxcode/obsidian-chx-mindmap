import JSZip from 'jszip';
import { MAX_INPUT_BYTES } from '../model';

/** Inspect central-directory sizes before inflate, then enforce actual streamed sizes. */
export async function openBoundedZip(bytes: Uint8Array): Promise<JSZip> {
  if (bytes.length > MAX_INPUT_BYTES) throw new Error('压缩文件大小超限');
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: false, createFolders: false });
  const files = Object.values(zip.files).filter(file => !file.dir);
  if (files.length > 2048) throw new Error('压缩包文件数量超限');
  let expected = 0;
  for (const file of files) {
    const size = (file as any)._data?.uncompressedSize;
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_INPUT_BYTES) throw new Error('压缩包解压大小超限');
    expected += size;
    if (expected > 32 * 1024 * 1024) throw new Error('压缩包总解压大小超限');
  }
  let total = 0;
  for (const file of files) {
    const data = await boundedEntry(file);
    total += data.length;
    if (total > 32 * 1024 * 1024) throw new Error('压缩包总解压大小超限');
    // Cache validated bytes so downstream consumers cannot inflate a second, unchecked stream.
    zip.file(file.name, data);
  }
  return zip;
}

function boundedEntry(file: JSZip.JSZipObject): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const stream = (file as JSZip.JSZipObject & { internalStream(type: 'uint8array'): { on(event: string, callback: (...args: any[]) => void): unknown; pause(): void; resume(): void } }).internalStream('uint8array');
    const chunks: Uint8Array[] = [];
    let size = 0;
    let failed = false;
    stream.on('data', (chunk: Uint8Array) => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_INPUT_BYTES) {
        failed = true;
        stream.pause();
        chunks.length = 0;
        reject(new Error('压缩包实际解压大小超限'));
      } else chunks.push(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => {
      if (failed) return;
      const data = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
      resolve(data);
    });
    stream.resume();
  });
}

/** Bounded LZ-String decoder; algorithm adapted from lz-string (MIT, Pieroxy). */
export function decompressSmm(source: string, encoding: 'base64' | 'utf16' = 'base64'): string {
  const input = encoding === 'base64' ? source.replace(/\s+/g, '') : source;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  if (!input || (encoding === 'base64' && /[^A-Za-z0-9+/=]/.test(input))) throw new Error('无效的 SMM 压缩数据');
  const reset = encoding === 'base64' ? 32 : 16384;
  const next = (index: number) => encoding === 'base64' ? alphabet.indexOf(input.charAt(index)) : input.charCodeAt(index) - 32;
  let val = next(0), position = reset, index = 1;
  const bits = (count: number): number => {
    let result = 0;
    for (let power = 1, i = 0; i < count; i++, power *= 2) {
      if (index > input.length + 1) throw new Error('截断的 SMM 压缩数据');
      if ((val & position) !== 0) result += power;
      position >>= 1;
      if (!position) { position = reset; val = next(index++); }
    }
    return result;
  };
  const dictionary: string[] = [];
  let size = 4, numBits = 3, enlargeIn = 4;
  const first = bits(2);
  if (first > 1) throw new Error('空或损坏的 SMM 压缩数据');
  let previous = String.fromCharCode(bits(first === 0 ? 8 : 16));
  dictionary[3] = previous;
  const result = [previous];
  let length = previous.length;
  let dictionarySize = previous.length;
  while (index <= input.length + 1) {
    let code = bits(numBits);
    if (code === 0 || code === 1) {
      dictionary[size++] = String.fromCharCode(bits(code === 0 ? 8 : 16));
      code = size - 1;
      enlargeIn--;
    } else if (code === 2) return result.join('');
    if (enlargeIn === 0) { enlargeIn = 2 ** numBits; numBits++; }
    const entry = dictionary[code] ?? (code === size ? previous + previous.charAt(0) : undefined);
    if (entry === undefined) throw new Error('损坏的 SMM 压缩数据');
    length += entry.length;
    dictionarySize += previous.length + 1;
    if (length > MAX_INPUT_BYTES || dictionarySize > 32 * 1024 * 1024 || size > 500_000) throw new Error('SMM 解压大小超限');
    result.push(entry);
    dictionary[size++] = previous + entry.charAt(0);
    enlargeIn--;
    previous = entry;
    if (enlargeIn === 0) { enlargeIn = 2 ** numBits; numBits++; }
  }
  throw new Error('截断的 SMM 压缩数据');
}
