export type Company = { id: string; name: string; jobCount: number };
export type Job = {
  id: string;
  company: string;
  companyName: string;
  title: string;
  location: string;
  mode: string;
  skills: string[];
  description: string;
  minimum: string[];
  preferred: string[];
  responsibilities: string[];
  url: string;
  date: string;
  reasons: string[];
  feedback?: {
    request_id: string;
    section: string;
    rank: number;
    score: number | null;
    algorithm_version: string;
  };
};
export const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((s): s is string => typeof s === 'string')
    : [];
export function safeUrl(value: unknown): string {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}
// Longer and district-specific names must come before their parent cities.
// Keep in sync with Mobile/lib/ui/core/formatters/job_location_formatter.dart.
const taiwanAreaNames: [string, string][] = [
  ['new taipei', '新北市'],
  ['banqiao', '新北市'],
  ['chungho', '新北市'],
  ['zhonghe', '新北市'],
  ['linkou', '新北市'],
  ['taipei county', '新北市'],
  ['neihu', '台北市'],
  ['songshan', '台北市'],
  ['hsin yi', '台北市'],
  ['xinyi', '台北市'],
  ['taipei', '台北市'],
  ['taichung', '台中市'],
  ['hsinchu county', '新竹縣'],
  ['hukou', '新竹縣'],
  ['jubei', '新竹縣'],
  ['zhubei', '新竹縣'],
  ['hsinshu', '新竹市'],
  ['hsinchu', '新竹市'],
  ['guany-in', '桃園市'],
  ['guanyin', '桃園市'],
  ['longtan', '桃園市'],
  ['bade', '桃園市'],
  ['taoyuan', '桃園市'],
  ['tainan', '台南市'],
  ['kaosiung', '高雄市'],
  ['kaohsiung', '高雄市'],
  ['changhua', '彰化縣'],
  ['miaoli', '苗栗縣'],
  ['chiayi county', '嘉義縣'],
  ['chiayi', '嘉義市'],
  ['keelung', '基隆市'],
  ['pingtung', '屏東縣'],
  ['yunlin', '雲林縣'],
  ['nantou', '南投縣'],
  ['yilan', '宜蘭縣'],
  ['hualien', '花蓮縣'],
  ['taitung', '台東縣'],
  ['penghu', '澎湖縣'],
  ['kinmen', '金門縣'],
  ['lienchiang', '連江縣'],
];
export type JobLocation = {
  raw?: string;
  city?: string;
  region?: string;
  country_code?: string;
};
export function formatLocation(location: JobLocation): string {
  const raw = (location.raw || location.city || '').trim();
  const searchable = [location.city, location.region, raw]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const isTaiwan =
    location.country_code?.toUpperCase() === 'TW' ||
    searchable.includes('taiwan') ||
    searchable.includes('twn');
  if (!isTaiwan) return raw;
  if (
    searchable.includes('home / mobile') ||
    searchable.includes('home/mobile') ||
    searchable.includes('remote')
  )
    return '遠端';
  return taiwanAreaNames.find(([key]) => searchable.includes(key))?.[1] ?? '全台';
}
export type JobRow = {
  id: string;
  company_id: string;
  company_name: string;
  work_mode?: string;
  job_type?: string;
  last_seen_at?: string;
  payload?: {
    title?: string;
    locations?: JobLocation[];
    work_mode?: string;
    experience_level?: string;
    description?: string;
    qualifications?: { minimum?: string[]; preferred?: string[] };
    responsibilities?: string[];
    source?: { source_url?: string };
    last_seen_at?: string;
  };
};
export function mapJob(row: JobRow): Job {
  const p = row.payload ?? {};
  return {
    id: row.id,
    company: row.company_id,
    companyName: row.company_name,
    title: p.title || '未提供職稱',
    location: Array.isArray(p.locations)
      ? [...new Set(p.locations.map(formatLocation).filter(Boolean))].join(' / ')
      : '未註明',
    mode:
      (
        { remote: '遠端', hybrid: '混合辦公', onsite: '辦公室' } as Record<
          string,
          string
        >
      )[row.work_mode ?? p.work_mode ?? 'unknown'] || '未註明',
    skills: [
      row.job_type === 'internship'
        ? '實習'
        : row.job_type === 'regular'
          ? '正職'
          : '',
      p.experience_level === 'entry' ? '初階' : '',
    ].filter(Boolean),
    description: typeof p.description === 'string' ? p.description : '',
    minimum: strings(p.qualifications?.minimum),
    preferred: strings(p.qualifications?.preferred),
    responsibilities: strings(p.responsibilities),
    url: safeUrl(p.source?.source_url),
    date: row.last_seen_at ?? p.last_seen_at ?? '',
    reasons: [],
  };
}
