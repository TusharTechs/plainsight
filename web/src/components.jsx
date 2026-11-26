import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { wordRe } from './core/redact.js';
import { config } from './core/firebase.js';

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Small stroke icon set (24px grid, inherits currentColor). Replaces emoji so the UI reads the same everywhere.
const PATHS = {
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
  cloud: 'M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.2 9.6 4.2 4.2 0 0 0 7 18z',
  cloudUp: 'M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.2 9.6 4.2 4.2 0 0 0 7 18zM12 16v-5M9.5 13.5 12 11l2.5 2.5',
  chip: 'M8 8h8v8H8zM10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3',
  rule: 'M4 7h10M4 12h16M4 17h7M17 5v4M15 7h4',
  shield: 'M12 3 5 6v5c0 4.4 3 8.3 7 10 4-1.7 7-5.6 7-10V6z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  upload: 'M12 15V4M8 8l4-4 4 4M5 15v5h14v-5',
  doc: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 12h5M9.5 16h5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  calendar: 'M5 6h14v14H5zM5 10h14M9 4v4M15 4v4',
  volume: 'M5 10v4h3l4 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
  check: 'M5 12.5 10 17 19 7',
  warn: 'M12 4 3 20h18zM12 10v4M12 17v.5',
  share: 'M8 12h8M14 8l4 4-4 4M6 5v14',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  pin: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  wifi: 'M3 9a13 13 0 0 1 18 0M6 12.5a8.5 8.5 0 0 1 12 0M9 16a4 4 0 0 1 6 0M12 19.5v.01',
  wifiOff: 'M3 3l18 18M9 16a4 4 0 0 1 6 0M6 12.5a8.5 8.5 0 0 1 5-2.4M3 9a13 13 0 0 1 4-2.6M17 10.8a8.5 8.5 0 0 1 1 1.7M14 6.3A13 13 0 0 1 21 9M12 19.5v.01',
  translate: 'M4 5h9M8.5 3v2M6 5c.6 3.5 2.6 6.3 5.5 8M11 5c-.8 4-3.4 7-7 8.5M13 21l4-10 4 10M14.5 17.5h5',
  scale: 'M12 4v16M8 20h8M5 7h14M5 7l-2.5 6a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
export function Icon({ name, size = 18, className = '' }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
  );
}

/** Site-styled dropdown (replaces the OS menu). Accessible listbox: Enter/Space/arrows open it, arrows move,
 *  Enter/Space choose, Escape or Tab close, a click outside closes. */
export function Picker({ label, value, options, onChange, icon, hideLabel = false, className = '' }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId(), root = useRef(null), btn = useRef(null), items = useRef([]);
  const current = options.find((o) => o.value === value) || options[0];
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  useEffect(() => { if (open) items.current[active]?.focus(); }, [open, active]);
  const show = () => { setActive(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  const choose = (o) => { setOpen(false); btn.current?.focus(); if (o.value !== value) onChange(o.value); };
  const onListKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btn.current?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  };
  return (
    <div className={`picker ${open ? 'open' : ''} ${className}`} ref={root}>
      {!hideLabel && <span className="picker-label" id={`${id}-l`}>{label}</span>}
      <button type="button" ref={btn} className="picker-btn" aria-haspopup="listbox" aria-expanded={open}
        aria-label={hideLabel ? `${label}: ${current.label}` : undefined} aria-labelledby={hideLabel ? undefined : `${id}-l ${id}-b`} id={`${id}-b`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); } }}>
        {icon && <Icon name={icon} size={16} />}<span>{current.label}</span><svg className="chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <ul className="picker-menu" role="listbox" aria-label={label} onKeyDown={onListKey}>
          {options.map((o, i) => (
            <li key={o.value} role="option" tabIndex={-1} aria-selected={o.value === value} lang={o.lang}
              ref={(el) => { items.current[i] = el; }} className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)} onClick={() => choose(o)}>
              <span>{o.label}</span>{o.value === value && <Icon name="check" size={16} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Brand mark: a page whose private line is sealed by an amber bar with a keyhole — what Plainsight does to a letter. */
export function Logo({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="logo">
      <rect width="32" height="32" rx="8" fill="#1E4A3E" />
      <path d="M9.5 6h9.5l5 5v14.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 8 25.5v-18A1.5 1.5 0 0 1 9.5 6z" fill="#FFFDF8" />
      <path d="M19 6v3.5a1.5 1.5 0 0 0 1.5 1.5H24z" fill="#E4DDCF" />
      <rect x="11" y="11.6" width="6.5" height="1.7" rx=".85" fill="#C9C2B4" />
      <rect x="11" y="15.2" width="10" height="1.7" rx=".85" fill="#C9C2B4" />
      <rect x="10.5" y="19.2" width="11" height="4.8" rx="1.3" fill="#F4B740" />
      <circle cx="16" cy="21" r="1.05" fill="#1E4A3E" /><path d="M15.45 21h1.1l.3 2.1h-1.7z" fill="#1E4A3E" />
    </svg>
  );
}

const shortDate = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };

/** Hero illustration: the private lines of a letter seal into chips while the deadline is read on the device. */
export function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 320 220" role="img" aria-label="A letter whose name, address and case number turn into sealed labels, while a phone shows the deadline">
      <rect x="34" y="14" width="196" height="194" rx="14" fill="var(--paper)" stroke="var(--line)" strokeWidth="2" />
      <path d="M200 14v22a6 6 0 0 0 6 6h24" fill="var(--paper-fold)" stroke="var(--line)" strokeWidth="2" />
      <rect x="56" y="38" width="110" height="10" rx="5" fill="var(--text-line)" />
      <g className="seal s1"><rect x="56" y="62" width="130" height="16" rx="8" className="raw" /><rect x="56" y="62" width="74" height="16" rx="5" className="chip" /><text x="66" y="74" className="chip-t">NAME</text></g>
      <g className="seal s2"><rect x="56" y="88" width="150" height="16" rx="8" className="raw" /><rect x="56" y="88" width="88" height="16" rx="5" className="chip" /><text x="66" y="100" className="chip-t">ADDRESS</text></g>
      <rect x="56" y="116" width="140" height="8" rx="4" fill="var(--text-line)" />
      <rect x="56" y="132" width="120" height="8" rx="4" fill="var(--text-line)" />
      <rect x="56" y="148" width="92" height="11" rx="5.5" fill="var(--urgent)" opacity=".8" />
      <g className="seal s3"><rect x="56" y="172" width="110" height="16" rx="8" className="raw" /><rect x="56" y="172" width="92" height="16" rx="5" className="chip" /><text x="66" y="184" className="chip-t">CASE NO.</text></g>
      <g className="device"><rect x="218" y="92" width="84" height="116" rx="16" fill="#1E4A3E" /><rect x="226" y="104" width="68" height="76" rx="8" fill="#FFFDF8" />
        <text x="260" y="134" textAnchor="middle" className="device-n">3</text>
        <text x="260" y="150" textAnchor="middle" className="device-t">days left</text>
        <text x="260" y="168" textAnchor="middle" className="device-d">{shortDate(3)}</text>
        <rect x="248" y="190" width="24" height="5" rx="2.5" fill="#F4B740" /></g>
    </svg>
  );
}

export function HowItWorks({ L }) {
  const icons = ['chip', 'shield', 'cloud'];
  return (
    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title">{L.howTitle}</h2>
      <ol className="how-grid">
        {L.how.map(([title, body], i) => (
          <li key={title} className={`how-step h${i}`} style={{ animationDelay: `${i * 90}ms` }}>
            <span className="how-icon" aria-hidden="true"><Icon name={icons[i]} size={22} /></span>
            <span className="how-num">{i + 1}</span>
            <h3>{title}</h3><p>{body}</p>
          </li>
        ))}
      </ol>
      <p className="how-note"><Icon name="eye" />{L.howNote}</p>
    </section>
  );
}

const secs = (ms) => (ms != null ? ` · ${(ms / 1000).toFixed(1)} s` : '');
/** Where a result came from, which model made it, and how long it took. */
export function Badge({ source, model, ms, L }) {
  if (!source) return null;
  if (source === 'rules') return <span className="badge device"><Icon name="rule" />{L.ruleBased}</span>;
  return source === 'on_device'
    ? <span className="badge device" title={L.onDeviceTitle}><Icon name="chip" />{model ? `${model} · ` : ''}{L.onDevice}{secs(ms)}</span>
    : <span className="badge cloud" title={L.cloudTitle}><Icon name="cloud" />{model ? `${model} · ` : ''}{L.cloud}{secs(ms)}</span>;
}

/** Progress list that doubles as a "what ran where" timeline. */
export function Steps({ steps, L }) {
  const where = { device: ['chip', L.tlDevice], cloud: ['cloud', L.tlCloud], rules: ['rule', L.tlRules] };
  return (
    <section className="timeline" aria-live="polite" aria-label={L.timeline}>
      <ol className="steps">
        {steps.map((s) => (
          <li key={s.key} className={s.state}>
            <span className="dot" aria-hidden="true" />
            <span className="step-main">
              <span className="label">{s.label}</span>
              {s.engine && <span className={`where ${s.engine}`}><Icon name={where[s.engine][0]} size={14} />{s.model ? `${s.model} · ` : ''}{where[s.engine][1]}</span>}
              {s.note && <em>{s.note}</em>}
            </span>
            <span className="ms">{s.ms != null ? `${(s.ms / 1000).toFixed(1)} s` : ''}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// OCR text keeps the page's line breaks; re-flow wrapped lines into paragraphs so it reads like a letter.
// Short lines (headings, address blocks) keep their breaks.
const reflow = (raw) => raw.replace(/([^\n]{48,})\n(?=[^\n])/g, '$1 ').replace(/\n{3,}/g, '\n\n');

/** The redaction moment: each private detail in the letter is sealed into a labelled chip, one by one. */
export function AnimatedLedger({ raw, entries, label, L }) {
  const text = useMemo(() => (raw ? reflow(raw) : ''), [raw]);
  const segments = useMemo(() => {
    if (!text) return [];
    const vals = entries.filter((e) => e.value.trim().length > 1).sort((a, b) => b.value.length - a.value.length);
    if (!vals.length) return [{ text }];
    const re = new RegExp(vals.map((v) => `(${wordRe(v.value.trim())})`).join('|'), 'giu');
    const out = []; let last = 0, order = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) out.push({ text: text.slice(last, m.index) });
      const hit = vals[m.slice(1).findIndex((g) => g !== undefined)];
      out.push({ text: m[0], token: hit.token, order: order++ });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
  }, [text, entries]);
  const total = segments.filter((s) => s.token).length;
  const [sealed, setSealed] = useState(reducedMotion() ? total : 0);
  useEffect(() => {
    if (reducedMotion()) { setSealed(total); return; }
    setSealed(0);
    const id = setInterval(() => setSealed((n) => { if (n >= total) { clearInterval(id); return n; } return n + 1; }), 240);
    return () => clearInterval(id);
  }, [total, text]);
  const done = sealed >= total;
  return (
    <div className="animated-ledger">
      <div className={`seal-counter ${done ? 'done' : ''}`}><Icon name={done ? 'check' : 'lock'} /> <span aria-hidden={!done}>{L.sealed(Math.min(sealed, total), total)}</span>
        <span className="meter" aria-hidden="true"><span style={{ width: `${total ? (Math.min(sealed, total) / total) * 100 : 100}%` }} /></span></div>
      {done && <span className="sr-only" role="status">{L.sealed(total, total)}</span>}
      <div className="paper"><div className="doc letter">
        {segments.map((s, i) => s.token
          ? <span key={i} className={`pii ${s.order < sealed ? 'sealed' : ''}`} title={label(s.token)}>
              <span className="pii-raw">{s.text}</span><span className="pii-chip"><Icon name="lock" size={12} />{label(s.token)}</span>
            </span>
          : <span key={i}>{s.text}</span>)}
      </div></div>
    </div>
  );
}

/** Day-by-day count of the deadline using the letter's own rule (or the day the papers were served). */
export function DeadlineCheck({ check, L, locale }) {
  const fmt = (isoDate, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => {
    const [y, m, d] = isoDate.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale, opts);
  };
  const long = (d) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric' });
  const unit = { court: L.unitCourt, business: L.unitBusiness, calendar: L.unitCalendar }[check.rule.kind];
  return (
    <section className={`card check ${check.status}`} aria-labelledby="check-title">
      <div className="row"><h2 id="check-title"><Icon name="calendar" />{L.checkTitle}</h2><Badge source="rules" L={L} /></div>
      <p>{L.checkRule(check.rule.n, unit, long(check.rule.start))}</p>
      <ol className="days">
        {check.days.map((d) => (
          <li key={d.date} className={d.skipped ? `skip ${d.skipped}` : 'count'} title={d.holidayName || ''}>
            <span className="d">{fmt(d.date)}</span>
            <span className="v">{d.skipped ? (d.skipped === 'holiday' ? (d.holidayName || L.holiday) : L.weekend) : `#${d.count}`}</span>
          </li>
        ))}
      </ol>
      {!check.fromService && <p className={`verdict ${check.status}`}>
        <Icon name={check.status === 'match' ? 'check' : 'warn'} />
        <span>{check.status === 'match' ? L.checkMatch : check.status === 'letter-earlier' ? L.checkEarlier(long(check.computed)) : L.checkLater(long(check.computed))}</span>
      </p>}
      <p className="fine">{L.checkNote}</p>
    </section>
  );
}

/** Read-aloud. Online: a Gemini TTS voice, sent only text with no personal data (fixed rights text, or the
 *  redacted answer with placeholders spoken as plain words). Offline or on error: the device's own voice. */
export function Listen({ text, langName, locale, L, label }) {
  const [state, setState] = useState({ phase: 'idle' });
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  useEffect(() => { stop.current(); setState({ phase: 'idle' }); }, [text]);
  const deviceVoice = () => {
    const u = new SpeechSynthesisUtterance(text); u.lang = locale; u.onend = () => setState({ phase: 'idle' });
    speechSynthesis.cancel(); speechSynthesis.speak(u); setState({ phase: 'playing', engine: 'device' });
    stop.current = () => speechSynthesis.cancel();
  };
  async function play() {
    if (state.phase !== 'idle') { stop.current(); setState({ phase: 'idle' }); return; }
    if (!navigator.onLine || !config.flag('tts_enabled')) return deviceVoice();
    setState({ phase: 'loading' });
    let live = true, current = null;
    stop.current = () => { live = false; current?.pause(); };
    try {
      const { speakWithGemini } = await import('./core/ai.js');
      // Sentence-sized pieces, requested together and played in order, so the voice starts after the first one.
      const parts = text.match(/[^.!?。！？]+[.!?。！？]*/g)?.map((x) => x.trim()).filter(Boolean)
        .reduce((acc, x, i) => { const last = acc.at(-1); if (i > 1 && last && (last + ' ' + x).length < 140) acc[acc.length - 1] = last + ' ' + x; else acc.push(x); return acc; }, []) || [text]; // first piece is one short sentence, so the voice starts fast
      const t0 = performance.now();
      const jobs = parts.map((p) => speakWithGemini({ text: p, language: langName }));
      for (const [i, job] of jobs.entries()) {
        const r = await job; if (!live) return;
        if (i === 0) setState({ phase: 'playing', engine: 'gemini', ms: performance.now() - t0 });
        current = new Audio(r.url);
        await new Promise((res, rej) => { current.onended = res; current.onerror = rej; current.play().catch(rej); });
        if (!live) return;
      }
      setState({ phase: 'idle', engine: 'gemini' });
    } catch { if (live) deviceVoice(); }
  }
  return (
    <span className="listen">
      <button className="link" onClick={play} disabled={state.phase === 'loading'}>
        <Icon name="volume" />{state.phase === 'loading' ? L.voiceLoading : state.phase === 'playing' ? L.voiceStop : (label || L.read)}
      </button>
      {state.engine === 'gemini' && <span className="badge cloud"><Icon name="cloud" />{L.voiceGemini}{state.ms ? ` · ${(state.ms / 1000).toFixed(1)} s` : ''}</span>}
    </span>
  );
}

/** Vetted, on-device safety information for eviction notices and court papers (works offline, no model). */
export function Rights({ docType, L, langName, locale }) {
  const items = docType === 'court_summons' ? L.rightsSummons : L.rightsEviction;
  const at = docType === 'court_summons' ? 1 : 0;
  const spoken = [L.rightsTitle, ...items, L.stagesTitle, L.stages.join(', ')].join('. ');
  return (
    <section className="card rights enter" aria-labelledby="rights-title">
      <div className="row"><h2 id="rights-title"><Icon name="scale" />{L.rightsTitle}</h2><Badge source="rules" L={L} /></div>
      {langName && <div className="row listen-row"><Listen text={spoken} langName={langName} locale={locale} L={L} label={L.listenRights} /></div>}
      <ul>{items.map((t) => <li key={t}><Icon name="check" size={16} />{t}</li>)}</ul>
      <h3 className="stages-title">{L.stagesTitle}</h3>
      <ol className="stages">{L.stages.map((s, i) => <li key={s} className={i === at ? 'now' : i < at ? 'past' : ''}><span>{s}</span></li>)}</ol>
      <p className="fine">{L.footer}</p>
    </section>
  );
}

const isoDay = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Court papers print a rule ("10 court days after you are served"), not a date: ask when they arrived. */
export function ServedCard({ L, value, onSave, locale }) {
  const [pick, setPick] = useState(value || isoDay(0));
  const [other, setOther] = useState(false);
  const [editing, setEditing] = useState(!value);
  if (!editing) {
    const [y, m, d] = value.split('-').map(Number);
    return <p className="served-done"><Icon name="calendar" />{L.servedTitle} <b>{new Date(y, m - 1, d).toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' })}</b> <button className="link" onClick={() => setEditing(true)}>{L.change}</button></p>;
  }
  return (
    <section className="card served enter" aria-labelledby="served-title">
      <h2 id="served-title"><Icon name="calendar" />{L.servedTitle}</h2>
      <p className="muted">{L.servedText}</p>
      <div className="row choices" role="radiogroup" aria-label={L.servedTitle}>
        {[[isoDay(0), L.servedToday], [isoDay(-1), L.servedYesterday]].map(([d, label]) => (
          <button key={d} role="radio" aria-checked={!other && pick === d} className={`chip ${!other && pick === d ? 'on' : ''}`} onClick={() => { setOther(false); setPick(d); }}>{label}</button>
        ))}
        <button role="radio" aria-checked={other} className={`chip ${other ? 'on' : ''}`} onClick={() => setOther(true)}>{L.servedOther}</button>
        {other && <input type="date" aria-label={L.servedOther} max={isoDay(0)} value={pick} onChange={(e) => setPick(e.target.value)} />}
      </div>
      <button className="primary" disabled={!/^\d{4}-\d{2}-\d{2}$/.test(pick) || pick > isoDay(0)} onClick={() => { onSave(pick); setEditing(false); }}><Icon name="calendar" />{L.servedCount}</button>
      <p className="fine">{L.servedNote}</p>
    </section>
  );
}

/** Split view: exactly what Gemini receives vs. what never leaves this device. */
export function SentView({ L, prompt, entries, catLabel, sent }) {
  const counts = {}; for (const e of entries) { const k = catLabel(e.token); counts[k] = (counts[k] || 0) + 1; }
  const [open, setOpen] = useState(false);
  const facts = /Facts extracted on the user's device: (.*)\n<letter>/s.exec(prompt)?.[1] || '{}';
  const letter = /<letter>\n([\s\S]*)\n<\/letter>/.exec(prompt)?.[1] || '';
  let pretty = facts; try { pretty = JSON.stringify(JSON.parse(facts), null, 1); } catch { /* keep raw */ }
  return (
    <div className="sentview">
      <button className="link" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="eye" />{open ? L.hideSent : sent ? L.sentTitle : L.showSent}</button>
      {open && (
        <div className="split enter">
          <div className="pane cloudside">
            <h4><Icon name="cloud" />{L.sentTitle}</h4>
            <p className="fine">{L.sentFacts}</p>
            <pre className="doc json"><TokenText text={pretty} catLabel={catLabel} /></pre>
            <p className="fine">{L.sentLetter}</p>
            <pre className="doc sent"><TokenText text={letter} catLabel={catLabel} /></pre>
            <p className="fine">{L.sentRules}</p>
          </div>
          <div className="pane deviceside">
            <h4><Icon name="lock" />{L.stayedTitle}</h4>
            <p>{L.stayedN(entries.length)}</p>
            <div className="chips">{Object.entries(counts).map(([k, n]) => <span key={k} className="chip on"><Icon name="lock" size={13} />{k}{n > 1 ? ` ×${n}` : ''}</span>)}</div>
          </div>
        </div>
      )}
    </div>
  );
}

const tokenRe = /(\{[A-Z]+_\d+\})/g;
function TokenText({ text, catLabel }) {
  return text.split(tokenRe).map((part, i) => /^\{[A-Z]+_\d+\}$/.test(part)
    ? <mark key={i} className="token">{catLabel(part)}</mark> : part);
}
export function RedactedDoc({ text, catLabel }) {
  return <pre className="doc sent"><TokenText text={text} catLabel={catLabel} /></pre>;
}

/** Grounded help comes back as markdown-ish lines; show it as a clean list with bold names. */
export function HelpText({ text }) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const bold = (s) => s.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p));
  const items = lines.filter((l) => /^([-*•]|\d+[.)])\s+/.test(l));
  if (!items.length) return <p className="helptext">{bold(text.replace(/\*\*/g, ''))}</p>;
  return (
    <>
      {lines.filter((l) => !/^([-*•]|\d+[.)])\s+/.test(l)).slice(0, 1).map((l) => <p key={l} className="helptext">{bold(l)}</p>)}
      <ul className="helplist">{items.map((l, i) => <li key={i}>{bold(l.replace(/^([-*•]|\d+[.)])\s+/, ''))}</li>)}</ul>
    </>
  );
}

/** Person's side: share the redacted case with a legal-aid worker. */
export function ShareCard({ L, payload }) {
  const [state, setState] = useState({ phase: 'idle' });
  const link = state.code ? `${location.origin}/c/${state.code}` : '';
  const friendly = (e) => (/Refusing to share/.test(String(e?.message)) ? String(e.message) : L.errFriendly);
  async function create() {
    setState({ phase: 'creating' });
    try { const { createShare } = await import('./core/share.js'); setState({ phase: 'shared', code: await createShare(payload) }); }
    catch (e) { setState({ phase: 'error', error: friendly(e) }); }
  }
  async function stop() {
    try { const { revokeShare } = await import('./core/share.js'); await revokeShare(state.code); setState({ phase: 'stopped' }); }
    catch (e) { setState({ ...state, error: friendly(e) }); }
  }
  return (
    <section className="card share enter" aria-labelledby="share-title">
      <h2 id="share-title"><Icon name="share" />{L.shareTitle}</h2>
      <p className="muted">{L.shareText}</p>
      {(state.phase === 'idle' || state.phase === 'error') && <button onClick={create}>{L.shareCreate}</button>}
      {state.phase === 'creating' && <button disabled>{L.sharing}</button>}
      {state.phase === 'shared' && (
        <div className="share-result">
          <div className="code" aria-label={L.shareCode}>{state.code.replace(/(.{5})/, '$1 ')}</div>
          <div className="row">
            <code className="link-text">{link}</code>
            <button onClick={async () => { try { await navigator.clipboard.writeText(link); setState({ ...state, copied: true }); } catch { /* clipboard blocked */ } }}>{state.copied ? L.copied : L.copyLink}</button>
            <button className="link" onClick={stop}>{L.stopSharing}</button>
          </div>
        </div>
      )}
      {state.phase === 'stopped' && <p className="muted" role="status">{L.stopped}</p>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
    </section>
  );
}

/** Caseworker's side: open a shared, redacted case by code. */
export function CaseworkerView({ code, L, locale, catLabel, docLabel, onHome }) {
  const [data, setData] = useState(undefined);
  useEffect(() => { import('./core/share.js').then(({ loadShare }) => loadShare(code)).then(setData).catch(() => setData(null)); }, [code]);
  const long = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); };
  const daysLeft = (iso) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(); return Math.round((new Date(y, m - 1, d) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000); };
  return (
    <main id="main" className="case caseworker">
      <div className="topbar"><button className="link" onClick={onHome}>← Plainsight</button></div>
      <h1 className="cw-title">{L.sharedTitle}</h1>
      <p className="lede small-lede"><Icon name="lock" />{L.sharedNote}</p>
      {data === undefined && <p className="muted">{L.loading}</p>}
      {data === null && <p className="error" role="alert">{L.sharedMissing}</p>}
      {data && <>
        <section className="card deadline enter">
          <div className="row"><span className="kicker">{docLabel(data.docType)}</span><span className="fine">{data.region} · {L.sharedUntil(data.expiresAt.toDate().toLocaleDateString(locale))}</span></div>
          {data.deadline ? <>
            <h2 className="due">{(() => { const n = daysLeft(data.deadline); return n < 0 ? L.passed(-n) : n === 0 ? L.dueToday : L.daysLeft(n); })()}</h2>
            <p className="date"><TokenText text={data.deadlineReason || L.respond} catLabel={catLabel} /> {L.by} <b>{long(data.deadline)}</b></p>
          </> : <h2 className="due calm">{L.noDeadline}</h2>}
          {data.amountDue && <p className="amount">{L.amount}: <b>{Number(data.amountDue).toLocaleString(locale, { style: 'currency', currency: 'USD' })}</b></p>}
          <p><TokenText text={data.action} catLabel={catLabel} /></p>
          {data.recountDeadline && <p className="verdict letter-earlier"><Icon name="warn" /><span>{L.recountNote(long(data.recountDeadline))} <span className="fine">({data.recountRule})</span></span></p>}
        </section>
        {(data.docType === 'eviction_notice' || data.docType === 'court_summons') && <Rights docType={data.docType} L={L} />}
        <section className="card enter"><h2>{L.ledgerTitle}</h2><p className="muted"><TokenText text={data.summary} catLabel={catLabel} /></p><RedactedDoc text={data.redactedText} catLabel={catLabel} /></section>
      </>}
    </main>
  );
}
