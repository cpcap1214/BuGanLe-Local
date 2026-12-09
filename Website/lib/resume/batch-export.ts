/** Render PDFs the server has not prepared yet, matching the two render workers and staying below the per-account queue limit. */
export async function prepareBatchExports<T>(
  items: readonly T[],
  render: (item: T) => Promise<string | null>,
  progress: (completed: number, total: number) => void,
  isActive: () => boolean,
): Promise<boolean> {
  let next = 0;
  let completed = 0;
  let stopped = false;
  let failure: { error: unknown } | undefined;
  async function worker() {
    while (!stopped && isActive() && next < items.length) {
      const item = items[next++];
      try {
        if (!await render(item)) {
          stopped = true;
          return;
        }
        completed++;
        if (!stopped && isActive()) progress(completed, items.length);
      } catch (error) {
        failure ??= { error };
        stopped = true;
      }
    }
  }
  // Drain both workers before releasing the UI lock or allowing a retry.
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, worker));
  if (failure) throw failure.error;
  return !stopped && isActive() && completed === items.length;
}
