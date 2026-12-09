'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { client } from '../lib/career/api';
import {
  identifyWebUser,
  trackWeb,
  finishWebSignIn,
} from '../lib/analytics/client';
let lastPage = '';
let opened = false;
export default function WebAppAnalytics() {
  const pathname = usePathname();
  useEffect(() => {
    if (!/^\/(app|login|resume)\/?$/.test(pathname)) return;
    const { data } = client().auth.onAuthStateChange((event, session) => {
      identifyWebUser(session?.user.id ?? null);
      if (session?.user) finishWebSignIn(true);
      if (event === 'SIGNED_OUT') trackWeb('signed_out');
      if (!opened) {
        trackWeb('app_opened', { launch_type: 'cold' });
        opened = true;
      }
      if (lastPage !== pathname) {
        trackWeb('$pageview', { screen: pathname.split('/')[1] });
        lastPage = pathname;
      }
    });
    return () => data.subscription.unsubscribe();
  }, [pathname]);
  return null;
}
