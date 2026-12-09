import WebAppAnalytics from '@/components/web-app-analytics';

export default function ResumeLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <WebAppAnalytics />
    </>
  );
}
