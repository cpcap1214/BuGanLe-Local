import type { Metadata } from 'next';
import Login from './login';
export const metadata: Metadata = {
  title: '登入／註冊｜不幹了',
  robots: { index: false, follow: false },
};
export default function Page() {
  return <Login />;
}
