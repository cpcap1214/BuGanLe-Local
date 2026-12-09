import type { InternshipJob } from './types';

export async function loadInternshipJobs(signal: AbortSignal, config: {url: string; key: string}, fetcher: typeof fetch = fetch): Promise<InternshipJob[]> {
  const rows: InternshipJob[] = [];
  const pageSize = 500;
  for (let offset = 0; offset < 50000; offset += pageSize) {
    const response = await fetcher(`${config.url}/rest/v1/rpc/browse_jobs`, {
      method: 'POST', signal, cache: 'no-store',
      headers: { apikey: config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_job_type: 'internship', p_limit: pageSize, p_offset: offset }),
    });
    if (!response.ok) throw new Error('Internship sync unavailable');
    const page: unknown = await response.json();
    if (!Array.isArray(page) || page.some(j => !j || typeof j.id !== 'string' || !j.payload)) throw new Error('Invalid internship feed');
    rows.push(...page as InternshipJob[]);
    if (page.length < pageSize) return rows;
  }
  throw new Error('Incomplete internship feed');
}
