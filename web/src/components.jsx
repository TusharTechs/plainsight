import { useEffect, useMemo, useState } from 'react';

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Brand mark: a page whose lower half is sealed — what Plainsight does to your letter. */
export function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="5" y="3" width="22" height="26" rx="4" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />
      <path d="M10 10h12M10 14h8" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
      <rect x="9" y="18" width="14" height="4.5" rx="2.25" fill="var(--accent)" />
      <rect x="9" y="24" width="9" height="2" rx="1" fill="var(--accent)" opacity=".55" />
    </svg>
  );
}

/** Hero illustration: lines of a letter turn into sealed chips, on loop. */
export function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 320 220" role="img" aria-label="A letter whose name and address turn into locked labels">
      <rect x="40" y="14" width="190" height="192" rx="14" fill="var(--surface)" stroke="var(--line)" strokeWidth="2" />
      <rect x="60" y="38" width="110" height="10" rx="5" fill="var(--text-line)" />
      <g className="seal s1"><rect x="60" y="62" width="130" height="16" rx="8" className="raw" /><rect x="60" y="62" width="82" height="16" rx="8" className="chip" /><text x="70" y="74" className="chip-t">🔒 Name</text></g>
      <g className="seal s2"><rect x="60" y="88" width="150" height="16" rx="8" className="raw" /><rect x="60" y="88" width="96" height="16" rx="8" className="chip" /><text x="70" y="100" className="chip-t">🔒 Address</text></g>
      <rect x="60" y="116" width="140" height="8" rx="4" fill="var(--text-line)" />
      <rect x="60" y="132" width="120" height="8" rx="4" fill="var(--text-line)" />
      <rect x="60" y="148" width="90" height="10" rx="5" fill="var(--urgent)" opacity=".85" />
      <g className="seal s3"><rect x="60" y="170" width="110" height="16" rx="8" className="raw" /><rect x="60" y="170" width="92" height="16" rx="8" className="chip" /><text x="70" y="182" className="chip-t">🔒 Case #</text></g>
      <g className="device"><rect x="220" y="96" width="78" height="110" rx="14" fill="var(--accent)" /><rect x="228" y="108" width="62" height="70" rx="6" fill="var(--accent-soft)" />
        <text x="259" y="149" textAnchor="middle" className="device-t">Nov 30</text><circle cx="259" cy="192" r="5" fill="var(--accent-soft)" /></g>
    </svg>
  );
}

export function HowItWorks({ L }) {
  const icons = ['📷', '🔒', '☁️'];
  return (
    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title">{L.howTitle}</h2>
      <ol className="how-grid">
        {L.how.map(([title, body], i) => (
          <li key={title} className="how-step" style={{ animationDelay: `${i * 90}ms` }}>
            <span className="how-icon" aria-hidden="true">{icons[i]}</span>
            <span className="how-num">{i + 1}</span>
            <h3>{title}</h3><p>{body}</p>
          </li>
        ))}
      </ol>
      <p className="how-note">👁️ {L.howNote}</p>
    </section>
  );
}

export function Badge({ source, L }) {
  if (!source) return null;
  if (source === 'rules') return <span className="badge device">{L.ruleBased}</span>;
  return source === 'on_device'
    ? <span className="badge device" title={L.onDeviceTitle}>{L.onDevice}</span>
    : <span className="badge cloud" title={L.cloudTitle}>{L.cloud}</span>;
}

/** Progress list that doubles as a "what ran where" timeline. */
export function Steps({ steps, L }) {
  const where = { device: ['🔒', L.tlDevice], cloud: ['☁️', L.tlCloud], rules: ['⚙️', L.tlRules] };
  return (
    <section className="timeline" aria-live="polite" aria-label={L.timeline}>
      <ol className="steps">
        {steps.map((s) => (
          <li key={s.label} className={s.state}>
            <span className="dot" aria-hidden="true" />
            <span className="label">{s.label}</span>
            {s.engine && <span className={`where ${s.engine}`}>{where[s.engine][0]} {where[s.engine][1]}</span>}
            {s.note && <em>{s.note}</em>}
            {s.ms != null && <span className="ms">{(s.ms / 1000).toFixed(1)} s</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The redaction moment: each private detail in the letter is sealed into a labelled chip, one by one. */
export function AnimatedLedger({ raw, entries, label, L }) {
  const segments = useMemo(() => {
    if (!raw) return [];
    const vals = entries.map((e, i) => ({ ...e, i })).filter((e) => e.value.trim().length > 1)
      .sort((a, b) => b.value.length - a.value.length);
    if (!vals.length) return [{ text: raw }];
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const re = new RegExp(vals.map((v) => `(${esc(v.value)})`).join('|'), 'gi');
    const out = []; let last = 0, order = 0;
    for (const m of raw.matchAll(re)) {
      if (m.index > last) out.push({ text: raw.slice(last, m.index) });
      const hit = vals[m.slice(1).findIndex((g) => g !== undefined)];
      out.push({ text: m[0], token: hit.token, order: order++ });
      last = m.index + m[0].length;
    }
    if (last < raw.length) out.push({ text: raw.slice(last) });
    return out;
  }, [raw, entries]);
  const total = segments.filter((s) => s.token).length;
  const [sealed, setSealed] = useState(reducedMotion() ? total : 0);
  useEffect(() => {
    if (reducedMotion()) { setSealed(total); return; }
    setSealed(0);
    const id = setInterval(() => setSealed((n) => { if (n >= total) { clearInterval(id); return n; } return n + 1; }), 260);
    return () => clearInterval(id);
  }, [total, raw]);
  return (
    <div className="animated-ledger">
      <div className="seal-counter" aria-live="polite"><span className="lock" aria-hidden="true">🔒</span> {L.sealed(Math.min(sealed, total), total)}</div>
      <pre className="doc letter" aria-label={L.ledgerIntro}>
        {segments.map((s, i) => s.token
          ? <span key={i} className={`pii ${s.order < sealed ? 'sealed' : ''}`} title={label(s.token)}>
              <span className="pii-raw">{s.text}</span><span className="pii-chip">🔒 {label(s.token)}</span>
            </span>
          : <span key={i}>{s.text}</span>)}
      </pre>
    </div>
  );
}

/** Day-by-day recount of the deadline using the letter's own rule. */
export function DeadlineCheck({ check, L, locale }) {
  const fmt = (isoDate, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => {
    const [y, m, d] = isoDate.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale, opts);
  };
  const long = (d) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric' });
  const unit = { court: L.unitCourt, business: L.unitBusiness, calendar: L.unitCalendar }[check.rule.kind];
  return (
    <section className={`card check ${check.status}`} aria-labelledby="check-title">
      <div className="row"><h2 id="check-title">{L.checkTitle}</h2><span className="badge device">{L.ruleBased}</span></div>
      <p>{L.checkRule(check.rule.n, unit, long(check.rule.start))}</p>
      <ol className="days">
        {check.days.map((d) => (
          <li key={d.date} className={d.skipped ? `skip ${d.skipped}` : 'count'} title={d.holidayName || ''}>
            <span className="d">{fmt(d.date)}</span>
            <span className="v">{d.skipped ? (d.skipped === 'holiday' ? (d.holidayName || L.holiday) : L.weekend) : `#${d.count}`}</span>
          </li>
        ))}
      </ol>
      <p className={`verdict ${check.status}`}>
        {check.status === 'match' ? `✓ ${L.checkMatch}` : check.status === 'letter-earlier' ? `⚠️ ${L.checkEarlier(long(check.computed))}` : `⚠️ ${L.checkLater(long(check.computed))}`}
      </p>
      <p className="fine">{L.checkNote}</p>
    </section>
  );
}

const tokenRe = /(\{[A-Z]+_\d+\})/g;
export function RedactedDoc({ text, catLabel }) {
  return <pre className="doc sent">{text.split(tokenRe).map((part, i) => /^\{[A-Z]+_\d+\}$/.test(part)
    ? <mark key={i} className="token">{catLabel(part)}</mark> : part)}</pre>;
}

/** Person's side: share the redacted case with a legal-aid worker. */
export function ShareCard({ L, payload }) {
  const [state, setState] = useState({ phase: 'idle' });
  const link = state.code ? `${location.origin}/c/${state.code}` : '';
  async function create() {
    setState({ phase: 'creating' });
    try { const { createShare } = await import('./core/share.js'); setState({ phase: 'shared', code: await createShare(payload) }); }
    catch (e) { setState({ phase: 'error', error: String(e.message || e) }); }
  }
  async function stop() {
    try { const { revokeShare } = await import('./core/share.js'); await revokeShare(state.code); setState({ phase: 'stopped' }); }
    catch (e) { setState({ ...state, error: String(e.message || e) }); }
  }
  return (
    <section className="card share enter" aria-labelledby="share-title">
      <h2 id="share-title">🤝 {L.shareTitle}</h2>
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
      <p className="lede small-lede">🔒 {L.sharedNote}</p>
      {data === undefined && <p className="muted">{L.loading}</p>}
      {data === null && <p className="error" role="alert">{L.sharedMissing}</p>}
      {data && <>
        <section className="card deadline enter">
          <div className="row"><span className="kicker">{docLabel(data.docType)}</span><span className="fine">{data.region} · {L.sharedUntil(data.expiresAt.toDate().toLocaleDateString(locale))}</span></div>
          {data.deadline ? <>
            <h2 className="due">{(() => { const n = daysLeft(data.deadline); return n < 0 ? L.passed(-n) : n === 0 ? L.dueToday : L.daysLeft(n); })()}</h2>
            <p className="date">{data.deadlineReason || L.respond} {L.by} <b>{long(data.deadline)}</b></p>
          </> : <h2 className="due calm">{L.noDeadline}</h2>}
          {data.amountDue && <p className="amount">{L.amount}: <b>{Number(data.amountDue).toLocaleString(locale, { style: 'currency', currency: 'USD' })}</b></p>}
          <p>{data.action}</p>
          {data.recountDeadline && <p className="verdict letter-earlier">⚠️ {L.recountNote(long(data.recountDeadline))} <span className="fine">({data.recountRule})</span></p>}
        </section>
        <section className="card enter"><h2>{L.ledgerTitle}</h2><p className="muted">{data.summary}</p><RedactedDoc text={data.redactedText} catLabel={catLabel} /></section>
      </>}
    </main>
  );
}
