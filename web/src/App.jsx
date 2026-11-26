import { useEffect, useMemo, useRef, useState } from 'react';
import { readImage, cropLines, warmUp } from './core/ocr.js';
import { regexRedact, applyEntities, nameCandidates, redactFacts, tokenizeKnown, TokenMap } from './core/redact.js';
import { deviceModelStatus, prepareDeviceModel, extractOnDevice, findEntitiesOnDevice, extractFromRedacted, explainInCloud, explainRequest, findOfficialHelp, urgencyFor, modelName } from './core/ai.js';
import { daysUntil, formatLong, linesForDate, reminderIcs } from './core/dates.js';
import { enqueue, drain, pending } from './core/queue.js';
import { doubleCheck, findRule, deadlineFromService } from './core/deadlineCheck.js';
import { SAMPLES, sampleFile } from './core/samples.js';
import { config } from './core/firebase.js';
import { LANGS, t as strings } from './i18n.js';
import { Listen, Picker, Icon, Logo, HeroArt, HowItWorks, Badge, Steps, AnimatedLedger, DeadlineCheck, Rights, ServedCard, SentView, HelpText, ShareCard, CaseworkerView } from './components.jsx';

const REGIONS = ['California', 'New York', 'Texas', 'Illinois', 'Other US state'];
const RECOUNT_TYPES = ['eviction_notice', 'court_summons', 'termination_notice', 'lease_violation'];
const PROMPT_LANGUAGE = { en: 'English', es: 'Spanish', hi: 'Hindi', zh: 'Simplified Chinese', vi: 'Vietnamese' };
const savedLang = () => { try { return localStorage.getItem('plainsight.lang') || 'en'; } catch { return 'en'; } };

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off); return () => { removeEventListener('online', on); removeEventListener('offline', off); }; }, []);
  return online;
}

// Chrome's built-in on-device Translator, when present: puts the on-device facts (written in English by
// Gemini Nano) into the reader's language without sending them anywhere. Silently does nothing otherwise.
// Picking a language is the user gesture Chrome needs to download a language pack the first time.
const translators = {};
function warmTranslator(lang) {
  if (lang === 'en' || typeof Translator === 'undefined') return;
  translators[lang] ??= Translator.create({ sourceLanguage: 'en', targetLanguage: lang }).catch(() => { delete translators[lang]; return null; });
}
function useDeviceTranslation(texts, lang) {
  const [out, setOut] = useState([]);
  const key = JSON.stringify(texts);
  useEffect(() => {
    setOut([]);
    if (!texts.some(Boolean) || lang === 'en' || typeof Translator === 'undefined') return;
    let live = true;
    (async () => {
      try {
        if (!translators[lang] && (await Translator.availability({ sourceLanguage: 'en', targetLanguage: lang })) === 'available') warmTranslator(lang);
        const tr = await translators[lang]; if (!tr) return;
        const r = await Promise.all(texts.map((t) => (t ? tr.translate(t) : null))); if (live) setOut(r);
      } catch { /* not available for this pair */ }
    })();
    return () => { live = false; };
  }, [key, lang]);
  return out;
}

export default function App() {
  const online = useOnline();
  const [lang, setLang] = useState(savedLang);
  const L = useMemo(() => strings(lang), [lang]);
  const locale = (LANGS.find((l) => l.code === lang) || LANGS[0]).locale;
  const [device, setDevice] = useState('checking');
  const [download, setDownload] = useState(null);
  const [downloadError, setDownloadError] = useState(null);
  const [c, setCase] = useState(null); // the current letter
  const [steps, setSteps] = useState([]);
  const [region, setRegion] = useState('California');
  const [place, setPlace] = useState('');
  const imgRef = useRef(null);
  const deviceRef = useRef(null);
  const caseRef = useRef(null);   // id of the letter on screen; late results for an old letter are dropped
  const explainRun = useRef(0);   // latest explanation request; older streams are ignored
  const [extra, setExtra] = useState('');
  const [shareCode, setShareCode] = useState(() => location.pathname.match(/^\/c\/([A-HJ-NP-Z2-9]{10})$/i)?.[1]?.toUpperCase() || null);
  const [openCode, setOpenCode] = useState('');
  const closeCase = () => { setCase((prev) => { if (prev?.imageUrl) URL.revokeObjectURL(prev.imageUrl); return null; }); caseRef.current = null; setSteps([]); };
  const goHome = () => { setShareCode(null); closeCase(); history.pushState(null, '', '/'); };
  // Every update names the letter it belongs to, so a slow step for a closed letter can't leak into a new one.
  const updateFor = (id) => (patch) => setCase((prev) => (prev && prev.id === id ? { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) } : prev));
  const update = (patch) => updateFor(caseRef.current)(patch);
  const stepFor = (id) => (...a) => { if (caseRef.current === id) step(...a); };
  const step = (key, state, extra = {}) => setSteps((s) => {
    const i = s.findIndex((x) => x.key === key);
    const n = { ...(i >= 0 ? s[i] : {}), key, label: L[key], state, ...extra };
    if (i < 0) return [...s, n]; const o = [...s]; o[i] = n; return o;
  });

  useEffect(() => { deviceRef.current = deviceModelStatus().then((s) => { setDevice(s); return s; }); warmUp(); }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    try { localStorage.setItem('plainsight.lang', lang); } catch { /* storage unavailable */ }
    setSteps((s) => s.map((x) => ({ ...x, label: L[x.key] })));
  }, [lang]);

  // When connectivity returns, send any explanation requests that were queued offline (redacted text only).
  useEffect(() => {
    if (!online || !pending().length) return;
    drain(async (job) => {
      try {
        const r = await explainInCloud(job);
        setCase((prev) => prev?.id === job.caseId ? { ...prev, explanation: r.json, explanationSource: r.source, explanationModel: r.model, explanationMs: r.ms, explanationLang: job.langCode, sentPrompt: r.prompt, queued: false } : prev);
      } catch (e) { setCase((prev) => prev?.id === job.caseId ? { ...prev, queued: false, explainError: true } : prev); throw e; }
    }, (job) => caseRef.current === job.caseId);
  }, [online]);

  async function prepare() {
    setDownload(0); setDownloadError(null);
    try { await prepareDeviceModel((p) => setDownload(p)); }
    catch { setDownloadError(L.errFriendly); }
    finally { setDownload(null); const s = await deviceModelStatus(); setDevice(s); deviceRef.current = Promise.resolve(s); }
  }

  async function onFile(file) {
    if (!file) return;
    const id = crypto.randomUUID(), imageUrl = URL.createObjectURL(file);
    closeCase(); caseRef.current = id;
    setCase({ id, imageUrl, stage: 'reading' }); setSteps([]);
    const update = updateFor(id), step = stepFor(id);
    scrollTo({ top: 0, behavior: 'smooth' });
    const status = await deviceRef.current; // don't route on a stale "checking" state
    step('stepRead', 'active', { engine: 'device' });
    const t0 = performance.now();
    let ocr;
    try { ocr = await readImage(file); } catch { step('stepRead', 'failed'); update({ readError: true }); return; }
    if (ocr.text.replace(/\s+/g, '').length < 40) { step('stepRead', 'failed'); update({ readError: true }); return; } // blank or unreadable photo
    step('stepRead', 'done', { note: L.lines(ocr.lines.length), ms: performance.now() - t0, model: 'Tesseract OCR' });
    const map = new TokenMap();
    const base = regexRedact(ocr.text, map).text;
    update({ ocr, rawText: ocr.text, map, rule: findRule(ocr.text) });

    const review = (extra = {}) => {
      const suggestions = nameCandidates(base);
      update({ baseRedacted: base, suggestions, accepted: new Set(suggestions), stage: 'review', ...extra });
      step('stepHideRules', 'done', { engine: 'rules', note: L.foundN(map.entries().length) });
      step('stepReview', 'active', { engine: 'rules' });
    };

    if (status !== 'available') { review(); return; } // no on-device model: rules, then the person reviews names

    step('stepFacts', 'active', { engine: 'device' });
    const ex = await extractOnDevice(ocr.text).catch((e) => ({ error: e }));
    if (!ex.error) { update({ facts: ex.json, factsSource: ex.source, factsModel: ex.model, factsMs: ex.ms }); step('stepFacts', 'done', { ms: ex.ms, model: ex.model }); }
    else step('stepFacts', 'failed', { note: L.switching });
    step('stepHide', 'active', { engine: 'device' });
    const ent = await findEntitiesOnDevice(ocr.text).catch(() => null);
    if (!ent) { step('stepHide', 'failed'); review({ factsPending: !!ex.error }); return; } // let the person check names
    // Union with rule-based name suggestions: a model can miss a name; over-hiding costs less than a leak.
    // Then hide any leftover piece of a hidden name ("Mr. Whitcomb" after "Daniel Whitcomb").
    const redacted = tokenizeKnown(applyEntities(base, { ...ent.json, names: nameCandidates(base) }, map), map);
    update({ redacted, redactionMode: 'nano', stage: 'result' });
    step('stepHide', 'done', { note: L.protectedN(map.entries().length), ms: ent.ms, model: ent.model });
    if (ex.error) await findDeadlinesFromRedacted(redacted, id); // Nano couldn't extract: fall back on redacted text only
  }

  async function finishReview() {
    const names = c.suggestions.filter((s) => c.accepted.has(s));
    const redacted = tokenizeKnown(applyEntities(c.baseRedacted, { names }, c.map), c.map);
    update({ redacted, redactionMode: c.facts ? 'nano-review' : 'review', stage: 'result' });
    step('stepReview', 'done', { note: L.hiddenN(names.length) });
    if (c.facts) return;
    if (!online) { update({ factsError: true }); step('stepFactsRedacted', 'failed', { note: L.needsAI }); return; } // retried on reconnect
    await findDeadlinesFromRedacted(redacted, c.id);
  }

  // Back online with a letter still waiting for its deadline: try again (redacted text only).
  useEffect(() => { if (online && c?.factsError && !c.facts && c.redacted) findDeadlinesFromRedacted(c.redacted, c.id); }, [online]);

  async function findDeadlinesFromRedacted(redacted, id = caseRef.current) {
    const update = updateFor(id), step = stepFor(id);
    step('stepFactsRedacted', 'active', { engine: 'cloud' });
    update({ factsError: null });
    const ex = await extractFromRedacted(redacted).catch((e) => ({ error: e }));
    if (!ex.error) {
      update({ facts: ex.json, factsSource: ex.source, factsModel: ex.model, factsMs: ex.ms });
      step('stepFactsRedacted', 'done', { engine: ex.source === 'on_device' ? 'device' : 'cloud', ms: ex.ms, model: ex.model });
    } else { update({ factsError: true }); step('stepFactsRedacted', 'failed', { note: L.failedReach }); }
  }

  // Locate the source of the deadline in the photo so the person can confirm it.
  useEffect(() => {
    if (!c?.facts?.deadline || needsServed || !c.ocr || c.deadlineCrop !== undefined || !imgRef.current) return;
    const img = imgRef.current;
    const go = () => update({ deadlineCrop: cropLines(img, linesForDate(c.facts.deadline, c.ocr.lines), c.ocr.lines) });
    img.complete ? go() : img.addEventListener('load', go, { once: true });
  }, [c?.facts?.deadline, c?.ocr]);

  // Papers with a court-day rule and no printed date (a real summons never prints one): the deadline is
  // counted from the day they were served. A date the model "found" that isn't printed in the letter is ignored.
  const needsServed = !!(c?.rule && !c.rule.start && c.rule.afterService && c.facts
    && (!c.facts.deadline || linesForDate(c.facts.deadline, c.ocr?.lines || []).length === 0));
  const served = useMemo(() => (needsServed && c.servedOn ? deadlineFromService(c.rawText, c.servedOn, region) : null), [needsServed, c?.servedOn, c?.rawText, region]);
  const stated = needsServed ? served?.computed : (c?.confirmedDeadline || c?.facts?.deadline || null);
  // Recounts only papers whose deadline is set by a counting rule (landlord notices and court papers).
  const check = useMemo(() => (config.flag('deadline_check_enabled') && c?.rawText && stated && !needsServed && RECOUNT_TYPES.includes(c?.facts?.doc_type)
    ? doubleCheck(c.rawText, stated, region) : null), [c?.rawText, stated, region, needsServed, c?.facts?.doc_type]);
  // Headline and reminder use the EARLIER of the stated and recounted dates, to be safe.
  const deadline = check?.status === 'letter-later' ? check.computed : stated;
  const left = deadline ? daysUntil(deadline) : null;
  // Free-text facts written by Nano from the RAW letter are tokenized before anything can leave.
  const safeFacts = useMemo(() => (c?.facts && c?.redacted ? redactFacts(c.facts, c.map) : null), [c?.facts, c?.redacted]);
  const onDeviceFacts = c?.factsSource === 'on_device';
  const [translatedAction, translatedReason] = useDeviceTranslation(onDeviceFacts ? [c?.facts?.action, c?.facts?.deadline_reason] : [], lang);

  function buildJob() {
    return { caseId: c.id, redactedText: c.redacted, region, language: PROMPT_LANGUAGE[lang], langCode: lang,
      facts: { ...safeFacts, deadline: deadline || '', deadline_text: deadline ? formatLong(deadline, locale) : '', urgency: urgencyFor(c.facts?.doc_type, left),
        ...(served ? { deadline_basis: { counted_on_device: true, rule: `${served.rule.n} ${served.rule.kind} days after service`, served_on: formatLong(served.rule.start, locale) } } : {}),
        ...(check && check.status !== 'match' ? { deadline_recount: `By the letter's own counting rule the deadline would be ${formatLong(check.computed, locale)}.` } : {}) } };
  }

  async function explain() {
    const job = buildJob(), run = ++explainRun.current;
    const update = updateFor(c.id), step = stepFor(c.id);
    const live = (patch) => { if (explainRun.current === run) update(patch); }; // ignore an older, slower stream
    if (!online) { enqueue(job); update({ queued: true }); return; }
    update({ explaining: true, explainError: null, partial: null, explanation: null, explanationLang: lang, sentPrompt: explainRequest(job) }); step('stepExplain', 'active', { engine: 'cloud' });
    try {
      const r = await explainInCloud({ ...job, onPartial: (p) => live({ partial: p }) });
      live({ explanation: r.json, explanationSource: r.source, explanationModel: r.model, explanationMs: r.ms, explanationLang: lang, sentPrompt: r.prompt });
      if (explainRun.current === run) step('stepExplain', 'done', { ms: r.ms, model: r.model });
    } catch { live({ explainError: true }); if (explainRun.current === run) step('stepExplain', 'failed', { note: L.failedReach }); }
    finally { live({ explaining: false, partial: null }); }
  }

  // Changing the language after an answer (or during one) re-asks Gemini in the new language.
  useEffect(() => { if ((c?.explanation || c?.explaining) && c.explanationLang !== lang && online) explain(); }, [lang, online]);

  async function findHelp() {
    const update = updateFor(c.id), step = stepFor(c.id);
    update({ helpLoading: true, helpError: null, helpPartial: '', helpPlace: place.trim() }); step('stepHelp', 'active', { engine: 'cloud' });
    try {
      const r = await findOfficialHelp({ docType: c.facts.doc_type, region, place: place.trim(), language: PROMPT_LANGUAGE[lang], onPartial: (t) => update({ helpPartial: t }) });
      update({ help: r }); step('stepHelp', 'done', { ms: r.ms, model: `${r.model} + Google Search` });
    } catch { update({ helpError: true }); step('stepHelp', 'failed', { note: L.failedReach }); }
    finally { update({ helpLoading: false }); }
  }

  const restore = (s) => (c?.map ? c.map.restore(s || '') : s);
  const A = strings(c?.explanationLang || lang); // headings follow the language the answer was written in
  const catLabel = (token) => L.cat[token.replace(/[{}]/g, '').replace(/_\d+$/, '')] || L.cat.other;
  const docLabel = (k) => L.docType[k] || L.docType.other;
  const docType = c?.facts?.doc_type || null;

  // What the voice reads: the REDACTED answer, each placeholder spoken as a plain word ("Name", "Address").
  const spokenAnswer = c?.explanation ? [c.explanation.headline, c.explanation.what_it_means, c.explanation.deadline_explained, ...c.explanation.next_steps]
    .join('. ').replace(/\{[A-Z]+_\d+\}/g, (t) => A.cat[t.replace(/[{}]/g, '').replace(/_\d+$/, '')] || A.cat.other) : '';

  function downloadReminder() {
    const ics = reminderIcs(deadline, 'Respond to your letter (Plainsight reminder)');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'plainsight-reminder.ics'; a.click();
  }

  const langOptions = LANGS.map((l) => ({ value: l.code, label: l.name, lang: l.code }));
  const pickLang = (code) => { warmTranslator(code); setLang(code); }; // runs inside the click: Chrome allows the translator download
  const pickFile = (e) => { onFile(e.target.files[0]); e.target.value = ''; };
  const deviceLabel = device === 'available' ? L.aiReady : device === 'checking' ? L.aiChecking : L.aiMissing;
  const canned = (t) => L.canned?.[t] || t; // fixed safety phrases from code are translated here
  const reasonText = (translatedReason || (c?.facts?.deadline_reason ? canned(restore(c.facts.deadline_reason)) : L.respond)).replace(/[.\s]+$/, '').replace(/^./, (x) => x.toUpperCase());
  const showDeadlineCard = c?.facts && (!needsServed || served);

  return (
    <div className="app">
      <a className="skip-link" href="#main">Skip to content</a>
      <header>
        <button className="brand" onClick={goHome} aria-label="Plainsight home"><Logo /> <span>Plainsight</span></button>
        <div className="status">
          <Picker className="lang" label={L.language} hideLabel icon="translate" value={lang} options={langOptions} onChange={pickLang} />
          <span className={`pill ${online ? 'ok' : 'off'}`}><Icon name={online ? 'wifi' : 'wifiOff'} />{online ? L.online : L.offline}</span>
          <span className={`pill ${device === 'available' ? 'ok' : 'info'}`} title={device === 'available' ? L.onDeviceTitle : L.aiMissingTitle}>
            <Icon name={device === 'available' ? 'chip' : 'shield'} />{deviceLabel}</span>
        </div>
      </header>

      {(device === 'downloadable' || device === 'downloading') && (
        <div className="banner" role="status">
          <div><b>{L.bannerTitle}</b> {L.bannerText}{downloadError && <span className="error"> {downloadError}</span>}</div>
          <button onClick={prepare} disabled={download !== null}>{download !== null ? L.downloading(Math.round(download * 100)) : L.download}</button>
        </div>
      )}

      {shareCode && <CaseworkerView code={shareCode} L={L} locale={locale} catLabel={catLabel} docLabel={docLabel} onHome={goHome} />}

      {!shareCode && !c && (
        <main id="main" className="home">
          <div className="hero">
            <div className="hero-copy">
              <p className="eyebrow">{L.tagline}</p>
              <h1>{L.h1}</h1>
              <p className="lede">{L.lede[0]}<b>{L.lede[1]}</b>{L.lede[2]}</p>
            </div>
            <HeroArt />
          </div>
          <div className="drop">
            <span className="big">{L.upload}</span>
            <div className="drop-buttons">
              <label className="btn primary"><input type="file" accept="image/*" capture="environment" onChange={pickFile} /><Icon name="camera" />{L.takePhoto}</label>
              <label className="btn"><input type="file" accept="image/*" onChange={pickFile} /><Icon name="upload" />{L.chooseFile}</label>
            </div>
            <span className="small">{L.uploadHint}</span>
          </div>
          <div className="samples">
            <span className="muted">{L.samplesLabel}</span>
            {SAMPLES.map((s, i) => <button key={s.id} onClick={async () => onFile(await sampleFile(s))}><Icon name="doc" />{L.samples[i]}</button>)}
          </div>
          <HowItWorks L={L} />
        </main>
      )}

      {!shareCode && c && (
        <main id="main" className="case">
          <div className="topbar">
            <button className="link" onClick={closeCase}>{L.newLetter}</button>
            <Picker className="region" label={L.region} icon="pin" value={region} options={REGIONS.map((r) => ({ value: r, label: r }))} onChange={setRegion} />
          </div>
          <img ref={imgRef} src={c.imageUrl} alt="" className="hidden-source" />
          <Steps steps={steps} L={L} />
          {c.readError && <p className="error" role="alert">{L.readFailed}</p>}

          {c.stage === 'review' && (
            <section className="card enter">
              <h2>{L.reviewTitle}</h2>
              <p className="muted">{L.reviewText}</p>
              <div className="chips">{c.suggestions.map((s) => (
                <button key={s} aria-pressed={c.accepted.has(s)} className={`chip ${c.accepted.has(s) ? 'on' : ''}`}
                  onClick={() => update((p) => { const a = new Set(p.accepted); a.has(s) ? a.delete(s) : a.add(s); return { accepted: a }; })}>
                  {c.accepted.has(s) && <Icon name="lock" />}{s}</button>))}
              </div>
              <form className="add-detail" onSubmit={(e) => { e.preventDefault(); const v = extra.trim(); if (v.length > 2) { update((p) => ({ suggestions: [...new Set([...p.suggestions, v])], accepted: new Set([...p.accepted, v]) })); setExtra(''); } }}>
                <label htmlFor="add-detail">{L.addDetail}</label>
                <input id="add-detail" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={L.addDetailHint} autoComplete="off" />
                <button type="submit">{L.addBtn}</button>
              </form>
              <button className="primary" onClick={finishReview}>{L.continue}</button>
            </section>
          )}

          {c.factsError && !c.facts && (
            <section className="card enter" role="alert">
              <p>{L.retryText}</p>
              <button className="primary" onClick={() => findDeadlinesFromRedacted(c.redacted)}>{L.retry}</button>
            </section>
          )}

          {needsServed && c.stage === 'result' && <ServedCard key={c.id} L={L} locale={locale} value={c.servedOn} onSave={(d) => update({ servedOn: d })} />}

          {showDeadlineCard && (
            <section className={`card deadline enter ${left !== null && left <= 3 ? 'urgent' : ''}`} aria-labelledby="due-title">
              <div className="row"><span className="kicker">{docLabel(docType)}</span>
                {served ? <Badge source="rules" L={L} /> : <Badge source={c.factsSource} model={c.factsModel} ms={c.factsMs} L={L} />}</div>
              {deadline ? <>
                <h2 id="due-title" className="due">{left < 0 ? L.passed(-left) : left === 0 ? L.dueToday : L.daysLeft(left)}</h2>
                <p className="date">{reasonText} {L.by} <b>{formatLong(deadline, locale)}</b></p>
                {served && <p className="fine">{L.servedFrom(formatLong(served.rule.start, locale))}</p>}
                {check?.status === 'letter-later' && <p className="fine">{L.usingEarlier}</p>}
              </> : <h2 id="due-title" className="due calm">{L.noDeadline}</h2>}
              {c.facts.amount_due && Number(c.facts.amount_due) > 0 && <p className="amount">{L.amount}: <b>{Number(c.facts.amount_due).toLocaleString(locale, { style: 'currency', currency: 'USD' })}</b></p>}
              <p>{translatedAction || canned(restore(c.facts.action))}{translatedAction && <span className="fine"> · {L.translatedOnDevice}</span>}</p>
              {deadline && !served && c.deadlineCrop !== undefined && c.confirmed === undefined && (
                <div className="confirm">
                  <p className="muted">{L.confirmQ}</p>
                  {c.deadlineCrop ? <img src={c.deadlineCrop} alt={L.confirmQ} /> : <p className="muted">{L.cropMissing}</p>}
                  <div className="row">
                    <button className="primary" onClick={() => update({ confirmed: true })}><Icon name="check" />{L.yes}</button>
                    <button onClick={() => update({ confirmed: false })}>{L.fix}</button>
                  </div>
                </div>
              )}
              {c.confirmed === false && (
                <div className="confirm"><label>{L.correctDate} <input type="date" defaultValue={stated} onChange={(e) => update({ confirmedDeadline: e.target.value })} /></label>
                  <button className="primary" onClick={() => update({ confirmed: true })}>{L.save}</button></div>
              )}
              {(c.confirmed || served) && deadline && <button onClick={downloadReminder}><Icon name="calendar" />{L.reminder}</button>}
            </section>
          )}

          {(check || served) && <DeadlineCheck check={check || served} L={L} locale={locale} />}

          {(docType === 'eviction_notice' || docType === 'court_summons') && <Rights docType={docType} L={L} langName={PROMPT_LANGUAGE[lang]} locale={locale} />}

          {c.redacted && (
            <section className="card ledger enter" aria-labelledby="ledger-title">
              <div className="row">
                <h2 id="ledger-title"><Icon name="shield" />{L.ledgerTitle}</h2>
                <span className="muted small">{c.redactionMode === 'nano' ? L.modeNano : c.redactionMode === 'rules' ? L.modeRules : L.modeReview}</span>
              </div>
              <p>{L.ledgerIntro}</p>
              <AnimatedLedger raw={c.rawText} entries={c.map.entries()} label={catLabel} L={L} />
              <p className="fine">{L.ledgerKeep}</p>
            </section>
          )}

          {c.redacted && c.facts && (!needsServed || served) && (
            <section className="card explain enter" aria-labelledby="explain-title">
              <h2 id="explain-title"><Icon name="spark" />{L.explainTitle}</h2>
              <div className="row controls">
                <Picker label={L.language} icon="translate" value={lang} options={langOptions} onChange={pickLang} />
              </div>
              <SentView L={L} prompt={c.sentPrompt || explainRequest(buildJob())} entries={c.map.entries()} catLabel={catLabel} sent={!!c.explanation} />
              {!c.explanation && !c.queued && !c.explaining && (
                <button className="primary" onClick={explain}><Icon name="cloudUp" />{online ? L.sendExplain : L.queue}</button>
              )}
              {c.explaining && (
                <div className="answer streaming" aria-busy="true">
                  <div className="row"><span className="badge cloud"><Icon name="cloud" />{modelName('in_cloud')} · {L.writing}</span></div>
                  {c.partial?.headline ? <h3>{restore(c.partial.headline)}<span className="caret" /></h3> : <div className="skeleton" aria-hidden="true"><span /><span /><span /></div>}
                  {c.partial?.what_it_means && <p>{restore(c.partial.what_it_means)}</p>}
                  {c.partial?.deadline_explained && <p><b>{L.aDeadline}:</b> {restore(c.partial.deadline_explained)}</p>}
                </div>
              )}
              {c.queued && <p className="queued" role="status">{L.queued}</p>}
              {c.explainError && <p className="error" role="alert">{L.errFriendly}</p>}
              {c.explanation && (
                <div className="answer enter" lang={c.explanationLang}>
                  <div className="row"><Badge source={c.explanationSource} model={c.explanationModel} ms={c.explanationMs} L={L} /><Listen text={spokenAnswer} langName={PROMPT_LANGUAGE[c.explanationLang || lang]} locale={(LANGS.find((l) => l.code === (c.explanationLang || lang)) || LANGS[0]).locale} L={A} /></div>
                  <h3>{restore(c.explanation.headline)}</h3>
                  <p>{restore(c.explanation.what_it_means)}</p>
                  <p><b>{A.aDeadline}:</b> {restore(c.explanation.deadline_explained)}</p>
                  <h4>{A.aOptions}</h4>
                  <ul>{c.explanation.options.map((o, i) => <li key={i}><b>{restore(o.title)}</b> — {restore(o.detail)}</li>)}</ul>
                  <h4>{A.aNext}</h4>
                  <ol>{c.explanation.next_steps.map((s, i) => <li key={i}>{restore(s)}</li>)}</ol>
                  <h4>{A.aHelp}</h4>
                  <ul>{c.explanation.get_help.map((s, i) => <li key={i}>{restore(s)}</li>)}</ul>
                  <p className="fine">{restore(c.explanation.caution)} {A.restored}</p>
                  {config.flag('grounding_enabled') && !c.help && <div className="help-ask">
                    <label className="place">{L.placeLabel}<input value={place} onChange={(e) => setPlace(e.target.value)} placeholder={L.placeHint} /></label>
                    <button disabled={c.helpLoading || !online} onClick={findHelp}><Icon name="search" />{c.helpLoading ? L.searching : L.findHelp(region)}</button>
                  </div>}
                  {c.helpLoading && c.helpPartial && <div className="help"><HelpText text={c.helpPartial} /></div>}
                  {c.helpError && <p className="error" role="alert">{L.errFriendly}</p>}
                  {c.help && (
                    <div className="help enter">
                      <div className="row"><h4>{L.officialHelp}</h4><Badge source={c.help.source} model={`${c.help.model} + Google Search`} ms={c.help.ms} L={L} /></div>
                      <p className="fine">{L.searchedWith} “{docLabel(c.facts.doc_type)}”, {c.helpPlace ? `${c.helpPlace}, ` : ''}{region}</p>
                      <HelpText text={c.help.text} />
                      <p className="fine">{L.helpNote}</p>
                      {c.help.sources.length > 0 && <ul className="sources">{c.help.sources.map((s) => <li key={s.uri}><a href={s.uri} target="_blank" rel="noreferrer">{s.title}</a></li>)}</ul>}
                      {c.help.searchEntryPointHtml && <iframe className="suggestions" title="Google Search suggestions" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={c.help.searchEntryPointHtml} />}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {c.redacted && safeFacts && config.flag('caseworker_share_enabled') && (
            <ShareCard L={L} payload={{ redactedText: c.redacted, entries: c.map.entries(), facts: { ...safeFacts, deadline: deadline || '' }, recount: check, region, lang }} />
          )}
        </main>
      )}
      <footer>
        <p>{L.footer}</p>
        {!shareCode && config.flag('caseworker_share_enabled') && (
          <form className="open-share" onSubmit={(e) => { e.preventDefault(); const code = openCode.replace(/\s+/g, '').toUpperCase(); if (/^[A-HJ-NP-Z2-9]{10}$/.test(code)) { history.pushState(null, '', `/c/${code}`); setShareCode(code); } }}>
            <label htmlFor="open-code">{L.openFooter}</label>
            <input id="open-code" value={openCode} onChange={(e) => setOpenCode(e.target.value)} placeholder="ABCDE 23456" maxLength={12} autoComplete="off" />
            <button type="submit">{L.openBtn}</button>
          </form>
        )}
      </footer>
    </div>
  );
}

