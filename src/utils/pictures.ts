import type { ChatFilePayload, ChatImagePayload } from '../types/hollo';

/** At most this many pictures go with one message. */
export const MAX_PICTURES = 4;
/** Long side of the picture the model sees: enough to read a screenshot, small enough to send from a phone. */
const FULL_SIDE = 1600;
const THUMB_SIDE = 320;

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  // createImageBitmap honours the photo's rotation (EXIF) in current browsers
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall through (e.g. HEIC that only <img> can open on Safari)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function draw(source: CanvasImageSource, width: number, height: number, side: number, quality: number): string {
  const scale = Math.min(1, side / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  // transparent screenshots read better on white than on black
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

/** A picture from the button, the clipboard or a drop, scaled down for the model plus a small preview. */
export async function readPicture(file: File): Promise<ChatImagePayload> {
  const pic = await decode(file);
  try {
    if (!pic.width || !pic.height) throw new Error('Empty picture');
    const full = draw(pic.source, pic.width, pic.height, FULL_SIDE, 0.86);
    const thumb = draw(pic.source, pic.width, pic.height, THUMB_SIDE, 0.72);
    return { mime: 'image/jpeg', data: full.slice(full.indexOf(',') + 1), thumb };
  } finally {
    pic.close();
  }
}

/** Files Hollo reads on the computer (PDF, Excel, Word, CSV, text). */
export const MAX_FILES = 3;
const MAX_FILE_BYTES = 7 * 1024 * 1024;
export const FILE_ACCEPT = '.pdf,.xlsx,.xlsm,.csv,.tsv,.docx,.txt,.md,.json,.log,.xml,.html,.ics,.vcf,.srt,application/pdf,text/plain,text/csv';
const READABLE = /\.(pdf|xlsx|xlsm|csv|tsv|docx|txt|md|markdown|json|log|xml|html?|ya?ml|ics|vcf|srt|vtt)$/i;

export function isReadableFile(file: File): boolean {
  return READABLE.test(file.name) || file.type === 'application/pdf' || file.type.startsWith('text/');
}

export async function readDocument(file: File): Promise<ChatFilePayload> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is too big (up to 7 MB).`);
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error || new Error(`Couldn't open ${file.name}.`));
    r.readAsDataURL(file);
  });
  return { name: file.name, mime: file.type, data: url.slice(url.indexOf(',') + 1) };
}
