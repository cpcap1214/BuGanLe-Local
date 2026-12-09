'use client';
import { useEffect, useState } from 'react';
import {
  catalog,
  answerSearch,
  toggleAnswer,
  normalizeValue,
  recommendedSkills,
  searchSkills,
  type Preferences,
} from '../../lib/career/preferences';

const preferenceSections = [
  { id: 'background', label: '目前背景' },
  { id: 'direction', label: '求職方向' },
  { id: 'skills', label: '技能與偏好' },
  { id: 'experience', label: '學歷與經驗' },
  { id: 'conditions', label: '其他工作條件' },
];
export function PreferencesNavigation({
  disabled = false,
}: {
  disabled?: boolean;
}) {
  const [active, setActive] = useState('background');
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let current = 'background';
        const scrollPadding =
          parseFloat(
            getComputedStyle(document.documentElement).scrollPaddingTop,
          ) || 0;
        for (const section of preferenceSections) {
          const target = document.getElementById(`preference-${section.id}`);
          if (!target) continue;
          const offset =
            parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
          if (target.getBoundingClientRect().top <= offset + scrollPadding + 1)
            current = section.id;
        }
        setActive(current);
      });
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return (
    <nav className="career-preference-navigation" aria-label="求職偏好區塊">
      <span className="career-preference-nav-title">設定區塊</span>
      {preferenceSections.map((section, index) => (
        <button
          type="button"
          key={section.id}
          disabled={disabled}
          aria-current={active === section.id ? 'location' : undefined}
          aria-controls={`preference-${section.id}`}
          onClick={() => {
            const target = document.getElementById(`preference-${section.id}`);
            if (!target) return;
            target
              .querySelector<HTMLElement>('h2')
              ?.focus({ preventScroll: true });
            target.scrollIntoView({
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
                .matches
                ? 'instant'
                : 'smooth',
              block: 'start',
            });
            setActive(section.id);
          }}
        >
          <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          {section.label}
        </button>
      ))}
    </nav>
  );
}

type Option = { value: string; label: string };
const options = (items: string[]) =>
  items.map((value) => ({ value, label: value }));
function Choices({
  label,
  items,
  selected,
  onToggle,
  onClear,
}: {
  label: string;
  items: Option[];
  selected: string[];
  onToggle: (v: string) => void;
  onClear?: () => void;
}) {
  return (
    <fieldset className="career-pref-field">
      <legend>{label}</legend>
      {onClear && selected.length > 0 && (
        <button type="button" className="career-pref-clear" onClick={onClear}>
          清除
        </button>
      )}
      <div className="career-pref-choices">
        {items.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={selected.includes(o.value)}
            className="career-pref-chip"
            onClick={() => onToggle(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
function AddValue({
  label,
  onAdd,
}: {
  label: string;
  onAdd: (v: string) => boolean;
}) {
  const [open, setOpen] = useState(false),
    [value, setValue] = useState('');
  return open ? (
    <div className="career-pref-add">
      <input
        aria-label={label}
        placeholder={label}
        maxLength={40}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (onAdd(value)) {
              setValue('');
              setOpen(false);
            }
          }
        }}
      />
      <button
        type="button"
        className="career-button secondary"
        onClick={() => {
          if (onAdd(value)) {
            setValue('');
            setOpen(false);
          }
        }}
      >
        新增
      </button>
      <button
        type="button"
        className="career-text-link"
        onClick={() => setOpen(false)}
      >
        取消
      </button>
    </div>
  ) : (
    <button
      type="button"
      className="career-text-link"
      onClick={() => setOpen(true)}
    >
      ＋ {label}
    </button>
  );
}
export function PreferencesFields({
  draft,
  onChange,
  onError,
}: {
  draft: Preferences;
  onChange: (value: Preferences) => void;
  onError: (value: string) => void;
}) {
  const [query, setQuery] = useState(''),
    [browse, setBrowse] = useState(false);
  const update = (patch: Partial<Preferences>) => {
    onError('');
    onChange({ ...draft, ...patch });
  };
  const changeAnswer = (key: string, value: string | string[] | null) => {
    if (key === 'job_types' && (!value || !value.length)) {
      onError('工作類型至少保留一項');
      return;
    }
    update({ search: answerSearch(draft.search, key, value) });
  };
  function toggleList(
    key: 'roles' | 'cities' | 'skills' | 'industries',
    value: string,
  ) {
    const values = draft[key];
    if (values.includes(value)) {
      if ((key === 'roles' || key === 'cities') && values.length === 1) {
        onError('每個項目至少保留一項');
        return;
      }
      update({ [key]: values.filter((v) => v !== value) });
      return;
    }
    let next = values;
    if (key === 'cities')
      next = value === '不限地點' ? [] : values.filter((v) => v !== '不限地點');
    const max = key === 'skills' ? 20 : 5;
    if (next.length >= max) {
      onError(`最多選擇 ${max} 項`);
      return;
    }
    update({ [key]: [...next, value] });
  }
  function add(
    key: 'roles' | 'skills' | 'industries' | 'education_fields',
    raw: string,
  ) {
    const value = normalizeValue(raw);
    if (!value || value.length > 40) {
      onError('請輸入 40 字以內的內容');
      return false;
    }
    const values =
      key === 'education_fields'
        ? ((draft.search[key] as string[]) ?? [])
        : draft[key];
    if (values.some((v) => v.toLowerCase() === value.toLowerCase()))
      return true;
    const max = key === 'skills' ? 20 : key === 'education_fields' ? 3 : 5;
    if (values.length >= max) {
      onError(`最多選擇 ${max} 項`);
      return false;
    }
    if (key === 'education_fields') changeAnswer(key, [...values, value]);
    else update({ [key]: [...values, value] });
    return true;
  }
  const listField = (
    key: 'roles' | 'cities' | 'industries',
    label: string,
    suggestions: string[],
  ) => (
    <section>
      <Choices
        label={label}
        items={options([...new Set([...suggestions, ...draft[key]])])}
        selected={draft[key]}
        onToggle={(v) => toggleList(key, v)}
      />
      {key === 'cities' ? (
        <label className="career-pref-city">
          選擇其他城市
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) toggleList('cities', e.target.value);
            }}
          >
            <option value="">其他城市</option>
            {catalog.cities
              .filter(
                (c) => !suggestions.includes(c) && !draft.cities.includes(c),
              )
              .map((c) => (
                <option key={c}>{c}</option>
              ))}
          </select>
        </label>
      ) : (
        <AddValue
          label={key === 'roles' ? '新增理想職務' : '新增偏好產業'}
          onAdd={(v) => add(key, v)}
        />
      )}
    </section>
  );
  const question = (key: string) => {
    const q = catalog.questions.find((q) => q.key === key)!;
    const value = draft.search[key];
    const selected = Array.isArray(value) ? value : value ? [value] : [];
    if (q.kind === 'fields')
      return (
        <section key={key}>
          <Choices
            label={`${q.label}（選填）`}
            items={options(selected)}
            selected={selected}
            onToggle={(v) =>
              changeAnswer(
                key,
                selected.filter((s) => s !== v),
              )
            }
            onClear={() => changeAnswer(key, null)}
          />
          <AddValue
            label="新增科系／專業領域"
            onAdd={(v) => add('education_fields', v)}
          />
        </section>
      );
    if (q.kind === 'month')
      return (
        <section key={key}>
          <Choices
            label={`${q.label}（選填）`}
            items={[
              ...(key === 'graduation_month'
                ? []
                : [{ value: 'anytime', label: '隨時可以' }]),
              { value: 'unsure', label: '尚未確定' },
            ]}
            selected={selected}
            onToggle={(v) => changeAnswer(key, v)}
            onClear={() => changeAnswer(key, null)}
          />
          <label>
            選擇年月
            <input
              type="month"
              aria-label={q.label}
              min="2000-01"
              max="2099-12"
              value={
                typeof value === 'string' && /^20\d{2}-\d{2}$/.test(value)
                  ? value
                  : ''
              }
              onChange={(e) => changeAnswer(key, e.target.value || null)}
            />
          </label>
        </section>
      );
    return (
      <Choices
        key={key}
        label={`${q.label}（選填）`}
        items={q.options}
        selected={selected}
        onToggle={(v) =>
          changeAnswer(
            key,
            q.kind === 'multiple' ? toggleAnswer(selected, v) : v,
          )
        }
        onClear={() => changeAnswer(key, null)}
      />
    );
  };
  const suggested = (
    query.trim()
      ? searchSkills(query, browse ? 60 : 24)
      : recommendedSkills(draft.roles)
  ).filter((s) => !draft.skills.includes(s));
  const jobTypes = (draft.search.job_types as string[]) ?? [];
  return (
    <div className="career-pref-sections">
      <section
        id="preference-background"
        className="career-pref-section"
        aria-labelledby="preference-background-title"
      >
        <h2 id="preference-background-title" tabIndex={-1}>
          目前背景
        </h2>
        <div className="career-pref-fields">
          <section>
            <label>
              目前職稱（選填）
              <input
                maxLength={100}
                value={draft.title}
                placeholder="例如：後端工程師"
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <Choices
              label="目前狀態"
              items={options(catalog.specialTitles)}
              selected={[draft.title]}
              onToggle={(v) => update({ title: v })}
            />
          </section>
          <Choices
            label="正職年資（選填）"
            items={catalog.experience.filter(
              (o) =>
                o.value !== 'zero_to_two' || draft.experience === 'zero_to_two',
            )}
            selected={draft.experience ? [draft.experience] : []}
            onToggle={(v) => update({ experience: v })}
            onClear={() => update({ experience: '' })}
          />
          <label>
            目前城市（選填）
            <select
              value={draft.city}
              onChange={(e) => update({ city: e.target.value })}
            >
              <option value="">尚未填寫</option>
              {[
                ...new Set([
                  ...catalog.cities,
                  '海外／其他',
                  ...(draft.city ? [draft.city] : []),
                ]),
              ].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
      </section>
      <section
        id="preference-direction"
        className="career-pref-section"
        aria-labelledby="preference-direction-title"
      >
        <h2 id="preference-direction-title" tabIndex={-1}>
          求職方向
        </h2>
        <div className="career-pref-fields">
          {listField(
            'roles',
            '想找什麼工作？（必填，最多 5 項）',
            catalog.roles,
          )}
          {listField('cities', '想在哪裡工作？（必填，最多 5 項）', [
            '台北市',
            '新北市',
            '新竹市',
            '台中市',
            '高雄市',
            '不限地點',
          ])}
          <Choices
            label="找正職還是實習？（必填，可複選）"
            items={
              catalog.questions.find((q) => q.key === 'job_types')!.options
            }
            selected={jobTypes}
            onToggle={(v) =>
              changeAnswer('job_types', toggleAnswer(jobTypes, v))
            }
          />
        </div>
      </section>
      <section
        id="preference-skills"
        className="career-pref-section"
        aria-labelledby="preference-skills-title"
      >
        <h2 id="preference-skills-title" tabIndex={-1}>
          技能與偏好
        </h2>
        <div className="career-pref-fields">
          <section className="career-pref-skills">
            <Choices
              label="核心技能（選填，最多 20 項）"
              items={options(draft.skills)}
              selected={draft.skills}
              onToggle={(v) => toggleList('skills', v)}
            />
            <small>已選 {draft.skills.length}/20</small>
            {!query.trim() && !draft.roles.length && (
              <p>先選擇理想職務，即會顯示相關技能</p>
            )}
            <Choices
              label={query.trim() ? '搜尋結果' : '建議技能'}
              items={options(suggested)}
              selected={[]}
              onToggle={(v) => toggleList('skills', v)}
            />
            <input
              aria-label="搜尋技能"
              placeholder="搜尋技能"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.trim() && !suggested.length && (
              <small>找不到技能，可新增自訂項目</small>
            )}
            <div className="career-pref-tools">
              <button
                type="button"
                className="career-text-link"
                aria-expanded={browse}
                onClick={() => setBrowse(!browse)}
              >
                {browse ? '收合全部技能' : '瀏覽全部技能'}
              </button>
              <AddValue label="新增自訂技能" onAdd={(v) => add('skills', v)} />
            </div>
            {browse && !query.trim() && (
              <div className="career-pref-catalog">
                {catalog.skillCategories.map((c) => (
                  <details key={c.label}>
                    <summary>{c.label}</summary>
                    <Choices
                      label={c.label}
                      items={options(c.skills)}
                      selected={draft.skills}
                      onToggle={(v) => toggleList('skills', v)}
                    />
                  </details>
                ))}
              </div>
            )}
          </section>
          {listField(
            'industries',
            '偏好產業（選填，最多 5 項）',
            catalog.industries,
          )}
          <Choices
            label="工作模式偏好（選填）"
            items={catalog.workModes}
            selected={draft.workMode ? [draft.workMode] : []}
            onToggle={(v) => update({ workMode: v })}
            onClear={() => update({ workMode: '' })}
          />
        </div>
      </section>
      <section
        id="preference-experience"
        className="career-pref-section"
        aria-labelledby="preference-experience-title"
      >
        <h2 id="preference-experience-title" tabIndex={-1}>
          學歷與經驗
        </h2>
        <div className="career-pref-fields">
          {question('highest_education')}
          {question('student_status')}
          {draft.search.student_status === 'studying' && (
            <>
              {question('studying_degree')}
              {question('graduation_month')}
            </>
          )}
          {question('education_fields')}
          {jobTypes.includes('full_time') && question('full_time_start')}
          {jobTypes.includes('internship') &&
            [
              'internship_start',
              'internship_days',
              'internship_months',
              'internship_period',
            ].map(question)}
          {question('related_internship')}
          {question('related_projects')}
          {question('career_change')}
          {draft.search.career_change === 'yes' && (
            <>
              {question('related_experience')}
              {question('entry_level')}
            </>
          )}
        </div>
      </section>
      <section
        id="preference-conditions"
        className="career-pref-section"
        aria-labelledby="preference-conditions-title"
      >
        <h2 id="preference-conditions-title" tabIndex={-1}>
          其他工作條件
        </h2>
        <div className="career-pref-fields">
          {question('english_abilities')}
          {question('relocation')}
          {!draft.cities.includes('不限地點') && question('city_requirement')}
          {draft.workMode &&
            draft.workMode !== 'any' &&
            question('work_mode_requirement')}
          {question('shifts')}
          {question('nights')}
          {question('travel')}
          {question('career_track')}
        </div>
      </section>
    </div>
  );
}
