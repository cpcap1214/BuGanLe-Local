export const resumeReturnKey = 'resume-auth-return';
export function safeResumeReturn(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, 'https://www.buganle.com');
    return url.origin === 'https://www.buganle.com' && url.pathname === '/resume'
      ? url.pathname + url.search : null;
  } catch { return null; }
}
