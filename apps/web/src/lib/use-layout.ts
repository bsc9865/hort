import { useState } from 'react';
import type { Layout } from '../components/BookmarkList.js';

const KEY = 'hort.libraryLayout';
const LAYOUTS: readonly Layout[] = ['compact', 'list', 'cards', 'moodboard'];

const keyOf = (scope: string | undefined) => (scope ? `${KEY}.${scope}` : KEY);

function stored(key: string): Layout | null {
  try {
    const value = localStorage.getItem(key);
    return LAYOUTS.find((layout) => layout === value) ?? null;
  } catch {
    // Storage may be blocked (private mode, policies): fall back to the default.
    return null;
  }
}

/**
 * The library layout (compact, list, cards or moodboard), remembered per browser – and per
 * collection: a collection with its own choice keeps it, others follow the general one
 * (compact by default, ADR 0091).
 */
export function useLibraryLayout(scope?: string): [Layout, (layout: Layout) => void] {
  const read = () => (scope ? stored(keyOf(scope)) : null) ?? stored(KEY) ?? 'compact';
  const [state, setState] = useState(() => ({ scope, layout: read() }));
  // Another collection: its own (or the general) layout.
  if (state.scope !== scope) setState({ scope, layout: read() });
  const update = (next: Layout) => {
    setState({ scope, layout: next });
    try {
      localStorage.setItem(keyOf(scope), next);
    } catch {
      // Not remembered when storage is blocked; the choice still applies to this page.
    }
  };
  return [state.scope === scope ? state.layout : read(), update];
}
