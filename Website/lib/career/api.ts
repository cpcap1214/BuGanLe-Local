import type { SupabaseClient } from '@supabase/supabase-js';
import {localClient} from './local-client';
import {mapJob,type Company,type Job,type JobRow} from './data';
export const SUPABASE_URL='/api/local-supabase';
export const PUBLIC_KEY='local-public';
export const client=()=>localClient as unknown as SupabaseClient;
/**
 * True when supabase-js has a persisted session in this browser. It only lets the
 * UI render the signed-in layout before INITIAL_SESSION confirms the account; no
 * private data is shown or requested until auth resolves.
 */
export function hasStoredSession(){try{return sessionStorage.getItem('buganle-local-signed-in')==='1';}catch{return false;}}
export { blankPreferences, toPreferences } from './preferences';
export type { Profile, Preferences } from './preferences';
import { profileUpdate, type Profile, type Preferences } from './preferences';
export async function companies(): Promise<Company[]> {
  const { data, error } = await client().rpc('browse_companies');
  if (error) throw error;
  return data.map(
    (r: { company_id: string; company_name: string; job_count: number }) => ({
      id: r.company_id,
      name: r.company_name,
      jobCount: Number(r.job_count),
    }),
  );
}
export async function browse(params: Record<string, unknown>): Promise<Job[]> {
  const { data, error } = await client().rpc('browse_jobs', params);
  if (error) throw error;
  return data.map(mapJob);
}
export async function feed(
  section: string,
  cursor?: string,
  recommendationWindow: '7d' | 'all' = '7d',
) {
  const data = await invoke<{
    next_cursor: string | null;
    request_id: string;
    algorithm_version: string;
    items: {
      job: JobRow;
      reasons: { message: string }[];
      rank: number;
      score: number | null;
    }[];
  }>('jobs-feed', {
    section,
    limit: section === 'recommended' ? 10 : 30,
    ...(section === 'recommended' ? { recommendation_window: recommendationWindow } : {}),
    ...(cursor ? { cursor } : {}),
  });
  return {
    cursor: data.next_cursor as string | null,
    jobs: data.items.map((item) => ({
      ...mapJob(item.job),
      reasons: (item.reasons ?? []).map((r: { message: string }) => r.message),
      feedback: {
        request_id: data.request_id,
        section,
        rank: item.rank,
        score: item.score,
        algorithm_version: data.algorithm_version,
      },
    })) as Job[],
  };
}
export async function invoke<T = Record<string, unknown>>(
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await client().functions.invoke(name, { body });
  if (error) {
    let code = '';
    try {
      code = JSON.stringify(await error.context?.json());
    } catch {
      /* response may be empty */
    }
    throw new Error(
      code.includes('pro_required')
        ? '追蹤公司需要 Pro；可在 App 管理方案。'
        : '暫時無法完成，請稍後再試。',
    );
  }
  return data as T;
}
export async function feedback(job: Job, action: string, reason?: string) {
  await invoke('job-feedback', {
    job_id: job.id,
    action,
    ...job.feedback,
    ...(reason ? { hide_reason: reason } : {}),
  });
}
export async function profile(userId: string): Promise<Profile | null> {
  const { data, error } = await client()
    .from('career_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}
export async function saveProfile(
  userId: string,
  previous: Profile | null,
  draft: Preferences,
): Promise<Profile> {
  const update = profileUpdate(previous, draft);
  // Only touch edited columns. Protect changes made in the App while the dialog was open.
  const result = previous
    ? await client()
        .from('career_profiles')
        .update(update)
        .eq('user_id', userId)
        .eq('updated_at', previous.updated_at)
        .select('*')
        .maybeSingle()
    : await client()
        .from('career_profiles')
        .insert({ user_id: userId, ...update })
        .select('*')
        .single();
  if (result.error) throw new Error('無法儲存偏好，請重新開啟後再試。');
  if (!result.data)
    throw new Error('資料已在其他裝置更新，請關閉並重新開啟偏好。');
  return result.data;
}
export async function followedCompanies(): Promise<string[]> {
  const result: string[] = [];
  let after: string | null = null;
  do {
    const response: {
      data: {
        items: { company_id: string }[];
        next_cursor: string | null;
      } | null;
      error: unknown;
    } = await client().functions.invoke<{
      items: { company_id: string }[];
      next_cursor: string | null;
    }>(`company-follows${after ? `?after=${encodeURIComponent(after)}` : ''}`, {
      method: 'GET',
    });
    if (response.error) throw response.error;
    const data = response.data!;
    result.push(...data.items.map((r: { company_id: string }) => r.company_id));
    after = data.next_cursor;
  } while (after);
  return result;
}

/**
 * Active jobs by id, in the given order. Used by the curated 2027 directories,
 * whose entries point at crawled jobs; removed or inactive jobs are skipped.
 */
export async function jobsByIds(ids: string[]): Promise<Job[]> {
  const rows: JobRow[] = [];
  for (let i = 0; i < ids.length; i += 60) {
    const { data, error } = await client()
      .from('jobs')
      .select('id,company_id,company_name,work_mode,job_type,last_seen_at,payload')
      .in('id', ids.slice(i, i + 60))
      .eq('status', 'active');
    if (error) throw error;
    rows.push(...(data as JobRow[]));
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [mapJob(row)] : [];
  });
}

export async function browsePages(
  params: Record<string, unknown>,
  page: number,
): Promise<Job[]> {
  const result = await Promise.all(
    Array.from({ length: page + 1 }, (_, i) =>
      browse({ ...params, p_offset: i * 30, p_limit: i === page ? 31 : 30 }),
    ),
  );
  return result.flat();
}
