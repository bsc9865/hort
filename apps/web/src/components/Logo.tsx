/** The Hort mark (docs/DESIGN.md): a petrol tile with a white "H" and an amber centre. */
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="10" fill="var(--accent)" />
      <path
        d="M9 22V10M23 22V10M9 16h14"
        stroke="var(--accent-fg)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="16" cy="16" r="2.6" fill="var(--amber)" />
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
