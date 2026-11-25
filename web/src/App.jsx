import { useEffect, useMemo, useRef, useState } from 'react';
import { readImage, cropLines } from './core/ocr.js';
import { regexRedact, applyEntities, nameCandidates, TokenMap } from './core/redact.js';
import { deviceModelStatus, prepareDeviceModel, extractOnDevice, findEntitiesOnDevice, extractFromRedacted, explainInCloud, findOfficialHelp, urgencyFor } from './core/ai.js';
import { daysUntil, formatLong, linesForDate, reminderIcs } from './core/dates.js';
import { enqueue, drain, pending } from './core/queue.js';
import { config } from './core/firebase.js';

const LANGS = [['English', 'en-US'], ['Español', 'es-US'], ['हिन्दी', 'hi-IN'], ['中文', 'zh-CN'], ['Tiếng Việt', 'vi-VN']];
const REGIONS = ['California', 'New York', 'Texas', 'Illinois', 'Other US state'];
// Headings for the explanation, in the language the user chose.
const UI = {
  English: { deadline: 'About the deadline', options: 'Your options', next: 'Next steps', help: 'Where to get free help', restored: 'Names and numbers were put back on this device.', read: 'Read aloud' },
  'Español': { deadline: 'Sobre la fecha límite', options: 'Sus opciones', next: 'Próximos pasos', help: 'Dónde conseguir ayuda gratis', restored: 'Los nombres y números se restauraron en este dispositivo.', read: 'Leer en voz alta' },
  'हिन्दी': { deadline: 'समय-सीमा के बारे में', options: 'आपके विकल्प', next: 'अगले कदम', help: 'मुफ़्त मदद कहाँ मिलेगी', restored: 'नाम और नंबर इसी डिवाइस पर वापस जोड़े गए।', read: 'ज़ोर से पढ़ें' },
  '中文': { deadline: '关于截止日期', options: '您的选择', next: '下一步', help: '哪里可以获得免费帮助', restored: '姓名和号码已在此设备上恢复。', read: '朗读' },
  'Tiếng Việt': { deadline: 'Về hạn chót', options: 'Lựa chọn của bạn', next: 'Các bước tiếp theo', help: 'Nơi nhận trợ giúp miễn phí', restored: 'Tên và số đã được khôi phục trên thiết bị này.', read: 'Đọc to' },
};
const SAMPLES = [['3-day notice to pay rent', 'three-day-notice.jpg'], ['Eviction court summons', 'court-summons.jpg'], ['Benefits renewal letter', 'benefits-renewal.jpg']];
const CATEGORY_LABEL = { PEOPLE: 'Name', NAMES: 'Name', ORGANIZATIONS: 'Organization', ADDRESSES: 'Address', ADDRESS: 'Address', ZIP: 'City / ZIP',
  IDENTIFIERS: 'Reference number', ID: 'Reference number', CASE: 'Case number', PHONE: 'Phone', EMAIL: 'Email', DOB: 'Date of birth' };
const tokenCategory = (t) => CATEGORY_LABEL[t.replace(/[{}]/g, '').replace(/_\d+$/, '')] || 'Detail';

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off); return () => { removeEventListener('online', on); removeEventListener('offline', off); }; }, []);
  return online;
}

function Badge({ source }) {
  if (!source) return null;
  return source === 'on_device'
    ? <span className="badge device" title="Processed by Gemini Nano on this device">🔒 On this device</span>
    : <span className="badge cloud" title="Processed in the cloud using only redacted text">☁️ Cloud · redacted text only</span>;
}

function Steps({ steps }) {
  return <ol className="steps">{steps.map((s) => <li key={s.label} className={s.state}><span className="dot" />{s.label}{s.note && <em> {s.note}</em>}</li>)}</ol>;
}

function RedactedText({ text, map }) {
  const vals = useMemo(() => Object.fromEntries(map.entries().map((e) => [e.token, e.value])), [map]);
  return <pre className="doc">{text.split(/(\{[A-Z]+_\d+\})/g).map((part, i) => vals[part]
    ? <mark key={i} className="token" title={`${tokenCategory(part)} — kept on this device`}>{tokenCategory(part)}</mark> : part)}</pre>;
}

export default function App() {
  const online = useOnline();
  const [device, setDevice] = useState('checking');
  const [download, setDownload] = useState(null);
  const [c, setCase] = useState(null); // the current letter
  const [steps, setSteps] = useState([]);
  const [language, setLanguage] = useState('English');
  const [region, setRegion] = useState('California');
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [place, setPlace] = useState('');
  const imgRef = useRef(null);
  const update = (patch) => setCase((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  const step = (label, state, note) => setSteps((s) => { const o = s.filter((x) => x.label !== label); const i = s.findIndex((x) => x.label === label);
    const n = { label, state, note }; if (i < 0) return [...s, n]; o.splice(i, 0, n); return o; });

  useEffect(() => { deviceModelStatus().then(setDevice); }, []);

  // When connectivity returns, send any explanation requests that were queued offline.
  useEffect(() => {
    if (!online || !pending().length) return;
    drain(async (job) => {
      const r = await explainInCloud(job);
      setCase((prev) => prev?.id === job.caseId ? { ...prev, explanation: r.json, explanationSource: r.source, explanationLanguage: job.language, queued: false } : prev);
    });
  }, [online]);

  async function prepare() {
    setDownload(0);
    try { await prepareDeviceModel((p) => setDownload(p)); } finally { setDownload(null); setDevice(await deviceModelStatus()); }
  }

  async function onFile(file) {
    if (!file) return;
    const id = crypto.randomUUID(), imageUrl = URL.createObjectURL(file);
    setCase({ id, imageUrl, stage: 'reading' }); setSteps([]); setLedgerOpen(false);
    step('Reading the letter on this device', 'active');
    const ocr = await readImage(file);
    step('Reading the letter on this device', 'done', `${ocr.lines.length} lines`);
    const map = new TokenMap();
    const base = regexRedact(ocr.text, map).text;
    update({ ocr, rawText: ocr.text, map });

    if (device === 'available') {
      step('Finding deadlines with private on-device AI', 'active');
      const ex = await extractOnDevice(ocr.text).catch((e) => ({ error: e }));
      if (!ex.error) { update({ facts: ex.json, factsSource: ex.source }); step('Finding deadlines with private on-device AI', 'done', `${(ex.ms / 1000).toFixed(1)} s`); }
      else step('Finding deadlines with private on-device AI', 'failed');
      step('Hiding names and numbers before anything can leave', 'active');
      const ent = await findEntitiesOnDevice(ocr.text).catch(() => null);
      const redacted = applyEntities(base, ent?.json, map);
      update({ redacted, redactionMode: ent ? 'nano' : 'rules', stage: 'result' });
      step('Hiding names and numbers before anything can leave', 'done', `${map.entries().length} details protected`);
    } else {
      // No on-device model: deterministic redaction, then the user reviews suggested names.
      const suggestions = nameCandidates(base);
      update({ baseRedacted: base, suggestions, accepted: new Set(suggestions), stage: 'review' });
      step('Hiding numbers and addresses on this device', 'done', `${map.entries().length} found`);
      step('Check the names we should hide', 'active');
    }
  }

  async function finishReview() {
    const names = c.suggestions.filter((s) => c.accepted.has(s));
    const redacted = applyEntities(c.baseRedacted, { names }, c.map);
    update({ redacted, redactionMode: 'review', stage: 'result' });
    step('Check the names we should hide', 'done', `${names.length} hidden`);
    if (!online) { step('Finding deadlines', 'failed', 'needs on-device AI or a connection'); return; }
    await findDeadlinesFromRedacted(redacted);
  }

  async function findDeadlinesFromRedacted(redacted) {
    step('Finding deadlines (redacted text only)', 'active');
    update({ factsError: null });
    const ex = await extractFromRedacted(redacted).catch((e) => ({ error: e }));
    if (!ex.error) { update({ facts: ex.json, factsSource: ex.source }); step('Finding deadlines (redacted text only)', 'done'); }
    else { update({ factsError: true }); step('Finding deadlines (redacted text only)', 'failed', "couldn't reach the service"); }
  }

  // Locate the source of the deadline in the photo so the user can confirm it.
  useEffect(() => {
    if (!c?.facts?.deadline || !c.ocr || c.deadlineCrop !== undefined || !imgRef.current) return;
    const img = imgRef.current;
    const go = () => update({ deadlineCrop: cropLines(img, linesForDate(c.facts.deadline, c.ocr.lines)) });
    img.complete ? go() : img.addEventListener('load', go, { once: true });
  }, [c?.facts?.deadline, c?.ocr]);

  async function explain() {
    const d = c.confirmedDeadline || c.facts?.deadline;
    const locale = (LANGS.find(([n]) => n === language) || LANGS[0])[1];
    // The weekday/date wording is computed on the device, so the model never has to do date arithmetic.
    const job = { caseId: c.id, redactedText: c.redacted, region, language,
      facts: { ...c.facts, deadline: d, deadline_text: d ? formatLong(d, locale) : '', urgency: urgencyFor(c.facts?.doc_type, d ? daysUntil(d) : null) } };
    if (!online) { enqueue(job); update({ queued: true }); return; }
    update({ explaining: true });
    try { const r = await explainInCloud(job); update({ explanation: r.json, explanationSource: r.source, explanationLanguage: language }); }
    catch (e) { update({ explainError: String(e.message || e) }); }
    finally { update({ explaining: false }); }
  }

  const restore = (s) => (c?.map ? c.map.restore(s || '') : s);
  const groundingOn = config.flag('grounding_enabled');
  const t = UI[c?.explanationLanguage || language] || UI.English;
  const deadline = c?.confirmedDeadline || c?.facts?.deadline;
  const left = deadline ? daysUntil(deadline) : null;

  function speak() {
    const e = c.explanation; if (!e) return;
    const u = new SpeechSynthesisUtterance([e.headline, e.what_it_means, e.deadline_explained, ...e.next_steps].map(restore).join('. '));
    u.lang = (LANGS.find(([n]) => n === language) || LANGS[0])[1];
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  function downloadReminder() {
    const ics = reminderIcs(deadline, 'Respond to your letter (Plainsight reminder)');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'plainsight-reminder.ics'; a.click();
  }

  return (
    <div className="app">
      <header>
        <div className="brand"><span className="logo">◐</span> Plainsight</div>
        <div className="status">
          <span className={`pill ${online ? 'ok' : 'off'}`}>{online ? 'Online' : 'Offline'}</span>
          <span className={`pill ${device === 'available' ? 'ok' : 'warn'}`}>
            {device === 'available' ? 'Private AI ready' : device === 'checking' ? 'Checking…' : 'Private AI not on this device'}
          </span>
        </div>
      </header>

      {(device === 'downloadable' || device === 'downloading') && (
        <div className="banner">
          <div><b>Turn on private AI.</b> A one-time download lets Plainsight read letters entirely on this device, even offline.</div>
          <button onClick={prepare} disabled={download !== null}>{download !== null ? `Downloading ${Math.round(download * 100)}%` : 'Download'}</button>
        </div>
      )}

      {!c && (
        <main className="home">
          <h1>What does this letter mean, and when do I have to act?</h1>
          <p className="lede">Take a photo of an eviction notice, court paper, benefits letter or bill. Plainsight reads it <b>on your device</b>, hides your name and numbers, and only then asks for help explaining it.</p>
          <label className="drop">
            <input type="file" accept="image/*" capture="environment" onChange={(e) => onFile(e.target.files[0])} />
            <span className="big">📄 Photograph or upload a letter</span>
            <span className="small">JPEG or PNG · nothing is uploaded until you choose</span>
          </label>
          <div className="samples">
            <span className="muted">No letter handy? Try a fictional sample:</span>
            {SAMPLES.map(([label, file]) => (
              <button key={file} onClick={async () => onFile(new File([await (await fetch(`/samples/${file}`)).blob()], file, { type: 'image/jpeg' }))}>{label}</button>
            ))}
          </div>
          <ul className="promises">
            <li>🔒 Your letter is read on this device.</li>
            <li>👁️ You see exactly what would be sent, before it is sent.</li>
            <li>✈️ Deadlines work offline.</li>
          </ul>
        </main>
      )}

      {c && (
        <main className="case">
          <div className="topbar"><button className="link" onClick={() => setCase(null)}>← New letter</button></div>
          <img ref={imgRef} src={c.imageUrl} alt="" className="hidden-source" />
          <Steps steps={steps} />

          {c.stage === 'review' && (
            <section className="card">
              <h2>Which of these should stay private?</h2>
              <p className="muted">Private AI isn't available here, so we found these by pattern. Tap to keep or release. Numbers, addresses and phones are already hidden.</p>
              <div className="chips">{c.suggestions.map((s) => (
                <button key={s} className={`chip ${c.accepted.has(s) ? 'on' : ''}`}
                  onClick={() => update((p) => { const a = new Set(p.accepted); a.has(s) ? a.delete(s) : a.add(s); return { accepted: a }; })}>
                  {c.accepted.has(s) ? '🔒 ' : ''}{s}</button>))}
              </div>
              <button className="primary" onClick={finishReview}>Continue</button>
            </section>
          )}

          {c.factsError && !c.facts && (
            <section className="card">
              <p>We couldn't reach the explanation service. Your letter is still only on this device.</p>
              <button className="primary" onClick={() => findDeadlinesFromRedacted(c.redacted)}>Try again</button>
            </section>
          )}

          {c.facts && (
            <section className={`card deadline ${left !== null && left <= 3 ? 'urgent' : ''}`}>
              <div className="row"><span className="kicker">{c.facts.doc_type.replace(/_/g, ' ')}</span><Badge source={c.factsSource} /></div>
              {deadline ? <>
                <h2 className="due">{left < 0 ? `Deadline passed ${-left} day${left === -1 ? '' : 's'} ago` : left === 0 ? 'Due today' : `${left} day${left === 1 ? '' : 's'} left`}</h2>
                <p className="date">{(c.facts.deadline_reason || 'Respond').replace(/[.\s]+$/, '')} by <b>{formatLong(deadline)}</b></p>
              </> : <h2 className="due calm">No deadline found</h2>}
              {c.facts.amount_due && <p className="amount">Amount: <b>${c.facts.amount_due}</b></p>}
              <p>{c.facts.action}</p>
              {deadline && c.deadlineCrop !== undefined && c.confirmed === undefined && (
                <div className="confirm">
                  <p className="muted">We read the date from this part of your letter. Is it right?</p>
                  {c.deadlineCrop ? <img src={c.deadlineCrop} alt="Line of the letter that states the deadline" /> : <p className="muted">(Couldn't find the exact line — please check the letter.)</p>}
                  <div className="row">
                    <button className="primary" onClick={() => update({ confirmed: true })}>Yes, that's right</button>
                    <button onClick={() => update({ confirmed: false })}>No, fix it</button>
                  </div>
                </div>
              )}
              {c.confirmed === false && (
                <div className="confirm"><label>Correct date <input type="date" defaultValue={deadline} onChange={(e) => update({ confirmedDeadline: e.target.value })} /></label>
                  <button className="primary" onClick={() => update({ confirmed: true })}>Save</button></div>
              )}
              {c.confirmed && deadline && <button onClick={downloadReminder}>📅 Add a reminder</button>}
            </section>
          )}

          {c.redacted && (
            <section className="card ledger">
              <div className="row">
                <h2>Privacy Ledger</h2>
                <span className="muted">{c.redactionMode === 'nano' ? 'Found by on-device AI + rules' : c.redactionMode === 'review' ? 'Rules + your review' : 'Rules only'}</span>
              </div>
              <p><b>{c.map.entries().length} details</b> stay on this device. If you ask for an explanation, this is exactly what is sent:</p>
              <ul className="protected">{c.map.entries().map((e) => <li key={e.token}><span>{tokenCategory(e.token)}</span><code>{e.value.replace(/\s+/g, ' ')}</code></li>)}</ul>
              <button className="link" onClick={() => setLedgerOpen((o) => !o)}>{ledgerOpen ? 'Hide' : 'Show'} the exact text that would be sent</button>
              {ledgerOpen && <RedactedText text={c.redacted} map={c.map} />}
              <p className="fine">Dates, amounts and the court or agency type are kept so the explanation can be accurate.</p>
            </section>
          )}

          {c.redacted && c.facts && (
            <section className="card explain">
              <h2>Explain my options</h2>
              <div className="row controls">
                <label>Language <select value={language} onChange={(e) => setLanguage(e.target.value)}>{LANGS.map(([n]) => <option key={n}>{n}</option>)}</select></label>
                <label>Where you live <select value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label>
              </div>
              {!c.explanation && !c.queued && (
                <button className="primary" onClick={explain} disabled={c.explaining}>{c.explaining ? 'Explaining…' : online ? 'Send redacted text and explain' : 'Queue for when I\'m online'}</button>
              )}
              {c.queued && <p className="queued">✈️ Saved. The redacted text will be sent automatically when you're back online.</p>}
              {c.explainError && <p className="error">{c.explainError}</p>}
              {c.explanation && (
                <div className="answer">
                  <div className="row"><Badge source={c.explanationSource} /><button className="link" onClick={speak}>🔊 {t.read}</button></div>
                  <h3>{restore(c.explanation.headline)}</h3>
                  <p>{restore(c.explanation.what_it_means)}</p>
                  <p><b>{t.deadline}:</b> {restore(c.explanation.deadline_explained)}</p>
                  <h4>{t.options}</h4>
                  <ul>{c.explanation.options.map((o, i) => <li key={i}><b>{restore(o.title)}</b> — {restore(o.detail)}</li>)}</ul>
                  <h4>{t.next}</h4>
                  <ol>{c.explanation.next_steps.map((s, i) => <li key={i}>{restore(s)}</li>)}</ol>
                  <h4>{t.help}</h4>
                  <ul>{c.explanation.get_help.map((s, i) => <li key={i}>{restore(s)}</li>)}</ul>
                  <p className="fine">{restore(c.explanation.caution)} {t.restored}</p>
                  {groundingOn && !c.help && <label className="place">City or county (optional — the only extra detail sent to search)
                    <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="e.g. Fresno" /></label>}
                  {groundingOn && !c.help && <button disabled={c.helpLoading || !online} onClick={async () => {
                    update({ helpLoading: true, helpPlace: place.trim() });
                    try { update({ help: await findOfficialHelp({ docType: c.facts.doc_type, region, place: place.trim(), language }) }); }
                    catch (e) { update({ helpError: String(e.message || e) }); } finally { update({ helpLoading: false }); }
                  }}>{c.helpLoading ? 'Searching…' : `🔎 Find official help in ${region}`}</button>}
                  {c.helpError && <p className="error">{c.helpError}</p>}
                  {c.help && (
                    <div className="help">
                      <div className="row"><h4>Official help</h4><span className="fine">Searched with only: “{c.facts.doc_type.replace(/_/g, ' ')}”, {c.helpPlace ? `${c.helpPlace}, ` : ''}{region}</span></div>
                      <p className="helptext">{c.help.text}</p>
                      <p className="fine">Found with Google Search. Check phone numbers and hours on each organization's own site.</p>
                      {c.help.sources.length > 0 && <ul className="sources">{c.help.sources.map((s) => <li key={s.uri}><a href={s.uri} target="_blank" rel="noreferrer">{s.title}</a></li>)}</ul>}
                      {c.help.searchEntryPointHtml && <iframe className="suggestions" title="Google Search suggestions" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={c.help.searchEntryPointHtml} />}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </main>
      )}
      <footer>Plainsight gives general information, not legal advice.</footer>
    </div>
  );
}
