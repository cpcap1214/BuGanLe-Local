'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BriefcaseBusiness, Check, ChevronDown, GraduationCap } from 'lucide-react';
import {
  answerSearch,
  catalog,
  normalizeValue,
  toPreferences,
  type Preferences,
  type Profile,
} from '../../lib/career/preferences';
import './onboarding.css';

const MAX = 5;
const ANYWHERE = '不限地點';
const commonCities = ['台北市', '新北市', '桃園市', '新竹市', '新竹縣', '台中市', '台南市', '高雄市', ANYWHERE];
const jobTypes = [
  { value: 'full_time', label: '正職', note: '全職職缺與 New Grad', Icon: BriefcaseBusiness },
  { value: 'internship', label: '實習', note: '在學或即將畢業', Icon: GraduationCap },
];

/**
 * First-run setup for a signed-in account without the three required answers.
 * It writes the same profile columns as the preferences page and Mobile's quick
 * onboarding; everything optional stays on the preferences page.
 */
export function Onboarding({
  profile,
  busy,
  error,
  onSkip,
  onSubmit,
  onBrand,
}: {
  profile: Profile | null;
  busy: boolean;
  error: string;
  onSkip: () => void;
  onSubmit: (draft: Preferences) => void;
  onBrand: () => void;
}) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(() => toPreferences(profile));
  const [custom, setCustom] = useState('');
  const [hint, setHint] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const types = Array.isArray(draft.search.job_types) ? draft.search.job_types : [];
  const counts = [draft.roles.length, draft.cities.length, types.length];
  const ready = counts[step] > 0;

  useEffect(() => {
    // Move focus to each new question; the first one keeps the page's natural focus.
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step]);

  function toggle(key: 'roles' | 'cities', value: string) {
    setHint('');
    const values = draft[key];
    if (values.includes(value)) {
      setDraft({ ...draft, [key]: values.filter((v) => v !== value) });
      return;
    }
    const base = key === 'cities' ? (value === ANYWHERE ? [] : values.filter((v) => v !== ANYWHERE)) : values;
    if (base.length >= MAX) {
      setHint(`最多選 ${MAX} 項`);
      return;
    }
    setDraft({ ...draft, [key]: [...base, value] });
  }
  function addRole() {
    const value = normalizeValue(custom).slice(0, 40);
    if (!value) return;
    if (!draft.roles.some((r) => r.toLowerCase() === value.toLowerCase())) toggle('roles', value);
    setCustom('');
  }
  function toggleType(value: string) {
    const next = types.includes(value) ? types.filter((t) => t !== value) : [...types, value];
    setDraft({ ...draft, search: answerSearch(draft.search, 'job_types', next) });
  }
  function next() {
    if (!ready || busy) return;
    if (step < 2) {
      setHint('');
      setStep(step + 1);
    } else onSubmit(draft);
  }

  const roleItems = [...new Set([...catalog.roles, ...draft.roles])];
  const cityItems = [...new Set([...commonCities, ...draft.cities])];
  const titles = ['想找什麼工作？', '想在哪裡工作？', '找正職還是實習？'];
  const limits = [`最多 ${MAX} 項`, `最多 ${MAX} 項`, '可複選'];

  return (
    <div className="ob-page">
      <header className="career-header ob-header">
        <button className="career-brand" onClick={onBrand}>
          不幹了
          <span />
        </button>
        <button className="ob-skip" disabled={busy} onClick={onSkip}>
          先逛逛職缺
        </button>
      </header>
      <form
        className="ob-main"
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <div className="ob-column">
          <div className="ob-progress">
            <div className="ob-progress-text">
              <span>第 {step + 1} 步，共 3 步</span>
              <span>{limits[step]}</span>
            </div>
            <div className="ob-progress-bar" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className={i <= step ? 'done' : ''} />
              ))}
            </div>
          </div>
          <div className="ob-step" key={step}>
            <h1 ref={heading} tabIndex={-1}>
              {titles[step]}
            </h1>
            {step === 0 && (
              <>
                <fieldset className="ob-choices" aria-label={titles[0]}>
                  {roleItems.map((role) => (
                    <button
                      type="button"
                      key={role}
                      className="ob-chip"
                      aria-pressed={draft.roles.includes(role)}
                      onClick={() => toggle('roles', role)}
                    >
                      {draft.roles.includes(role) && <Check size={16} aria-hidden="true" />}
                      {role}
                    </button>
                  ))}
                </fieldset>
                <label className="ob-custom">
                  沒有你要的職務？
                  <span>
                    <input
                      value={custom}
                      maxLength={40}
                      placeholder="輸入職務名稱，例如 Firmware Engineer"
                      onChange={(e) => setCustom(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addRole();
                        }
                      }}
                    />
                    <button type="button" className="career-button secondary" disabled={!custom.trim()} onClick={addRole}>
                      加入
                    </button>
                  </span>
                </label>
              </>
            )}
            {step === 1 && (
              <>
                <fieldset className="ob-choices" aria-label={titles[1]}>
                  {cityItems.map((city) => (
                    <button
                      type="button"
                      key={city}
                      className="ob-chip"
                      aria-pressed={draft.cities.includes(city)}
                      onClick={() => toggle('cities', city)}
                    >
                      {draft.cities.includes(city) && <Check size={16} aria-hidden="true" />}
                      {city}
                    </button>
                  ))}
                </fieldset>
                <label className="ob-custom">
                  其他縣市
                  <span className="career-select ob-select">
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) toggle('cities', e.target.value);
                      }}
                    >
                      <option value="">選擇縣市</option>
                      {catalog.cities
                        .filter((c) => !cityItems.includes(c))
                        .map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </span>
                </label>
              </>
            )}
            {step === 2 && (
              <>
                <fieldset className="ob-types" aria-label={titles[2]}>
                  {jobTypes.map(({ value, label, note, Icon }) => (
                    <button
                      type="button"
                      key={value}
                      className="ob-type"
                      aria-pressed={types.includes(value)}
                      onClick={() => toggleType(value)}
                    >
                      <span className="ob-type-top">
                        <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
                        <span className="ob-check" aria-hidden="true">
                          {types.includes(value) && <Check size={14} strokeWidth={3} />}
                        </span>
                      </span>
                      <strong>{label}</strong>
                      <span>{note}</span>
                    </button>
                  ))}
                </fieldset>
                <dl className="ob-summary">
                  <div>
                    <dt>職務</dt>
                    <dd>{draft.roles.join('、')}</dd>
                    <button type="button" className="career-text-link" onClick={() => setStep(0)}>
                      修改
                    </button>
                  </div>
                  <div>
                    <dt>地點</dt>
                    <dd>{draft.cities.join('、')}</dd>
                    <button type="button" className="career-text-link" onClick={() => setStep(1)}>
                      修改
                    </button>
                  </div>
                </dl>
              </>
            )}
          </div>
        </div>
        <footer className="ob-footer">
          <div className="ob-column ob-footer-row">
            {step > 0 ? (
              <button type="button" className="career-button secondary" disabled={busy} onClick={() => setStep(step - 1)}>
                上一步
              </button>
            ) : (
              <span className="ob-count">{draft.roles.length ? `已選 ${draft.roles.length} 項` : ''}</span>
            )}
            <output className="ob-hint" role={error ? 'alert' : undefined}>
              {error || hint}
            </output>
            <button type="submit" className="career-button" disabled={!ready || busy}>
              {busy ? '儲存中…' : step < 2 ? '下一步' : '看我的推薦職缺'}
              {!busy && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}

/** The three answers recommendations need, matching profileUpdate's required set. */
export function needsOnboarding(profile: Profile | null) {
  const types = profile?.job_search?.job_types;
  return !profile || !profile.target_roles.length || !profile.preferred_cities.length || !Array.isArray(types) || !types.length;
}
