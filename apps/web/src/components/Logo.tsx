/**
 * The Hort mark (ADR 0090): a petrol tile with a white "H" and an amber centre – the same in
 * every theme and accent color, like the app icons (scripts/brand-icons.mjs).
 */
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="10" fill="#0e7c6b" />
      <path
        d="M9.5 22V10M22.5 22V10M9.5 16h13"
        stroke="#ffffff"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <circle cx="16" cy="16" r="2.8" fill="#f2b33d" />
    </svg>
  );
}

/** Mark and the lower-case word "hort" in the display face. */
export function Logo({ label }: { label: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span
        aria-hidden="true"
        className="font-display text-[1.375rem] leading-none font-bold tracking-[-0.02em]"
      >
        hort
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
