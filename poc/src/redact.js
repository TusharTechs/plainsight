// Deterministic PII redactor (the non-LLM fallback path) + token map utilities.

const PATTERNS = [
  ['EMAIL', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  // Phone numbers, tolerating OCR line wraps, dash variants and OCR digit confusions (S/5, O/0, I/l/1, B/8).
  ['PHONE', /\(?\b[\dSOIlB]{3}\)?[\s.\-‐-―]*[\dSOIlB]{3}[\s.\-‐-―]*\n?\s*[\dSOIlB]{3}\d\b/g],
  // Bare local numbers (555-0166), also across a line wrap.
  ['PHONE', /\b\d{3}[\s.\-‐-―]*\n?\s*\d{4}\b/g],
  ['DOB', /\bDOB[:\s]*\d{1,2}\/\d{1,2}\/\d{2,4}/gi],
  // Labelled identifiers: "Account #MV-88213-04", "Case No. 004417-SNAP-2291", "Tenant ID RG-55812" ...
  ['ID', /\b(?:Account|Acct|Case\s*(?:No\.?|Number)|Client\s*ID|Student\s*ID|Tenant\s*ID|Lease\s*No\.?|Unit\s*Ledger)\s*[#:.]?\s*[A-Z0-9][A-Z0-9\-]{3,}/gi],
  // Court-style case numbers like 26UDBK04417
  ['CASE', /\b\d{2}[A-Z]{2,6}\d{3,}\b/g],
  // US street addresses (street line + optional unit + optional city/state/zip)
  ['ADDRESS', /\b\d{1,5}\s+(?:[NSEW]\.?\s+)?[A-Z][A-Za-z.\-]*(?:\s+[A-Z][A-Za-z.\-]*){0,3}\s+(?:Rd|Road|St|Street|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Way|Loop|Ln|Lane|Ct|Court|Pl|Place|Concourse|Ter|Terrace)\.?(?:,?\s*(?:Apt|Unit|Suite|#)\s*[\w-]+)?(?:[,\n]\s*[A-Z][A-Za-z ]+,\s*[A-Z]{2}\s*\d{5})?/g],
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

// Replace entity strings returned by the on-device model (names, orgs, extra ids) with tokens.
export function applyEntities(text, entities, map) {
  let out = text;
  const list = [];
  for (const [cat, arr] of Object.entries(entities || {})) for (const v of arr || []) if (v && v.trim().length > 2) list.push([cat, v.trim()]);
  list.sort((a, b) => b[1].length - a[1].length); // longest first
  for (const [cat, v] of list) {
    const esc = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    out = out.replace(new RegExp(esc, 'gi'), (m) => map.token(cat.toUpperCase(), m));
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
