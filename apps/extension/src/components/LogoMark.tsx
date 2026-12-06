/** The Hort mark (ADR 0090), as in the web app and the app icons. */
export function LogoMark({ className = 'size-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 ${className}`} aria-hidden="true">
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
