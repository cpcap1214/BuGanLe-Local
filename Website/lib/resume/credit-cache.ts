export type CreditBalance = {
  is_ultra: boolean; is_pro?: boolean; tier?: 'free' | 'pro' | 'ultra'; period: string;
  full: { free_remaining: number; monthly_remaining: number };
  rewrite: { free_remaining: number; monthly_remaining: number };
};
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const creditCacheEvent = 'resume-credits-changed';
export const creditCacheKey = (base: string, owner: string | null) =>
  `resume-credits:v2:${encodeURIComponent(base)}:${encodeURIComponent(owner ?? 'guest')}`;
const month = (now: number) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit',
}).format(now);
export function readCreditCache(storage: Storage, key: string, now = Date.now()) {
  try {
    const item = JSON.parse(storage.getItem(key) || 'null');
    const b = item?.balance;
    if (!b || typeof b.is_ultra !== 'boolean' || b.period !== month(now) ||
        !Number.isFinite(item.savedAt) || item.savedAt > now || now - item.savedAt > 300_000 ||
        !['full', 'rewrite'].every(k => ['free_remaining', 'monthly_remaining'].every(
          f => Number.isInteger(b[k]?.[f]) && b[k][f] >= 0))) return null;
    return { balance: b as CreditBalance, fresh: now - item.savedAt < 60_000 };
  } catch { return null; }
}
export function creditCacheVersion(storage: Storage, key: string) {
  try { return storage.getItem(key + ':version'); } catch { return null; }
}
export function writeCreditCache(storage: Storage, key: string, balance: CreditBalance, version: string | null, now = Date.now()) {
  try {
    if (creditCacheVersion(storage, key) !== version) return;
    storage.setItem(key, JSON.stringify({ balance, savedAt: now }));
  } catch { /* Restricted storage must not block live balances. */ }
}
export function invalidateCreditCache(base: string, owner: string | null) {
  if (typeof window === 'undefined') return;
  const key = creditCacheKey(base, owner);
  try {
    localStorage.setItem(key + ':version', crypto.randomUUID());
    localStorage.removeItem(key);
  } catch { /* Refresh the current page even if storage is unavailable. */ }
  window.dispatchEvent(new CustomEvent(creditCacheEvent, { detail: key }));
}

/**
 * A batch item that fails refunds its credit. Polling GET /batches must not
 * invalidate the cached balance on every poll, only when a new failure appears.
 * Returns the ids to remember and whether the balance may have changed.
 */
export function batchRefunds(
  seen: ReadonlySet<string> | undefined,
  batches: readonly { items: readonly { id: string; status: string }[] }[],
) {
  const failed = new Set(batches.flatMap((batch) => batch.items.filter((item) => item.status === 'failed').map((item) => item.id)));
  const changed = seen !== undefined && [...failed].some((id) => !seen.has(id));
  return { failed, changed };
}
