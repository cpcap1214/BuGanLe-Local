'use client';

import { Label } from '../ui/label';
import { ResumeCheckbox, ResumeSelect } from './controls';
import { formatResumeDate, parseResumeDate, resumeMonths, type ResumeDateRange } from '../../lib/resume/date-range';

export function DateRangeField({ value, section, onChange }: {
  value: string;
  section: string;
  onChange: (date: string) => void;
}) {
  const parsed = parseResumeDate(value);
  const range = parsed || parseResumeDate('')!;
  const thisYear = new Date().getFullYear();
  const years = [...new Set([...Array.from({ length: thisYear + 11 - 1950 }, (_, i) => String(thisYear + 10 - i)), range.startYear, range.endYear].filter(Boolean))].sort((a, b) => +b - +a);
  const change = (patch: Partial<ResumeDateRange>) => onChange(formatResumeDate({ ...range, ...patch }));
  const select = (label: string, key: 'startMonth' | 'startYear' | 'endMonth' | 'endYear', month: boolean, disabled = false) => (
    <Label className="rs-field">
      <span>{label}</span>
      <ResumeSelect value={range[key]} disabled={disabled} onChange={(e) => change({ [key]: e.target.value })}>
        <option value="">{month ? '選擇月份' : '選擇年份'}</option>
        {month ? resumeMonths.map((m, i) => <option key={m} value={String(i + 1)}>{i + 1} 月</option>) : years.map((year) => <option key={year} value={year}>{year}</option>)}
      </ResumeSelect>
    </Label>
  );
  return (
    <fieldset className="rs-date-range">
      <legend>日期</legend>
      {!parsed && <p className="rs-date-original">原有日期：{value}。選擇年月後將更新此日期。</p>}
      <div className="rs-form-grid">
        {select('開始月份', 'startMonth', true)}
        {select('開始年份', 'startYear', false)}
        {select('結束月份', 'endMonth', true, range.current)}
        {select('結束年份', 'endYear', false, range.current)}
      </div>
      <Label className="rs-date-option">
        <ResumeCheckbox checked={range.current} onCheckedChange={(checked) => change({ current: !!checked, expected: false })} />
        {section === 'Education' ? '目前仍在學' : section === 'Experience' ? '目前仍在職' : '目前仍在進行'}
      </Label>
      <Label className="rs-date-option">
        <ResumeCheckbox checked={range.expected} onCheckedChange={(checked) => change({ expected: !!checked, current: false })} />
        {section === 'Education' ? '預計畢業（Expected）' : '預計結束（Expected）'}
      </Label>
    </fieldset>
  );
}
