import WebAppAnalytics from '@/components/web-app-analytics';

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <WebAppAnalytics />
    </>
  );
}
