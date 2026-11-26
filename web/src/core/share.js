// Caseworker handoff: share ONLY the redacted case with a legal-aid worker under an unguessable code.
// Firestore rules (firestore.rules) bound the shape; this module guarantees the content is redacted.
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, deleteDoc, serverTimestamp, Timestamp } from 'firebase/firestore';
import { app } from './firebase.js';
import { nameParts } from './redact.js';

const auth = getAuth(app);
const db = getFirestore(app);
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const TTL_MS = (7 * 24 - 1) * 3600 * 1000; // just under the 7-day limit in the rules, to absorb clock skew

const signIn = async () => auth.currentUser || (await signInAnonymously(auth)).user;
const newCode = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => ALPHABET[b % 32]).join('');
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Throws if any value the device redacted is still present in anything about to leave the device. */
export function assertRedacted(redactedText, entries, facts = {}) {
  const text = norm([redactedText, ...Object.values(facts || {}).filter((v) => typeof v === 'string')].join(' \n '));
  const has = (v) => new RegExp(`(?<![\\p{L}\\p{N}])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text);
  const leaks = [...entries, ...nameParts(entries)].map((e) => norm(e.value)).filter((v) => v.length > 2 && has(v));
  if (leaks.length) throw new Error(`Refusing to share: ${leaks.length} private detail(s) still visible.`);
}

// `facts` must already be tokenized (redactFacts); this re-checks it along with the text.
export async function createShare({ redactedText, entries, facts, recount, region, lang }) {
  assertRedacted(redactedText, entries, facts);
  const user = await signIn();
  const code = newCode();
  const clip = (s, n) => String(s || '').slice(0, n);
  await setDoc(doc(db, 'shares', code), {
    ownerUid: user.uid,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + TTL_MS),
    schemaVersion: 1,
    lang, region: clip(region, 40),
    docType: facts.doc_type || 'other',
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(facts.deadline || '') ? facts.deadline : '',
    deadlineReason: clip(facts.deadline_reason, 120),
    amountDue: /^\d{1,9}(\.\d{1,2})?$/.test(facts.amount_due || '') ? facts.amount_due : '',
    action: clip(facts.action, 300), summary: clip(facts.summary, 300), senderKind: clip(facts.sender_kind, 80),
    recountDeadline: recount?.status !== 'match' && recount?.computed ? recount.computed : '',
    recountRule: recount ? clip(`${recount.rule.n} ${recount.rule.kind} days from ${recount.rule.start}`, 160) : '',
    redactedText: clip(redactedText, 12000),
  });
  return code;
}

export async function loadShare(code) {
  await signIn();
  const snap = await getDoc(doc(db, 'shares', code.toUpperCase()));
  return snap.exists() ? snap.data() : null;
}

export async function revokeShare(code) {
  await signIn();
  await deleteDoc(doc(db, 'shares', code));
}
