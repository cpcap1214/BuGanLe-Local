'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '../../lib/resume/api';
import { toResumeJob } from '../../lib/resume/job-target';
import type { Job } from '../../lib/career/data';
import type { JobSet, JobSetKey, ResumeDocument } from '../../lib/resume/types';

export const jobSetNames: Record<JobSetKey, string> = { '2027-internships': '2027 實習', '2027-new-grad': '2027 New Grad' };
export function useJobSets(owner: string | null, enabled: boolean) {
  const [state, setState] = useState<{ owner: string | null; sets: JobSet[] }>({ owner: null, sets: [] });
  const [key, setKey] = useState<JobSetKey>('2027-internships');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const identity = useRef(owner);
  const pending = useRef(false);
  useEffect(() => {
    identity.current = owner; pending.current = false;
    if (!owner) api.invalidateIdentity();
    let active = true;
    queueMicrotask(() => { if (active) { setBusy(false); setError(''); } });
    return () => { active = false; };
  }, [owner]);
  useEffect(() => {
    if (!owner || !enabled) return;
    let active = true;
    api.bindIdentity(owner);
    api.health().then(() => api.jobSets()).then(sets => {
      if (active) { setState({ owner, sets }); setError(''); }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : '無法載入履歷來源。'); });
    return () => { active = false; };
  }, [owner, enabled, retry]);
  const sets = state.owner === owner ? state.sets : [];
  const collection = sets.find(item => item.key === key) || { key, name: jobSetNames[key], revision: 1, data: { jobs: [], document_id: '', uploaded: null } };
  const ready = sets.length > 0;
  const mutate = useCallback(async (target: JobSetKey, action: Parameters<typeof api.updateJobSet>[1]) => {
    if (!owner || pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try {
      api.bindIdentity(owner);
      const updated = await api.updateJobSet(target, action);
      if (identity.current === owner) setState(current => current.owner === owner ? { owner, sets: current.sets.map(item => item.key === updated.key ? updated : item) } : current);
    } catch (e) {
      if (identity.current === owner) { setError(e instanceof Error ? e.message : '儲存失敗，請重試。'); setRetry(n => n + 1); }
      throw e;
    } finally { if (identity.current === owner) { pending.current = false; setBusy(false); } }
  }, [owner]);
  async function toggle(job: Job) {
    const included = collection.data.jobs.some(item => item.id === job.id);
    try { await mutate(key, included ? { action: 'remove', job_id: job.id } : { action: 'add', job: toResumeJob(job) }); }
    catch { /* The shared Set error includes recovery. */ }
  }
  async function remove(id: string) {
    try { await mutate(key, { action: 'remove', job_id: id }); } catch { /* Shown in the toolbar. */ }
  }
  const saveSource = (document_id: string, uploaded: ResumeDocument | null) => mutate(key, { action: 'source', revision: collection.revision, document_id, uploaded });
  return { key, setKey, collection, ready, busy, error, reload: () => setRetry(n => n + 1), toggle, remove, saveSource };
}
