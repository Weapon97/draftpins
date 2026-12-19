import './markdown.js';
import { attachmentKey } from './capture.js';

export const { readable } = globalThis.prototypeNotesMarkdown;
export const commentFormats = ['plain', 'markdown'];
export const isMessage = item => typeof item.body === 'string';

export function imageIds(records) {
  return new Set(records.flatMap(item => [item, ...item.edits ?? []].flatMap(revision => revision.imageIds ?? [])));
}

const maxBytes = 5 * 1024 * 1024;

// Decode and re-encode at the common write boundary. Never fetch an Agent-supplied URL.
async function encodeImage(data) {
  const match = typeof data === 'string' && /^data:image\/(png|jpeg|webp);base64,/.exec(data);
  if (!match || data.length - match[0].length > 4 * Math.ceil(maxBytes / 3)) throw new Error('请添加不超过 5 MB 的 PNG、JPEG 或 WebP 图片。');
  let bitmap;
  try {
    const raw = atob(data.slice(match[0].length));
    if (raw.length > maxBytes) throw new Error();
    const format = raw.startsWith('\x89PNG\r\n\x1a\n') ? 'png' : raw.startsWith('\xff\xd8\xff') ? 'jpeg'
      : raw.startsWith('RIFF') && raw.slice(8, 12) === 'WEBP' ? 'webp' : null;
    if (format !== match[1]) throw new Error();
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
    bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/' + match[1] }));
  } catch {
    throw new Error('无法打开图片，请检查格式和大小。');
  }
  try {
    let scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    for (const quality of [0.92, 0.84, 0.76]) {
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)),
        Math.max(1, Math.round(bitmap.height * scale)));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
      if (blob.size <= 1024 * 1024) {
        const reader = new FileReader();
        return await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
      }
      scale *= 0.75;
    }
    throw new Error('图片压缩后仍超过 1 MB，请缩小后重试。');
  } finally {
    bitmap.close();
  }
}

export async function prepareImages({ images = [], keepImageIds }, current, extra) {
  const existing = current?.imageIds ?? [];
  const kept = keepImageIds ?? existing;
  if (!Array.isArray(kept) || new Set(kept).size !== kept.length || kept.some(id => !existing.includes(id))) {
    throw new Error('原图片已变化，请重新编辑。');
  }
  if (!Array.isArray(images) || images.length + kept.length > 9) throw new Error('每条消息最多添加 9 张图片。');
  const ids = [...kept];
  for (const data of images) {
    const id = crypto.randomUUID();
    extra[attachmentKey(id)] = await encodeImage(data);
    ids.push(id);
  }
  return ids;
}

export function messageText(body, format = 'plain') {
  if (!commentFormats.includes(format)) throw new Error('不支持该正文格式。');
  return { body: body.trim(), ...(format === 'markdown' && { format }) };
}

export async function messageContent(message, current, extra) {
  const ids = await prepareImages(message, current, extra);
  let { body } = message;
  if (body === undefined && (message.images?.length || (current && message.format))) body = current?.body ?? '';
  if (typeof body !== 'string' || body.length > 10000 || !(body.trim() || ids.length)) {
    throw new Error('请输入批注或添加图片，文字最多 10000 字。');
  }
  return { ...messageText(body, message.format ?? current?.format), ...(ids.length && { imageIds: ids }) };
}
