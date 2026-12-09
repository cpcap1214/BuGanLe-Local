/** Component-owned, memory-only cache. Never persists personalized results. */
export function createRecommendationCache<T>(ttlMs = 60_000, now = Date.now) {
  let scope = '';
  let generation = 0;
  const entries = new Map<string, { value?: T; expires: number; pending?: Promise<T> }>();
  function clear() {
    generation++;
    entries.clear();
  }
  function selectScope(next: string) {
    if (next !== scope) {
      clear();
      scope = next;
    }
  }
  function read(next: string, window: string): T | undefined {
    selectScope(next);
    const entry = entries.get(window);
    return entry && entry.expires > now() ? entry.value : undefined;
  }
  function load(next: string, window: string, fetcher: () => Promise<T>): Promise<T> {
    const cached = read(next, window);
    if (cached !== undefined) return Promise.resolve(cached);
    const existing = entries.get(window)?.pending;
    if (existing) return existing;
    const startedGeneration = generation;
    const entry: { value?: T; expires: number; pending?: Promise<T> } = { expires: 0 };
    const pending = Promise.resolve().then(() => {
      if (generation !== startedGeneration) throw new Error('Recommendation context changed');
      return fetcher();
    }).then((value) => {
      if (generation !== startedGeneration) throw new Error('Recommendation context changed');
      entry.value = value;
      entry.expires = now() + ttlMs;
      return value;
    }).catch((error) => {
      if (entries.get(window) === entry) entries.delete(window);
      throw error;
    }).finally(() => { entry.pending = undefined; });
    entry.pending = pending;
    entries.set(window, entry);
    return pending;
  }
  return { read, load, clear };
}
