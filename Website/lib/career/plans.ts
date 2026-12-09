/* Plan names, prices and perks shared by the web app's plans page and the homepage. Purchases happen in the App. */

export type Billing = 'month' | 'quarter' | 'year';
export type Plan = 'free' | 'pro' | 'ultra';
export type Prices = Record<Billing, number>;

export const BILLING: { id: Billing; label: string; unit: string; months: number }[] = [
  { id: 'month', label: '月繳', unit: '月', months: 1 },
  { id: 'quarter', label: '季繳', unit: '季', months: 3 },
  { id: 'year', label: '年繳', unit: '年', months: 12 },
];
export const PRO_PRICES: Prices = { month: 150, quarter: 350, year: 990 };
export const ULTRA_PRICES: Prices = { month: 390, quarter: 890, year: 2990 };

export const PLANS: { id: Plan; name: string; fit: string; prices: Prices | null; perks: string[] }[] = [
  {
    id: 'free',
    name: '免費版',
    fit: '先看看有哪些職缺',
    prices: null,
    perks: ['瀏覽、搜尋、收藏官方職缺', '推薦職缺最多 5 筆', '技能符合分析摘要', 'AI 履歷試用：整份改寫 1 次、單行改寫 5 次'],
  },
  {
    id: 'pro',
    name: 'Pro',
    fit: '認真找下一份工作',
    prices: PRO_PRICES,
    perks: ['完整推薦職缺', '完整技能符合分析', '追蹤公司的新職缺', '每月 30 次整份改寫、100 次單行改寫'],
  },
  {
    id: 'ultra',
    name: 'Ultra',
    fit: '一次投很多職缺',
    prices: ULTRA_PRICES,
    perks: ['包含 Pro 全部功能', '每月 100 次整份改寫／適配度檢查', '每月 500 次單行改寫', '夠用一次批量生成多份客製履歷'],
  },
];
