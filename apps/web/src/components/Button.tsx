import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'dark' | 'secondary' | 'ghost';

/** Buttons of docs/DESIGN.md: 44 px high, 12 px rounding. */
const styles: Record<Variant, string> = {
  primary: 'bg-accent text-accent-fg hover:brightness-95',
  dark: 'bg-fg text-bg hover:brightness-110',
  secondary: 'border border-border bg-surface text-fg-secondary hover:bg-surface-muted',
  ghost: 'text-fg-secondary hover:bg-surface-muted',
};

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${styles[variant]} ${className}`}
      {...props}
    />
  );
}
