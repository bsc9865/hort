import type { DashboardColor } from '@hort/shared';

// Same classes as the web app (apps/web/src/lib/palette.ts); literal names for Tailwind.
export const PALETTE_BG: Record<DashboardColor, string> = {
  slate: 'bg-palette-slate',
  red: 'bg-palette-red',
  orange: 'bg-palette-orange',
  amber: 'bg-palette-amber',
  green: 'bg-palette-green',
  teal: 'bg-palette-teal',
  blue: 'bg-palette-blue',
  indigo: 'bg-palette-indigo',
  purple: 'bg-palette-purple',
  pink: 'bg-palette-pink',
};

export const PALETTE_BORDER_TOP: Record<DashboardColor, string> = {
  slate: 'border-t-palette-slate',
  red: 'border-t-palette-red',
  orange: 'border-t-palette-orange',
  amber: 'border-t-palette-amber',
  green: 'border-t-palette-green',
  teal: 'border-t-palette-teal',
  blue: 'border-t-palette-blue',
  indigo: 'border-t-palette-indigo',
  purple: 'border-t-palette-purple',
  pink: 'border-t-palette-pink',
};

/** Grid column classes per tab column count (from md: two columns, from lg: the full count). */
export const GRID_COLUMNS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-5',
  6: 'grid-cols-1 md:grid-cols-3 lg:grid-cols-6',
};
