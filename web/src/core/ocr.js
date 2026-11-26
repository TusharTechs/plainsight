// On-device OCR with self-hosted Tesseract (works offline). Returns text plus line boxes,
// so the UI can show exactly where on the page a date was read from.
import { createWorker } from 'tesseract.js';
import { traced } from './firebase.js';

let workerPromise;
const getWorker = () => (workerPromise ??= createWorker('eng', 1, {
  workerPath: '/tesseract/worker.min.js', corePath: '/tesseract', langPath: '/tesseract/lang', gzip: false,
}));

/** Start loading the OCR engine in the background, so reading works offline after the first visit. */
export const warmUp = () => { const go = () => getWorker().catch(() => { workerPromise = undefined; }); 'requestIdleCallback' in self ? requestIdleCallback(go) : setTimeout(go, 1500); };

export const readImage = (file) => traced('ocr_on_device', () => readImageRaw(file));
async function readImageRaw(file) {
  const worker = await getWorker();
  const { data } = await worker.recognize(await normalize(file), {}, { text: true, blocks: true });
  const lines = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    lines.push({ text: l.text.trim(), bbox: l.bbox, confidence: l.confidence });
  }
  return { text: data.text, lines, confidence: data.confidence };
}

// Phone photos: apply EXIF rotation and cap the size (~2000 px), so OCR is fast on small phones and the
// line boxes match the image the app shows. Returns a canvas-backed PNG blob.
const MAX = 2000;
let lastScale = 1;
async function normalize(file) {
  lastScale = 1;
  if (typeof createImageBitmap === 'undefined') return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    if (k === 1) { bmp.close?.(); return file; }
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    lastScale = 1 / k;
    return await new Promise((r) => c.toBlob(r, 'image/png'));
  } catch { return file; }
}

// Crop the lines that state the date out of `img`, stopping halfway to the neighbouring lines so no
// half-cut text shows, and underline the date line. Returns a data URL.
export function cropLines(img, lines, allLines = [], pad = 16) {
  if (!lines.length) return null;
  const s = lastScale;
  const top = Math.min(...lines.map((l) => l.bbox.y0)), bottom = Math.max(...lines.map((l) => l.bbox.y1));
  const above = allLines.filter((l) => l.bbox.y1 <= top).map((l) => l.bbox.y1);
  const below = allLines.filter((l) => l.bbox.y0 >= bottom).map((l) => l.bbox.y0);
  const y0 = Math.max(0, above.length ? (Math.max(...above) + top) / 2 : top - pad) * s;
  const y1 = Math.min(img.naturalHeight, (below.length ? (Math.min(...below) + bottom) / 2 : bottom + pad) * s);
  const x0 = Math.max(0, (Math.min(...lines.map((l) => l.bbox.x0)) - pad) * s);
  const x1 = Math.min(img.naturalWidth, (Math.max(...lines.map((l) => l.bbox.x1)) + pad) * s);
  const c = document.createElement('canvas');
  c.width = x1 - x0; c.height = y1 - y0;
  const g = c.getContext('2d');
  g.drawImage(img, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  g.fillStyle = 'rgba(244, 183, 64, 0.22)';
  for (const l of lines) g.fillRect(l.bbox.x0 * s - x0 - 6, l.bbox.y0 * s - y0 - 4, (l.bbox.x1 - l.bbox.x0) * s + 12, (l.bbox.y1 - l.bbox.y0) * s + 8);
  return c.toDataURL('image/png');
}
