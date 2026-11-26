// Deterministic PII redactor (the non-LLM fallback path) + token map utilities.

const PATTERNS = [
  ['EMAIL', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['DOB', /\b(?:DOB|D\.O\.B\.|Date of birth|Birth ?date)[:\s]*\d{1,2}\/\d{1,2}\/\d{2,4}/gi],
  ['SSN', /\b\d{3}-\d{2}-\d{4}\b/g],
  // Labelled identifiers: "Account #MV-88213-04", "Case No. 004417-SNAP-2291", "Tenant ID RG-55812" ...
  ['ID', /\b(?:(?:Account|Acct|Member|Policy|Claim|Patient|Client|Student|Tenant|Customer)(?:\s*(?:No\.?|Number|ID|#))?|Case\s*(?:No\.?|Number)|Lease\s*No\.?|Unit\s*Ledger)\s*[#:.]?\s*(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9\-]{3,}(?:[ \t](?=[A-Z0-9-]*\d)[A-Z0-9\-]{2,})?/gi],
  // Court-style case numbers like 26UDBK04417
  ['CASE', /\b\d{2}[A-Z]{2,6}\d{3,}\b/g],
  // Phone numbers, tolerating OCR line wraps, dash variants and OCR digit confusions (S/5, O/0, I/l/1, B/8).
  ['PHONE', /\(?\b[\dSOIlB]{3}\)?[\s.\-‐-―]*[\dSOIlB]{3}[\s.\-‐-―]*\n?\s*[\dSOIlB]{3}\d\b/g],
  // Bare local numbers (555-0166), also across a line wrap.
  ['PHONE', /(?:\(\s*[\dSOIlB]{2,4}\s*\)[\s.\-]*)?\b\d{3}[\s.\-‐-―]*\n?\s*\d{4}\b/g],
  // US street addresses (street line + optional unit + optional city/state/zip)
  ['ADDRESS', /\b\d{1,5}\s+(?:[NSEW]\.?\s+)?[A-Z][A-Za-z.\-]*(?:\s+[A-Z][A-Za-z.\-]*){0,3}\s+(?:Road|Rd|Street|St|Avenue|Ave|Boulevard|Blvd|Drive|Dr|Way|Loop|Lane|Ln|Court|Ct|Place|Pl|Concourse|Terrace|Ter)\b\.?(?:,?\s*(?:Apt\.?|Apartment|Unit|Suite|Ste\.?|#)\s*[\w-]+)?(?:[,\n]\s*[A-Z][A-Za-z ]+,\s*[A-Z]{2}\s*\d{5})?/g],
  ['ZIP', /\b[A-Z][A-Za-z ]+,\s*[A-Z]{2}\s+\d{5}\b/g],
];

export function regexRedact(text, map = new TokenMap()) {
  let out = text;
  for (const [cat, re] of PATTERNS) out = out.replace(re, (m) => map.token(cat, m));
  return { text: out, map };
}

export class TokenMap {
  constructor() { this.byValue = new Map(); this.counts = {}; }
  token(cat, value) {
    const key = cat + '|' + value.replace(/\s+/g, ' ').trim();
    if (!this.byValue.has(key)) {
      this.counts[cat] = (this.counts[cat] || 0) + 1;
      this.byValue.set(key, { token: `{${cat}_${this.counts[cat]}}`, value });
    }
    return this.byValue.get(key).token;
  }
  entries() { return [...this.byValue.values()]; }
  restore(text) { let t = text; for (const { token, value } of this.entries()) t = t.split(token).join(value); return t; }
}

/** Regex source matching `v` literally, tolerant of OCR line wraps (any whitespace, and "Delgado-\nReyes"). */
export const looseRe = (v) => v.replace(/-\s+/g, '-').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/-/g, '-\\s*');
/** Same, but only as a whole word ("Ana" must not match inside "Management"). Use with the 'giu' flags. */
export const wordRe = (v) => `(?<![\\p{L}\\p{N}])(?:${looseRe(v)})(?![\\p{L}\\p{N}])`;
const TOKEN = /(\{[A-Z]+_\d+\})/;
/** Replace only in text outside existing {PLACEHOLDER_n} tokens. */
const outsideTokens = (text, re, fn) => text.split(TOKEN).map((part, i) => (i % 2 ? part : part.replace(re, fn))).join('');

// Replace entity strings returned by the on-device model (names, orgs, extra ids) with tokens.
export function applyEntities(text, entities, map) {
  let out = text;
  const list = [];
  for (const [cat, arr] of Object.entries(entities || {})) for (const v of arr || []) if (v && v.trim().length > 2) list.push([cat, v.trim()]);
  list.sort((a, b) => b[1].length - a[1].length); // longest first
  for (const [cat, v] of list) {
    out = outsideTokens(out, new RegExp(wordRe(v), 'giu'), (m) => map.token(cat.toUpperCase(), m));
  }
  return out;
}

// ---- Name candidates for the no-Nano fallback ---------------------------------
// Proposes likely person/organization names so the user can tap to redact them.
// Deliberately over-inclusive: a missed name leaks, an extra suggestion costs one tap.
const STOP = new Set(('January February March April May June July August September October November December ' +
  'Monday Tuesday Wednesday Thursday Friday Saturday Sunday Notice Notices Please Payment Premises Date Dear ' +
  'Tenant Tenants Landlord Owner Agent Patient Statement Account Case Court Superior County Section Code Civil ' +
  'Procedure Law State City District School Health Office Department Program Benefits Services Insurance Total ' +
  'Emergency Questions Reference Unit Apt Apartment Street Avenue Road Lane Way Drive Boulevard Loop Rent Due ' +
  'Amount Balance Within If You Your The This That These Our We Pursuant New York California Real Property ' +
  'Actions Proceedings Supplemental Nutrition Assistance Important Recertification Summons Unlawful Detainer ' +
  'Eviction Defendant Plaintiff Plaintiffs Attention Legal Sincerely Resident Residential Management Grade ' +
  'Parent Guardian Student Immunization Interpretation Date Service Client Lease Change Terms Tenancy Increase ' +
  'Termination Entry Intent Dwelling Hours Repairs Maintenance Paragraph Consent Calfresh Renewal Interview ' +
  'Automated Note Any Assistant Instruction System Ignore Return Report Hereby Notified Required Possession ' +
  'Day Days Pay Or Quit To Of And For Three Fourteen Sixty Five Ten Notice Citacion Judicial Patient Statement ' +
  'Are Being Sued By Is Be Will Must May Not No Response Written Answer Filing Fee Waiver Clerk Detainer Plaintiff\'s Attorney Phone').split(' '));
// Label words match in any case ("To", "TO", "DEFENDANT"); the captured name must still be capitalized.
const anyCase = (w) => `(?:${w}|${w[0].toUpperCase() + w.slice(1)}|${w.toUpperCase()})`;
const LABEL = new RegExp(`\\b(?:${['to', 'tenant', 'patient', 'defendant', 'plaintiff', 'parent/guardian', 'guardian', 'dear',
  'attention', 'owner/agent', 'agent', 'questions'].map(anyCase).join('|')})\\s*:?\\s+((?:\\p{Lu}[\\p{L}'\\-]+ ?){2,4})`, 'gu');
// Names sit on one line: join words with spaces/tabs only, never across a line break.
const CAPSEQ = /(?<![\p{L}])(?:\p{Lu}[\p{Ll}'\-]+|\p{Lu}{2,})(?:[ \t]+(?:\p{Lu}[\p{Ll}'\-]+|\p{Lu}{2,}|LLC|Inc\.?|Corp\.?|&)){1,3}(?![\p{L}])/gu;

export function nameCandidates(input) {
  const text = input.replace(/(\w)-\s*\n\s*(\w)/g, '$1-$2'); // re-join names split across a line wrap ("Delgado-\nReyes")
  const found = new Map();
  const add = (s) => {
    const isStop = (w) => STOP.has(w[0] + w.slice(1).toLowerCase().replace(/[,.;:]$/, '')) || /^\d/.test(w);
    let words = s.trim().replace(/[,.;:\-]+$/, '').split(/\s+/);
    while (words.length && isStop(words[0])) words.shift();          // trim generic words at the edges only,
    while (words.length && isStop(words.at(-1)) && !/^(LLC|Inc|Corp)/.test(words.at(-1))) words.pop(); // keep inner ones
    const informative = words.filter((w) => !isStop(w) && !/^(LLC|Inc\.?|Corp\.?|&)$/.test(w));
    if (words.length >= 2 && informative.length >= 1) {
      const v = words.join(' ');
      if (v.length > 4) found.set(v.toLowerCase(), v);
    }
  };
  for (const m of text.matchAll(LABEL)) add(m[1]);
  for (const m of text.matchAll(CAPSEQ)) add(m[0]);
  // Drop a suggestion that is just the start of a longer one ("Maria Delgado" vs "Maria Delgado-Reyes").
  const all = [...found.values()];
  return all.filter((v) => !all.some((o) => o !== v && o.toLowerCase().startsWith(v.toLowerCase())));
}

const NAME_CATS = /^\{(PEOPLE|NAMES|ORGANIZATIONS)_/;
/** Distinctive single words of hidden names ("Whitcomb" from "Daniel Whitcomb"), so a model that writes
 *  "Mr. Whitcomb" or "Harborview" can't slip a name past the redactor. Generic words are skipped. */
export function nameParts(entries) {
  const parts = [];
  for (const { token, value } of entries) if (NAME_CATS.test(token)) {
    for (const w of value.replace(/-\s+/g, '-').split(/[\s,]+/)) {
      const clean = w.replace(/[.,;:]+$/, '');
      for (const piece of [clean, ...clean.split('-')]) {
        const cap = piece[0]?.toUpperCase() + piece.slice(1).toLowerCase();
        if (piece.length >= 3 && !STOP.has(cap) && !/^(LLC|Inc|Corp|Group|Property|Properties|Holdings|Rentals|Company|Realty)$/i.test(piece)) parts.push({ token, value: piece });
      }
    }
  }
  return parts;
}

/** Replaces every value already in the token map (and any rule-matched identifier) inside a short text. */
export function tokenizeKnown(text, map) {
  if (!text) return text;
  let out = regexRedact(String(text), map).text;
  const vals = [...map.entries().filter((e) => e.value.trim().length > 2), ...nameParts(map.entries())]
    .sort((a, b) => b.value.length - a.value.length);
  for (const { token, value } of vals) out = outsideTokens(out, new RegExp(wordRe(value.trim()), 'giu'), () => token);
  return out;
}

const FREE_TEXT = ['sender_kind', 'deadline_reason', 'action', 'summary'];
/** Facts the on-device model wrote from the RAW letter can quote names; tokenize them before anything leaves. */
export function redactFacts(facts, map) {
  if (!facts) return facts;
  const out = { ...facts };
  for (const k of FREE_TEXT) if (typeof out[k] === 'string') {
    const known = tokenizeKnown(out[k], map);
    out[k] = applyEntities(known, { names: nameCandidates(known) }, map); // a name the map never saw
  }
  return out;
}

// ---- Scoring helpers -------------------------------------------------------
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ');
const digits = (s) => s.replace(/\D/g, '');

// Returns true if any identifying part of `value` still appears in `redacted`.
export function leaks(value, redacted, cat) {
  const r = norm(redacted);
  if (cat === 'phone') return digits(redacted).includes(digits(value).slice(-7));
  if (cat === 'account' || cat === 'case') {
    const ids = value.match(/[A-Z0-9]*\d[A-Z0-9\-\/]*/gi) || [value];
    const core = ids.sort((a, b) => b.length - a.length)[0];
    return r.includes(norm(core));
  }
  if (cat === 'address') {
    const street = value.split(',')[0];
    return r.includes(norm(street)) || r.includes(norm(street.split(' ').slice(1).join(' ')));
  }
  if (cat === 'person') return value.split(/\s+/).filter((w) => w.length > 2).some((w) => r.includes(norm(w)));
  return r.includes(norm(value)); // email, landlord/org
}
