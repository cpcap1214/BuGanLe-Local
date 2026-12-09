'use client';

import { MessageSquare } from 'lucide-react';
import { usePathname } from 'next/navigation';
import './feedback-button.css';

export default function FeedbackButton() {
  const pathname = usePathname();
  if (!/^\/(app|resume)\/?$/.test(pathname)) return null;

  return (
    <a
      className="feedback-fab"
      href={`mailto:admin@buganle.com?subject=${encodeURIComponent('不幹了｜意見回饋')}`}
      title="寄送意見至 admin@buganle.com"
    >
      <MessageSquare size={18} aria-hidden="true" />
      <span>意見回饋</span>
    </a>
  );
}
