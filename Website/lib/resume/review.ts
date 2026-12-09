import type { Resume, Entry } from './types';
export type ReviewChange = {
  key: string;
  label: string;
  before: string;
  after: string;
  reason: string;
  requirement: string;
  entryId?: string;
  apply: (r: Resume, accept: boolean) => Resume;
};
const describe = (e?: Entry) =>
  e
    ? [
        e.title,
        e.organization,
        e.date,
        e.location,
        ...e.bullets.map((b) => b.text),
      ]
        .filter(Boolean)
        .join('\n')
    : '未包含這段經歷';
function putInOrder<T extends { id: string }>(items: T[], value: T, reference: T[]): T[] {
  if (items.some((item) => item.id === value.id))
    return items.map((item) => item.id === value.id ? structuredClone(value) : item);
  const nextIds = reference.slice(reference.findIndex((item) => item.id === value.id) + 1).map((item) => item.id);
  const nextIndex = items.findIndex((item) => nextIds.includes(item.id));
  const index = nextIndex < 0 ? items.length : nextIndex;
  return [...items.slice(0, index), structuredClone(value), ...items.slice(index)];
}
export function reviewChanges(
  original: Resume,
  proposed: Resume,
): ReviewChange[] {
  const changes: ReviewChange[] = [];
  const names = {
    name: '姓名',
    email: 'Email',
    location: '所在地',
    phone: '電話',
    website: '網站',
    summary: '個人簡介',
    skills: '技能',
  };
  for (const field of Object.keys(names) as (keyof typeof names)[]) {
    if (original[field] !== proposed[field])
      changes.push({
        key: field,
        label: names[field],
        before: original[field],
        after: proposed[field],
        reason: '請確認這項調整符合你的原始經歷。',
        requirement: '',
        apply: (r, a) => ({
          ...r,
          [field]: a ? proposed[field] : original[field],
        }),
      });
  }
  for (const id of new Set([
    ...original.entries.map((e) => e.id),
    ...proposed.entries.map((e) => e.id),
  ])) {
    const old = original.entries.find((e) => e.id === id),
      next = proposed.entries.find((e) => e.id === id);
    if (!old || !next) {
      changes.push({
        key: `entry:${id}`,
        entryId: id,
        label: (next || old)!.title,
        before: describe(old),
        after: describe(next),
        reason: '經歷選擇已調整，請確認是否納入這份履歷。',
        requirement: '',
        apply: (r, a) => {
          const e = a ? next : old;
          return {
            ...r,
            entries: e
              ? putInOrder(r.entries, e, a ? proposed.entries : original.entries)
              : r.entries.filter((v) => v.id !== id),
          };
        },
      });
      continue;
    }
    const meta = (e: Entry) => ({
      section: e.section,
      title: e.title,
      organization: e.organization,
      date: e.date,
      location: e.location,
    });
    if (JSON.stringify(meta(old)) !== JSON.stringify(meta(next)))
      changes.push({
        key: `meta:${id}`,
        entryId: id,
        label: `${next.title} · 基本資訊`,
        before: describe({ ...old, bullets: [] }),
        after: describe({ ...next, bullets: [] }),
        reason: '分類或日期已調整，請核對。',
        requirement: '',
        apply: (r, a) => ({
          ...r,
          entries: r.entries.map((e) =>
            e.id === id ? { ...e, ...meta(a ? next : old) } : e,
          ),
        }),
      });
    for (const bid of new Set([
      ...old.bullets.map((b) => b.id),
      ...next.bullets.map((b) => b.id),
    ])) {
      const b = old.bullets.find((v) => v.id === bid),
        n = next.bullets.find((v) => v.id === bid);
      if (b?.text === n?.text) continue;
      changes.push({
        key: `bullet:${id}:${bid}`,
        entryId: id,
        label: next.title,
        before: b?.text || '（新增內容）',
        after: n?.text || '（移除此點）',
        reason: n?.reason || '調整表達與職缺相關性，請確認沒有超出實際經歷。',
        requirement: n?.requirement || '',
        apply: (r, a) => ({
          ...r,
          entries: r.entries.map((e) => {
            if (e.id !== id) return e;
            const chosen = a ? n : b;
            return {
              ...e,
              bullets: chosen
                ? putInOrder(e.bullets, chosen, a ? next.bullets : old.bullets)
                : e.bullets.filter((v) => v.id !== bid),
            };
          }),
        }),
      });
    }
  }
  const before = original.entries.map((e) => e.id),
    after = proposed.entries.map((e) => e.id);
  if (
    before.length === after.length &&
    before.every((id) => after.includes(id)) &&
    before.join() !== after.join()
  )
    changes.push({
      key: 'order',
      label: '經歷排序',
      before: original.entries.map((e) => e.title).join('\n'),
      after: proposed.entries.map((e) => e.title).join('\n'),
      reason: '將相關經歷優先呈現。',
      requirement: '',
      apply: (r, a) => {
        const order = a ? after : before;
        return {
          ...r,
          entries: [...r.entries].sort(
            (x, y) => (order.includes(x.id) ? order.indexOf(x.id) : order.length) - (order.includes(y.id) ? order.indexOf(y.id) : order.length),
          ),
        };
      },
    });
  return changes;
}

export function applyAllReviewChanges(resume: Resume, changes: ReviewChange[], decisions: Record<string, boolean>) {
  return {
    resume: changes.reduce((current, change) => change.apply(current, true), resume),
    review_decisions: { ...decisions, ...Object.fromEntries(changes.map(change => [change.key, true])) },
  };
}
