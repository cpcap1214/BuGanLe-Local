export const resumeMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export type ResumeDateRange = {
  startMonth: string; startYear: string; endMonth: string; endYear: string;
  current: boolean; expected: boolean;
};
const emptyRange = (): ResumeDateRange => ({ startMonth: '', startYear: '', endMonth: '', endYear: '', current: false, expected: false });

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const expectedPattern = /expected(?:\s+graduation)?|預計(?:畢業|結束)?/gi;
const isCurrent = (text: string) => /^(present|current|now|ongoing|至今|迄今|現在|目前)$/i.test(text.trim());
function cleanPart(value: string) {
  return value.replace(expectedPattern, '').replace(/[()（）]/g, '').trim();
}
function parsePart(value: string) {
  const text = cleanPart(value);
  if (!text) return { month: '', year: '' };
  const numeric = text.match(/^(\d{4})(?:\s*[./年-]\s*(\d{1,2})\s*月?)?年?$/);
  const reversed = text.match(/^(\d{1,2})[/.](\d{4})$/);
  if (numeric || reversed) {
    const year = numeric ? numeric[1] : reversed![2];
    const month = numeric ? numeric[2] : reversed![1];
    return !month || (+month >= 1 && +month <= 12) ? { year, month: month ? String(+month) : '' } : null;
  }
  const english = text.match(/^([a-z]+)\.?(?:\s+(\d{4}))?$/i);
  const month = english ? monthNames.findIndex((name, i) => [name.toLowerCase(), resumeMonths[i].toLowerCase(), ...(i === 8 ? ['sept'] : [])].includes(english[1].toLowerCase())) : -1;
  return month >= 0 ? { month: String(month + 1), year: english?.[2] || '' } : null;
}

export function parseResumeDate(value: string): ResumeDateRange | null {
  const text = value.normalize('NFKC').trim();
  if (!text) return emptyRange();
  const makeRange = (left: string, right = ''): ResumeDateRange | null => {
    const start = parsePart(left);
    const current = isCurrent(right);
    const end = parsePart(current ? '' : right);
    if (!start || !end) return null;
    return { startMonth: start.month, startYear: start.year, endMonth: end.month, endYear: end.year,
      current, expected: /expected|預計/i.test(right) };
  };
  // Try a single date first so ISO year-month hyphens are not mistaken for a range.
  if (isCurrent(text)) return { ...emptyRange(), current: true };
  const single = makeRange(text);
  if (single) return /expected|預計/i.test(text)
    ? { ...emptyRange(), endMonth: single.startMonth, endYear: single.startYear, expected: true }
    : single;
  // Validate both sides of each possible separator; keep 至今 intact as an endpoint.
  for (const match of text.matchAll(/[–—~～-]|至(?!今)|到|\bto\b/gi)) {
    const range = makeRange(text.slice(0, match.index).trim(), text.slice(match.index! + match[0].length).trim());
    if (range) return range;
  }
  const ongoing = text.match(/^(.*?)\s*(至今|迄今)$/);
  return ongoing ? makeRange(ongoing[1], ongoing[2]) : null;
}

export function formatResumeDate(range: ResumeDateRange) {
  const part = (month: string, year: string) => [month ? resumeMonths[+month - 1] : '', year].filter(Boolean).join(' ');
  const start = part(range.startMonth, range.startYear);
  const end = range.current ? 'Present' : [range.expected ? 'Expected' : '', part(range.endMonth, range.endYear)].filter(Boolean).join(' ');
  return end ? `${start} – ${end}` : start;
}
