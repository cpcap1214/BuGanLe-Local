import type { Metadata } from 'next';
import ResumeStudio from '../../components/resume/resume-studio';
import { ResumeDisabled } from '../../components/resume/resume-disabled';
export const metadata: Metadata = {
  title: '職缺專屬履歷｜不幹了',
  robots: { index: false, follow: false },
};
export default function Page() {
  // Inlined by vite.config.ts: RESUME_ENABLED=1 builds or RESUME_PREVIEW=1 dev.
  // Without it the route never loads the workspace or calls the resume API.
  return process.env.NEXT_PUBLIC_RESUME_ENABLED === '1' ? (
    <ResumeStudio />
  ) : (
    <ResumeDisabled />
  );
}
