const names: Record<string, [string, string]> = {
  'Applied Materials': ['Applied Materials', '台灣應用材料'],
  'ASM International': ['ASM International', '台灣先藝科技'],
  BlackRock: ['BlackRock', '貝萊德'],
  'Boston Consulting Group': ['Boston Consulting Group', '波士頓顧問公司'],
  Citi: ['Citi', '花旗'],
  'DBS Bank': ['DBS Bank', '星展銀行'],
  Deloitte: ['Deloitte', '勤業眾信'],
  Dell: ['Dell', '戴爾'],
  'EY 安永': ['EY', '安永'],
  'Goldman Sachs': ['Goldman Sachs', '高盛'],
  Google: ['Google', '谷歌'],
  'HSBC 滙豐': ['HSBC', '滙豐'],
  HSBC: ['HSBC', '滙豐'],
  IBM: ['IBM', '台灣國際商業機器'],
  'MediaTek 聯發科': ['MediaTek', '聯發科'],
  Micron: ['Micron', '美光'],
  NVIDIA: ['NVIDIA', '輝達'],
  NXP: ['NXP', '恩智浦'],
  'P&G': ['P&G', '寶僑'],
  'PSMC 力積電': ['PSMC', '力積電'],
  '國泰人壽': ['Cathay Life', '國泰人壽'],
  '綠藤生機': ['Greenvines', '綠藤生機'],
  '長榮航空': ['EVA Air', '長榮航空'],
  'UMC 聯電': ['UMC', '聯華電子'],
  'Texas Instruments': ['Texas Instruments', '德州儀器'],
  Uber: ['Uber', '優步'],
};

export function companyNames(company: string): [string, string] {
  return names[company] || [company, ''];
}
