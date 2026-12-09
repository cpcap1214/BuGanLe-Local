import { blankDocument, type ResumeDocument } from './types';
export function demoDocument(): ResumeDocument {
  const d = blankDocument();
  d.demo = true;
  d.title = 'Northstar · Software Engineering Intern';
  d.job = {
    id: 'fictional-northstar',
    company: 'Northstar Labs（示範公司）',
    title: 'Software Engineering Intern',
    url: '',
    description:
      'Fictional job for preview only. Build and maintain backend APIs using Python and SQL. Collaborate with product and engineering teams. Write automated tests and document technical decisions. Experience with PostgreSQL, REST APIs, and Git is preferred. Currently pursuing a degree in Computer Science or a related field.',
  };
  d.base = {
    name: 'Alex Chen',
    email: 'alex.chen@example.com',
    location: 'Taipei, Taiwan',
    phone: '',
    website: 'https://example.com',
    summary: '',
    skills: 'Python, TypeScript, SQL, PostgreSQL, React, Git',
    entries: [
      {
        id: 'project-1',
        section: 'Projects',
        title: 'Campus Opportunities',
        organization: 'Personal project',
        date: 'Feb 2026 – Present',
        location: '',
        included: true,
        bullets: [
          {
            id: 'p1',
            text: 'Built a job board with Python and PostgreSQL. Created REST endpoints for searching and saving jobs.',
            source:
              'Built a job board with Python and PostgreSQL. Created REST endpoints for searching and saving jobs.',
            reason: '',
            requirement: '',
          },
          {
            id: 'p2',
            text: 'Wrote automated tests for the API and documented the database schema.',
            source:
              'Wrote automated tests for the API and documented the database schema.',
            reason: '',
            requirement: '',
          },
        ],
      },
      {
        id: 'work-1',
        section: 'Experience',
        title: 'Software Development Intern',
        organization: 'Sample Studio',
        date: 'Jul 2025 – Sep 2025',
        location: 'Taipei, Taiwan',
        included: true,
        bullets: [
          {
            id: 'w1',
            text: 'Worked with designers to implement a React dashboard for an internal tool.',
            source:
              'Worked with designers to implement a React dashboard for an internal tool.',
            reason: '',
            requirement: '',
          },
          {
            id: 'w2',
            text: 'Used Git pull requests to review changes with the engineering team.',
            source:
              'Used Git pull requests to review changes with the engineering team.',
            reason: '',
            requirement: '',
          },
        ],
      },
      {
        id: 'edu-1',
        section: 'Education',
        title: 'B.S. in Computer Science — in progress',
        organization: 'Example University',
        date: 'Sep 2023 – Expected Jun 2027',
        location: 'Taiwan',
        included: true,
        bullets: [
          {
            id: 'e1',
            text: 'Relevant coursework: Data Structures, Database Systems, Computer Networks.',
            source:
              'Relevant coursework: Data Structures, Database Systems, Computer Networks.',
            reason: '',
            requirement: '',
          },
        ],
      },
    ],
  };
  d.resume = structuredClone(d.base);
  d.resume.entries[0].bullets[0] = {
    ...d.resume.entries[0].bullets[0],
    text: 'Developed Python REST APIs backed by PostgreSQL to support job search and saved-job workflows.',
    reason:
      '把與職缺直接相關的 Python、PostgreSQL 與 API 實作放在句首，保留原有事實。此為預先編寫的示範。',
    requirement: 'Build and maintain backend APIs using Python and SQL.',
  };
  d.resume.entries[0].bullets[1] = {
    ...d.resume.entries[0].bullets[1],
    text: 'Added automated API tests and documented the database schema.',
    reason:
      '用簡潔動詞呈現測試與文件經驗，沒有新增成果數字。此為預先編寫的示範。',
    requirement: 'Write automated tests and document technical decisions.',
  };
  d.questions = [
    { question: '這個專案的 API 是你獨立完成，還是與其他人合作？', answer: '' },
  ];
  d.notes = [
    '這是虛構人物與職缺的示範，改寫內容預先編寫，PDF 則由 HTML 即時產生。',
  ];
  d.review_assessment = {
    relevance: { score: 21, reason: '示範：Python、SQL 與 API 專案對應職缺需求。' },
    evidence: { score: 16, reason: '示範：有具體工作內容，但缺少可驗證的影響與結果。' },
    clarity: { score: 18, reason: '示範：敘述清楚，部分動詞與句型仍可精簡。' },
    completeness: { score: 23, reason: '示範：聯絡方式、教育、專案與工作經歷齊全。' },
    improvements: ['讓 API 開發與測試經驗更直接對應職缺。', '補充已有證據支持的專案成果，不新增未證實的數字。'],
    generated_at: new Date().toISOString(), job_title: d.job.title, company: d.job.company,
  };
  return d;
}
