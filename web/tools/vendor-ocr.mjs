// Copies the Tesseract.js worker, WASM core and English language data into public/tesseract/
// so OCR runs with no network access (airplane mode). Runs automatically before `npm run dev`/`build`.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'public', 'tesseract');
const lang = path.join(out, 'lang');
fs.mkdirSync(lang, { recursive: true });

const copy = (from, to) => { if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(from).size) fs.copyFileSync(from, to); };
copy(path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'), path.join(out, 'worker.min.js'));
const core = path.join(root, 'node_modules/tesseract.js-core');
for (const f of fs.readdirSync(core)) if (/^tesseract-core.*\.(js|wasm)$/.test(f)) copy(path.join(core, f), path.join(out, f));

const traineddata = path.join(lang, 'eng.traineddata');
if (!fs.existsSync(traineddata)) {
  const cached = path.join(root, "..", "poc", "public", "tesseract", "lang", "eng.traineddata"); // left behind by Node-side test runs
  if (fs.existsSync(cached)) fs.copyFileSync(cached, traineddata);
  else {
    const url = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz';
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download failed ${res.status} ${url}`);
    fs.writeFileSync(traineddata, zlib.gunzipSync(Buffer.from(await res.arrayBuffer())));
  }
}
console.log('OCR assets ready in public/tesseract');
