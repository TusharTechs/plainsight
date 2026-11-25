import { useEffect, useMemo, useRef, useState } from 'react';
import { readImage, cropLines } from './core/ocr.js';
import { regexRedact, applyEntities, nameCandidates, TokenMap } from './core/redact.js';
import { deviceModelStatus, prepareDeviceModel, extractOnDevice, findEntitiesOnDevice, extractFromRedacted, explainInCloud, findOfficialHelp, urgencyFor } from './core/ai.js';
import { daysUntil, formatLong, linesForDate, reminderIcs } from './core/dates.js';
import { enqueue, drain, pending } from './core/queue.js';
import { doubleCheck } from './core/deadlineCheck.js';
import { SAMPLES, sampleFile } from './core/samples.js';
import { config } from './core/firebase.js';
import { LANGS, t as strings } from './i18n.js';
import { Logo, HeroArt, HowItWorks, Badge, Steps, AnimatedLedger, DeadlineCheck, ShareCard, CaseworkerView } from './components.jsx';

const REGIONS = ['California', 'New York', 'Texas', 'Illinois', 'Other US state'];
const PROMPT_LANGUAGE = { en: 'English', es: 'Spanish', hi: 'Hindi', zh: 'Simplified Chinese', vi: 'Vietnamese' };
const savedLang = () => { try { return localStorage.getItem('plainsight.lang') || 'en'; } catch { return 'en'; } };

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off); return () => { removeEventListener('online', on); removeEventListener('offline', off); }; }, []);
  return online;
}

export default function App() {
  const online = useOnline();
  const [lang, setLang] = useState(savedLang);
  const L = useMemo(() => strings(lang), [lang]);
  const locale = (LANGS.find((l) => l.code === lang) || LANGS[0]).locale;
  const [device, setDevice] = useState('checking');
  const [download, setDownload] = useState(null);
  const [c, setCase] = useState(null); // the current letter
  const [steps, setSteps] = useState([]);
  const [region, setRegion] = useState('California');
  const [showSent, setShowSent] = useState(false);
  const [place, setPlace] = useState('');
  const imgRef = useRef(null);
  const [shareCode, setShareCode] = useState(() => location.pathname.match(/^\/c\/([A-HJ-NP-Z2-9]{10})$/i)?.[1]?.toUpperCase() || null);
  const [openCode, setOpenCode] = useState('');
  const goHome = () => { setShareCode(null); setCase(null); history.pushState(null, '', '/'); };
  const update = (patch) => setCase((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  const step = (key, state, extra = {}) => setSteps((s) => {
    const i = s.findIndex((x) => x.key === key);
    const n = { ...(i >= 0 ? s[i] : {}), key, label: L[key], state, ...extra };
    if (i < 0) return [...s, n]; const o = [...s]; o[i] = n; return o;
  });

  useEffect(() => { deviceModelStatus().then(setDevice); }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    try { localStorage.setItem('plainsight.lang', lang); } catch { /* storage unavailable */ }
    setSteps((s) => s.map((x) => ({ ...x, label: L[x.key] })));
  }, [lang]);

  // When connectivity returns, send any explanation requests that were queued offline (redacted text only).
  useEffect(() => {
    if (!online || !pending().length) return;
    drain(async (job) => {
      const r = await explainInCloud(job);
      setCase((prev) => prev?.id === job.caseId ? { ...prev, explanation: r.json, explanationSource: r.source, explanationLang: job.langCode, queued: false } : prev);
    });
  }, [online]);

  async function prepare() {
    setDownload(0);
    try { await prepareDeviceModel((p) => setDownload(p)); } finally { setDownload(null); setDevice(await deviceModelStatus()); }
  }

  async function onFile(file) {
    if (!file) return;
    const id = crypto.randomUUID(), imageUrl = URL.createObjectURL(file);
    setCase({ id, imageUrl, stage: 'reading' }); setSteps([]); setShowSent(false);
    scrollTo({ top: 0, behavior: 'smooth' });
    step('stepRead', 'active', { engine: 'device' });
    const t0 = performance.now();
    const ocr = await readImage(file);
    step('stepRead', 'done', { note: L.lines(ocr.lines.length), ms: performance.now() - t0 });
    const map = new TokenMap();
    const base = regexRedact(ocr.text, map).text;
    update({ ocr, rawText: ocr.text, map });

    if (device === 'available') {
      step('stepFacts', 'active', { engine: 'device' });
      const ex = await extractOnDevice(ocr.text).catch((e) => ({ error: e }));
      if (!ex.error) { update({ facts: ex.json, factsSource: ex.source }); step('stepFacts', 'done', { ms: ex.ms }); }
      else step('stepFacts', 'failed');
      step('stepHide', 'active', { engine: 'device' });
      const ent = await findEntitiesOnDevice(ocr.text).catch(() => null);
      // Union with rule-based name suggestions: a model can miss a name; over-hiding costs less than a leak.
      const redacted = applyEntities(base, { ...(ent?.json || {}), names: nameCandidates(base) }, map);
      update({ redacted, redactionMode: ent ? 'nano' : 'rules', stage: 'result' });
      step('stepHide', 'done', { note: L.protectedN(map.entries().length), ms: ent?.ms });
    } else {
      // No on-device model: deterministic redaction, then the user reviews suggested names.
      const suggestions = nameCandidates(base);
      update({ baseRedacted: base, suggestions, accepted: new Set(suggestions), stage: 'review' });
      step('stepHideRules', 'done', { engine: 'rules', note: L.foundN(map.entries().length) });
      step('stepReview', 'active', { engine: 'rules' });
    }
  }

  async function finishReview() {
    const names = c.suggestions.filter((s) => c.accepted.has(s));
    const redacted = applyEntities(c.baseRedacted, { names }, c.map);
    update({ redacted, redactionMode: 'review', stage: 'result' });
    step('stepReview', 'done', { note: L.hiddenN(names.length) });
    if (!online) { step('stepFactsRedacted', 'failed', { note: L.needsAI }); return; }
    await findDeadlinesFromRedacted(redacted);
  }

  async function findDeadlinesFromRedacted(redacted) {
    step('stepFactsRedacted', 'active', { engine: 'cloud' });
    update({ factsError: null });
    const ex = await extractFromRedacted(redacted).catch((e) => ({ error: e }));
    if (!ex.error) {
      update({ facts: ex.json, factsSource: ex.source });
      step('stepFactsRedacted', 'done', { engine: ex.source === 'on_device' ? 'device' : 'cloud', ms: ex.ms });
    } else { update({ factsError: true }); step('stepFactsRedacted', 'failed', { note: L.failedReach }); }
  }

  // Locate the source of the deadline in the photo so the user can confirm it.
  useEffect(() => {
    if (!c?.facts?.deadline || !c.ocr || c.deadlineCrop !== undefined || !imgRef.current) return;
    const img = imgRef.current;
    const go = () => update({ deadlineCrop: cropLines(img, linesForDate(c.facts.deadline, c.ocr.lines)) });
    img.complete ? go() : img.addEventListener('load', go, { once: true });
  }, [c?.facts?.deadline, c?.ocr]);

  const deadline = c?.confirmedDeadline || c?.facts?.deadline;
  const left = deadline ? daysUntil(deadline) : null;
  const check = useMemo(() => (config.flag('deadline_check_enabled') && c?.rawText && c?.facts?.deadline
    ? doubleCheck(c.rawText, c.facts.deadline, region) : null), [c?.rawText, c?.facts?.deadline, region]);

  async function explain() {
    // The weekday/date wording is computed on the device, so the model never has to do date arithmetic.
    const job = { caseId: c.id, redactedText: c.redacted, region, language: PROMPT_LANGUAGE[lang], langCode: lang,
      facts: { ...c.facts, deadline, deadline_text: deadline ? formatLong(deadline, locale) : '', urgency: urgencyFor(c.facts?.doc_type, left),
        ...(check && check.status !== 'match' ? { deadline_recount: `By the letter's own counting rule the deadline would be ${formatLong(check.computed, locale)} (quote this date exactly); advise acting by the earlier date and showing this to legal aid.` } : {}) } };
    if (!online) { enqueue(job); update({ queued: true }); return; }
    update({ explaining: true }); step('stepExplain', 'active', { engine: 'cloud' });
    try { const r = await explainInCloud(job); update({ explanation: r.json, explanationSource: r.source, explanationLang: lang }); step('stepExplain', 'done', { ms: r.ms }); }
    catch (e) { update({ explainError: String(e.message || e) }); step('stepExplain', 'failed', { note: L.failedReach }); }
    finally { update({ explaining: false }); }
  }

  async function findHelp() {
    update({ helpLoading: true, helpPlace: place.trim() }); step('stepHelp', 'active', { engine: 'cloud' });
    try { const r = await findOfficialHelp({ docType: c.facts.doc_type, region, place: place.trim(), language: PROMPT_LANGUAGE[lang] }); update({ help: r }); step('stepHelp', 'done', { ms: r.ms }); }
    catch (e) { update({ helpError: String(e.message || e) }); step('stepHelp', 'failed', { note: L.failedReach }); }
    finally { update({ helpLoading: false }); }
  }

  const restore = (s) => (c?.map ? c.map.restore(s || '') : s);
  const A = strings(c?.explanationLang || lang); // headings follow the language the answer was written in
  const catLabel = (token) => L.cat[token.replace(/[{}]/g, '').replace(/_\d+$/, '')] || L.cat.other;
  const docLabel = (k) => L.docType[k] || L.docType.other;

  function speak() {
    const e = c.explanation; if (!e) return;
    const u = new SpeechSynthesisUtterance([e.headline, e.what_it_means, e.deadline_explained, ...e.next_steps].map(restore).join('. '));
    u.lang = (LANGS.find((l) => l.code === (c.explanationLang || lang)) || LANGS[0]).locale;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  function downloadReminder() {
    const ics = reminderIcs(deadline, 'Respond to your letter (Plainsight reminder)');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'plainsight-reminder.ics'; a.click();
  }

  return (
    <div className="app">
      <a className="skip-link" href="#main">Skip to content</a>
      <header>
        <button className="brand" onClick={goHome} aria-label="Plainsight home"><Logo /> Plainsight</button>
        <div className="status">
          <label className="lang"><span className="sr-only">{L.language}</span>
            <select value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
          </label>
          <span className={`pill ${online ? 'ok' : 'off'}`}>{online ? L.online : L.offline}</span>
          <span className={`pill ${device === 'available' ? 'ok' : 'warn'}`}>{device === 'available' ? L.aiReady : device === 'checking' ? L.aiChecking : L.aiMissing}</span>
        </div>
      </header>

      {(device === 'downloadable' || device === 'downloading') && (
        <div className="banner" role="status">
          <div><b>{L.bannerTitle}</b> {L.bannerText}</div>
          <button onClick={prepare} disabled={download !== null}>{download !== null ? L.downloading(Math.round(download * 100)) : L.download}</button>
        </div>
      )}

      {shareCode && <CaseworkerView code={shareCode} L={L} locale={locale} catLabel={catLabel} docLabel={docLabel} onHome={goHome} />}

      {!shareCode && !c && (
        <main id="main" className="home">
          <div className="hero">
            <div>
              <p className="eyebrow">{L.tagline}</p>
              <h1>{L.h1}</h1>
              <p className="lede">{L.lede[0]}<b>{L.lede[1]}</b>{L.lede[2]}</p>
            </div>
            <HeroArt />
          </div>
          <label className="drop">
            <input type="file" accept="image/*" capture="environment" onChange={(e) => onFile(e.target.files[0])} />
            <span className="big">📄 {L.upload}</span>
            <span className="small">{L.uploadHint}</span>
          </label>
          <div className="samples">
            <span className="muted">{L.samplesLabel}</span>
            {SAMPLES.map((s, i) => <button key={s.id} onClick={async () => onFile(await sampleFile(s))}>{L.samples[i]}</button>)}
          </div>
          <HowItWorks L={L} />
          {config.flag('caseworker_share_enabled') && (
            <div className="open-share">
              <b>{L.openTitle}</b> <span className="muted">{L.openText}</span>
              <form onSubmit={(e) => { e.preventDefault(); const code = openCode.replace(/\s+/g, '').toUpperCase(); if (/^[A-HJ-NP-Z2-9]{10}$/.test(code)) { history.pushState(null, '', `/c/${code}`); setShareCode(code); } }}>
                <label className="sr-only" htmlFor="open-code">{L.openCode}</label>
                <input id="open-code" value={openCode} onChange={(e) => setOpenCode(e.target.value)} placeholder="ABCDE 23456" maxLength={12} autoComplete="off" />
                <button type="submit">{L.openBtn}</button>
              </form>
            </div>
          )}
        </main>
      )}

      {!shareCode && c && (
        <main id="main" className="case">
          <div className="topbar"><button className="link" onClick={() => setCase(null)}>{L.newLetter}</button></div>
          <img ref={imgRef} src={c.imageUrl} alt="" className="hidden-source" />
          <Steps steps={steps} L={L} />

          {c.stage === 'review' && (
            <section className="card enter">
              <h2>{L.reviewTitle}</h2>
              <p className="muted">{L.reviewText}</p>
              <div className="chips">{c.suggestions.map((s) => (
                <button key={s} aria-pressed={c.accepted.has(s)} className={`chip ${c.accepted.has(s) ? 'on' : ''}`}
                  onClick={() => update((p) => { const a = new Set(p.accepted); a.has(s) ? a.delete(s) : a.add(s); return { accepted: a }; })}>
                  {c.accepted.has(s) ? '🔒 ' : ''}{s}</button>))}
              </div>
              <button className="primary" onClick={finishReview}>{L.continue}</button>
            </section>
          )}

          {c.factsError && !c.facts && (
            <section className="card enter" role="alert">
              <p>{L.retryText}</p>
              <button className="primary" onClick={() => findDeadlinesFromRedacted(c.redacted)}>{L.retry}</button>
            </section>
          )}

          {c.facts && (
            <section className={`card deadline enter ${left !== null && left <= 3 ? 'urgent' : ''}`} aria-labelledby="due-title">
              <div className="row"><span className="kicker">{docLabel(c.facts.doc_type)}</span><Badge source={c.factsSource} L={L} /></div>
              {deadline ? <>
                <h2 id="due-title" className="due">{left < 0 ? L.passed(-left) : left === 0 ? L.dueToday : L.daysLeft(left)}</h2>
                <p className="date">{(c.facts.deadline_reason || L.respond).replace(/[.\s]+$/, '').replace(/^./, (x) => x.toUpperCase())} {L.by} <b>{formatLong(deadline, locale)}</b></p>
              </> : <h2 id="due-title" className="due calm">{L.noDeadline}</h2>}
              {c.facts.amount_due && Number(c.facts.amount_due) > 0 && <p className="amount">{L.amount}: <b>{Number(c.facts.amount_due).toLocaleString(locale, { style: 'currency', currency: 'USD' })}</b></p>}
              <p>{c.facts.action}</p>
              {deadline && c.deadlineCrop !== undefined && c.confirmed === undefined && (
                <div className="confirm">
                  <p className="muted">{L.confirmQ}</p>
                  {c.deadlineCrop ? <img src={c.deadlineCrop} alt={L.confirmQ} /> : <p className="muted">{L.cropMissing}</p>}
                  <div className="row">
                    <button className="primary" onClick={() => update({ confirmed: true })}>{L.yes}</button>
                    <button onClick={() => update({ confirmed: false })}>{L.fix}</button>
                  </div>
                </div>
              )}
              {c.confirmed === false && (
                <div className="confirm"><label>{L.correctDate} <input type="date" defaultValue={deadline} onChange={(e) => update({ confirmedDeadline: e.target.value })} /></label>
                  <button className="primary" onClick={() => update({ confirmed: true })}>{L.save}</button></div>
              )}
              {c.confirmed && deadline && <button onClick={downloadReminder}>{L.reminder}</button>}
            </section>
          )}

          {check && <DeadlineCheck check={check} L={L} locale={locale} />}

          {c.redacted && (
            <section className="card ledger enter" aria-labelledby="ledger-title">
              <div className="row">
                <h2 id="ledger-title">{L.ledgerTitle}</h2>
                <span className="muted small">{c.redactionMode === 'nano' ? L.modeNano : c.redactionMode === 'review' ? L.modeReview : L.modeRules}</span>
              </div>
              <p>{L.ledgerIntro}</p>
              <AnimatedLedger raw={c.rawText} entries={c.map.entries()} label={catLabel} L={L} />
              <button className="link" aria-expanded={showSent} onClick={() => setShowSent((o) => !o)}>{showSent ? L.hideSent : L.showSent}</button>
              {showSent && <pre className="doc sent">{c.redacted.split(/(\{[A-Z]+_\d+\})/g).map((part, i) => /^\{[A-Z]+_\d+\}$/.test(part)
                ? <mark key={i} className="token">{catLabel(part)}</mark> : part)}</pre>}
              <p className="fine">{L.ledgerKeep}</p>
            </section>
          )}

          {c.redacted && c.facts && config.flag('caseworker_share_enabled') && (
            <ShareCard L={L} payload={{ redactedText: c.redacted, entries: c.map.entries(), facts: { ...c.facts, deadline }, recount: check, region, lang }} />
          )}

          {c.redacted && c.facts && (
            <section className="card explain enter" aria-labelledby="explain-title">
              <h2 id="explain-title">{L.explainTitle}</h2>
              <div className="row controls">
                <label>{L.language} <select value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label>
                <label>{L.region} <select value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label>
              </div>
              {!c.explanation && !c.queued && (
                <button className="primary" onClick={explain} disabled={c.explaining}>{c.explaining ? L.explaining : online ? L.sendExplain : L.queue}</button>
              )}
              {c.explaining && <div className="skeleton" aria-hidden="true"><span /><span /><span /></div>}
              {c.queued && <p className="queued" role="status">{L.queued}</p>}
              {c.explainError && <p className="error" role="alert">{c.explainError}</p>}
              {c.explanation && (
                <div className="answer enter" lang={c.explanationLang}>
                  <div className="row"><Badge source={c.explanationSource} L={L} /><button className="link" onClick={speak}>🔊 {A.read}</button></div>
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
                  {config.flag('grounding_enabled') && !c.help && <>
                    <label className="place">{L.placeLabel}<input value={place} onChange={(e) => setPlace(e.target.value)} placeholder={L.placeHint} /></label>
                    <button disabled={c.helpLoading || !online} onClick={findHelp}>{c.helpLoading ? L.searching : L.findHelp(region)}</button>
                  </>}
                  {c.helpError && <p className="error" role="alert">{c.helpError}</p>}
                  {c.help && (
                    <div className="help enter">
                      <div className="row"><h4>{L.officialHelp}</h4><span className="fine">{L.searchedWith} “{docLabel(c.facts.doc_type)}”, {c.helpPlace ? `${c.helpPlace}, ` : ''}{region}</span></div>
                      <p className="helptext">{c.help.text}</p>
                      <p className="fine">{L.helpNote}</p>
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
      <footer>{L.footer}</footer>
    </div>
  );
}
