export type CompanyItem = { job_id: string; company_id: string; company_name: string; title: string };
export function companyMessage(items: CompanyItem[]) {
  const companies = [...new Map(items.map(j => [j.company_id, j.company_name])).values()];
  const names = companies.slice(0, 2).map(n => n.length > 30 ? n.slice(0, 29) + '…' : n).join('、');
  return { title: '追蹤公司有新職缺', body: `${names}${companies.length > 2 ? ` 等 ${companies.length} 家公司` : ''}新增 ${items.length} 個職缺，點開看看。` };
}
export function companySendWindow(now: Date) {
  const local = new Date(now.getTime() + 8 * 3600000);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  return minute >= 570 && minute < 720;
}
// A frozen digest must not silently change between devices or retries.
export function snapshotStillEligible(snapshot: CompanyItem[], current: CompanyItem[]) {
  const ids = new Set(current.map(j => j.job_id));
  return snapshot.length > 0 && snapshot.every(j => ids.has(j.job_id));
}
