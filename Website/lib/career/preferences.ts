import catalog from './mobile-preferences.json';
export { catalog };
export type SearchAnswers = Record<string, string | string[]>;
export type Profile = {
  user_id: string;
  current_title: string | null;
  experience_range: string | null;
  current_city: string | null;
  target_roles: string[];
  preferred_cities: string[];
  core_skills: string[];
  preferred_industries: string[];
  preferred_work_mode: string | null;
  job_search: SearchAnswers;
  updated_at: string;
  quick_onboarding_completed_at: string | null;
  onboarding_completed_at: string | null;
};
export type Preferences = {
  title: string;
  experience: string;
  city: string;
  roles: string[];
  cities: string[];
  skills: string[];
  industries: string[];
  workMode: string;
  search: SearchAnswers;
};
export const blankPreferences: Preferences = {
  title: '',
  experience: '',
  city: '',
  roles: [],
  cities: [],
  skills: [],
  industries: [],
  workMode: '',
  search: {},
};
export const toPreferences = (p: Profile | null): Preferences =>
  p
    ? {
        title: p.current_title ?? '',
        experience: p.experience_range ?? '',
        city: p.current_city ?? '',
        roles: [...p.target_roles],
        cities: [...p.preferred_cities],
        skills: [...p.core_skills],
        industries: [...(p.preferred_industries ?? [])],
        workMode: p.preferred_work_mode ?? '',
        search: structuredClone(p.job_search ?? {}),
      }
    : structuredClone(blankPreferences);

export function answerSearch(
  search: SearchAnswers,
  key: string,
  value: string | string[] | null,
): SearchAnswers {
  const next = { ...search };
  if (value === null || (Array.isArray(value) && !value.length))
    delete next[key];
  else next[key] = value;
  if (key === 'student_status' && value !== 'studying') {
    delete next.studying_degree;
    delete next.graduation_month;
  }
  if (key === 'job_types') {
    const types = Array.isArray(value) ? value : [];
    if (!types.includes('full_time')) delete next.full_time_start;
    if (!types.includes('internship'))
      for (const k of [
        'internship_start',
        'internship_days',
        'internship_months',
        'internship_period',
      ])
        delete next[k];
  }
  if (key === 'career_change' && value !== 'yes') {
    delete next.related_experience;
    delete next.entry_level;
  }
  return next;
}
export function toggleAnswer(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : value === 'none'
      ? ['none']
      : [...values.filter((v) => v !== 'none'), value];
}
export const normalizeValue = (value: string) =>
  value.trim().replace(/\s+/g, ' ');
export function validateValues(values: string[], max: number) {
  if (
    values.length > max ||
    values.some((v) => !v || v !== normalizeValue(v) || v.length > 40) ||
    new Set(values.map((v) => v.toLowerCase())).size !== values.length
  )
    throw new Error(`請確認每項不超過 40 字、不重複，且最多 ${max} 項。`);
}
export function profileUpdate(previous: Profile | null, draft: Preferences) {
  for (const [values, max] of [
    [draft.roles, 5],
    [draft.cities, 5],
    [draft.skills, 20],
    [draft.industries, 5],
  ] as const)
    validateValues(values, max);
  const types = draft.search.job_types;
  if (
    !draft.roles.length ||
    !draft.cities.length ||
    !Array.isArray(types) ||
    !types.length
  )
    throw new Error('請完成三個必填項目：理想職務、工作地點、工作類型。');
  if (draft.cities.includes('不限地點') && draft.cities.length > 1)
    throw new Error('不限地點不能與其他城市同時選擇。');
  if (draft.title.length > 100 || draft.city.length > 60)
    throw new Error('請確認職稱與城市長度。');
  if (
    draft.experience &&
    !catalog.experience.some((o) => o.value === draft.experience)
  )
    throw new Error('請重新選擇正職年資。');
  if (
    draft.workMode &&
    !catalog.workModes.some((o) => o.value === draft.workMode)
  )
    throw new Error('請重新選擇工作模式。');
  for (const [key, value] of Object.entries(draft.search)) {
    const q = catalog.questions.find((q) => q.key === key);
    if (!q) throw new Error('請確認求職資訊。');
    if (q.kind === 'fields') {
      if (!Array.isArray(value)) throw new Error('請確認科系資料。');
      validateValues(value, 3);
    } else if (q.kind === 'month') {
      if (
        typeof value !== 'string' ||
        !(
          /^(20\d{2})-(0[1-9]|1[0-2])$/.test(value) ||
          value === 'unsure' ||
          (key !== 'graduation_month' && value === 'anytime')
        )
      )
        throw new Error('請確認年月。');
    } else if (q.kind === 'multiple') {
      if (
        !Array.isArray(value) ||
        new Set(value).size !== value.length ||
        value.some((v) => !q.options.some((o) => o.value === v)) ||
        (value.includes('none') && value.length > 1)
      )
        throw new Error('請確認複選項目。');
    } else if (
      typeof value !== 'string' ||
      !q.options.some((o) => o.value === value)
    )
      throw new Error('請確認求職資訊選項。');
  }
  const complete =
    normalizeValue(draft.title) &&
    draft.experience &&
    normalizeValue(draft.city) &&
    draft.skills.length &&
    draft.industries.length &&
    draft.workMode;
  return {
    current_title: normalizeValue(draft.title) || null,
    experience_range: draft.experience || null,
    current_city: normalizeValue(draft.city) || null,
    target_roles: draft.roles,
    preferred_cities: draft.cities,
    core_skills: draft.skills,
    preferred_industries: draft.industries,
    preferred_work_mode: draft.workMode || null,
    job_search: draft.search,
    // Match CareerProfile.copyWith: a sparse edit cannot stay legacy-complete.
    onboarding_completed_at: complete
      ? (previous?.onboarding_completed_at ?? null)
      : null,
    quick_onboarding_completed_at:
      previous?.quick_onboarding_completed_at ??
      previous?.onboarding_completed_at ??
      new Date().toISOString(),
  };
}
export function recommendedSkills(roles: string[]) {
  const result = new Set<string>();
  for (const role of roles) {
    for (const skill of (catalog.roleSkills as Record<string, string[]>)[
      role
    ] ?? [])
      result.add(skill);
    if (result.size >= 12) break;
  }
  return [...result].slice(0, 12);
}
export function searchSkills(query: string, limit = 24) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return [...new Set(catalog.skillCategories.flatMap((c) => c.skills))]
    .filter((skill) =>
      `${skill} ${(catalog.skillAliases as Record<string, string>)[skill] ?? ''}`
        .toLowerCase()
        .includes(q),
    )
    .slice(0, limit);
}
