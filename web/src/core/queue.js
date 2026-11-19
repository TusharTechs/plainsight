// Offline queue for cloud explanations. Only REDACTED text is ever stored here;
// the token map (real names) never leaves memory/this device's case store.
const KEY = 'plainsight.queue.v1';

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* storage unavailable */ } };

export const enqueue = (job) => { const q = read(); q.push({ ...job, queuedAt: Date.now() }); write(q); return q.length; };
export const pending = () => read();
export async function drain(handler) {
  const q = read(); const left = [];
  for (const job of q) { try { await handler(job); } catch { left.push(job); } }
  write(left);
  return q.length - left.length;
}
