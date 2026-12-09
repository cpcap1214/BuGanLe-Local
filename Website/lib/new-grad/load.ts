import type { OpportunityJob } from '../opportunities/types';

// Match the title signals accepted by newGradEvidence, including roles whose
// graduation/start year only appears in their description or qualifications.
const queries = ['2027', 'grad', 'campus', '新鮮人', '應屆', '校園', '預聘'];
export async function loadNewGradJobs(
  signal: AbortSignal,
  config: { url: string; key: string },
  fetcher: typeof fetch = fetch,
): Promise<OpportunityJob[]> {
  const rows = new Map<string, OpportunityJob>();
  // Keep requests bounded; never publish a partial successful refresh.
  for (let batch = 0; batch < queries.length; batch += 3) {
    await Promise.all(
      queries.slice(batch, batch + 3).map(async (query) => {
        const pageSize = 500;
        for (let offset = 0; offset < 50000; offset += pageSize) {
          const response = await fetcher(
            `${config.url}/rest/v1/rpc/browse_jobs`,
            {
              method: 'POST',
              signal,
              cache: 'no-store',
              headers: {
                apikey: config.key,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                p_query: query,
                p_limit: pageSize,
                p_offset: offset,
              }),
            },
          );
          if (!response.ok) throw new Error('New grad sync unavailable');
          const page: unknown = await response.json();
          if (
            !Array.isArray(page) ||
            page.some((j) => !j || typeof j.id !== 'string' || !j.payload)
          )
            throw new Error('Invalid new grad feed');
          for (const job of page as OpportunityJob[]) rows.set(job.id, job);
          if (page.length < pageSize) return;
        }
        throw new Error('Incomplete new grad feed');
      }),
    );
  }
  return [...rows.values()];
}
