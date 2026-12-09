'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const MEASUREMENT_ID = 'G-D7YB8DZWSJ';
let initialized = false;
let lastPage = '';

declare global {
  interface Window {
    dataLayer?: IArguments[];
    gtag?: (...args: unknown[]) => void;
  }
}

// Strip query strings and fragments, including OAuth credentials and search text.
function cleanUrl(value: string) {
  try { const url = new URL(value); return `${url.origin}${url.pathname}`; }
  catch { return ''; }
}

export default function GoogleAnalytics() {
  const pathname = usePathname();
  useEffect(() => {
    if (!['www.buganle.com', 'buganle.com'].includes(window.location.hostname)) return;
    const pageLocation = cleanUrl(window.location.href);
    const pageReferrer = cleanUrl(document.referrer);
    if (!initialized) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function (..._args: unknown[]) { window.dataLayer!.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', MEASUREMENT_ID, {
        send_page_view: false,
        page_location: pageLocation,
        page_referrer: pageReferrer,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      const script = document.createElement('script');
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
      document.head.appendChild(script);
      initialized = true;
    }
    if (lastPage !== pageLocation) {
      window.gtag?.('set', { page_location: pageLocation, page_referrer: pageReferrer });
      window.gtag?.('event', 'page_view', { page_location: pageLocation, page_title: document.title });
      lastPage = pageLocation;
    }
    function trackDownload(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link) return;
      const url = new URL(link.href, window.location.origin);
      const platform = url.hostname === 'apps.apple.com' && url.pathname.includes('id6808796981')
        ? 'ios'
        : url.origin === window.location.origin && /^\/android-testing\/?$/.test(url.pathname) ? 'android' : null;
      if (!platform) return;
      window.gtag?.('event', 'app_download_click', {
        app_platform: platform,
        placement: link.closest('.intern-app-callout') ? 'internship_callout' : 'website',
        page_location: cleanUrl(window.location.href),
        transport_type: 'beacon',
      });
    }
    document.addEventListener('click', trackDownload);
    return () => document.removeEventListener('click', trackDownload);
  }, [pathname]);
  return null;
}
