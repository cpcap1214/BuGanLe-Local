import type { Metadata } from 'next';
import AgentLanding from '../../components/agent/agent-landing';

export const metadata: Metadata = {
  title: '不幹了｜AI 代投：右滑職缺，AI 幫你投遞',
  description:
    '像滑交友軟體一樣看職缺：左滑略過，右滑交給 AI agent 調整履歷、填寫申請表並送出。加入候補名單，搶先使用。',
  alternates: { canonical: 'https://www.buganle.com/agent/' },
  openGraph: {
    title: '不幹了｜右滑一下，AI 幫你投',
    description: '左滑略過，右滑交給 AI agent 投遞。加入候補名單，搶先使用。',
    url: 'https://www.buganle.com/agent/',
    siteName: '不幹了',
    images: [{ url: '/brand/app-icon.png', alt: '不幹了 App Logo' }],
    locale: 'zh_TW',
    type: 'website',
  },
};

export default function Page() {
  return <AgentLanding />;
}
