import WebAppAnalytics from '@/components/web-app-analytics';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <WebAppAnalytics />
    </>
  );
}
