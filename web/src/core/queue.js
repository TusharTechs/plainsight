// Offline queue for cloud explanations. Only REDACTED text is ever stored here;
// the token map (real names) never leaves memory. Jobs expire after a day.
const KEY = 'plainsight.queue.v1';
const TTL_MS = 24 * 3600 * 1000;

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((j) => Date.now() - (j.queuedAt || 0) < TTL_MS); } catch { return []; } };
const write = (q) => { try { q.length ? localStorage.setItem(KEY, JSON.stringify(q)) : localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

export const enqueue = (job) => { const q = read(); q.push({ ...job, queuedAt: Date.now() }); write(q); return q.length; };
export const pending = () => read();
/** Sends each queued job; `isLive(job)` says whether its letter is still open (its names can only be restored there). */
export async function drain(handler, isLive = () => true) {
  const done = new Set();
  for (const job of read()) {
    if (!isLive(job)) { done.add(job.queuedAt); continue; } // the letter (and its private details) is gone after a reload
    try { await handler(job); done.add(job.queuedAt); } catch { /* keep for the next reconnect */ }
  }
  write(read().filter((j) => !done.has(j.queuedAt))); // re-read: a job may have been queued meanwhile
  return done.size;
}
