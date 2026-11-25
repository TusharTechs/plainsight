// On-device OCR with self-hosted Tesseract (works offline). Returns text plus line boxes,
// so the UI can show exactly where on the page a date was read from.
import { createWorker } from 'tesseract.js';
import { traced } from './firebase.js';

let workerPromise;
const getWorker = () => (workerPromise ??= createWorker('eng', 1, {
  workerPath: '/tesseract/worker.min.js', corePath: '/tesseract', langPath: '/tesseract/lang', gzip: false,
}));

export const readImage = (file) => traced('ocr_on_device', () => readImageRaw(file));
async function readImageRaw(file) {
  const worker = await getWorker();
  const { data } = await worker.recognize(file, {}, { text: true, blocks: true });
  const lines = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    lines.push({ text: l.text.trim(), bbox: l.bbox, confidence: l.confidence });
  }
  return { text: data.text, lines, confidence: data.confidence };
}

// Crop the region of `img` (HTMLImageElement) covered by the given lines, as a data URL.
export function cropLines(img, lines, pad = 14) {
  if (!lines.length) return null;
  const x0 = Math.max(0, Math.min(...lines.map((l) => l.bbox.x0)) - pad);
  const y0 = Math.max(0, Math.min(...lines.map((l) => l.bbox.y0)) - pad);
  const x1 = Math.min(img.naturalWidth, Math.max(...lines.map((l) => l.bbox.x1)) + pad);
  const y1 = Math.min(img.naturalHeight, Math.max(...lines.map((l) => l.bbox.y1)) + pad);
  const c = document.createElement('canvas');
  c.width = x1 - x0; c.height = y1 - y0;
  c.getContext('2d').drawImage(img, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
