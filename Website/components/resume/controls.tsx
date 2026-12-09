'use client';
import type { ComponentProps } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { NativeSelect } from '../ui/native-select';
import { Checkbox } from '../ui/checkbox';

// Keep resume-specific styling local; the shared UI library remains unchanged.
export function ResumeButton({
  className = '',
  ...props
}: Omit<ComponentProps<typeof Button>, 'className'> & { className?: string }) {
  const primary = /\b(rs-primary|primary)\b/.test(className);
  const danger = className.includes('rs-danger');
  const outline = /\b(rs-secondary|ws-btn|rs-add-entry)\b/.test(className);
  return (
    <Button
      variant={
        primary
          ? 'default'
          : danger
            ? 'destructive'
            : outline
              ? 'outline'
              : 'ghost'
      }
      data-resume-variant={
        primary ? 'primary' : danger ? 'danger' : outline ? 'outline' : 'ghost'
      }
      className={`resume-control ${className}`}
      {...props}
    />
  );
}
export function ResumeInput(props: ComponentProps<typeof Input>) {
  return <Input {...props} />;
}
export function ResumeTextarea(props: ComponentProps<typeof Textarea>) {
  return <Textarea {...props} />;
}
export function ResumeSelect(props: ComponentProps<typeof NativeSelect>) {
  return <NativeSelect {...props} />;
}
export { Checkbox as ResumeCheckbox };
