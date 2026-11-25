import { useState } from 'react';
import type { Layout } from '../components/BookmarkList.js';

const KEY = 'hort.libraryLayout';

function read(): Layout {
  try {
    return localStorage.getItem(KEY) === 'cards' ? 'cards' : 'list';
  } catch {
    // Storage may be blocked (private mode, policies): fall back to the default.
    return 'list';
  }
}

/** The library layout (list or cards), remembered per browser. */
export function useLibraryLayout(): [Layout, (layout: Layout) => void] {
  const [layout, setLayout] = useState<Layout>(read);
  const update = (next: Layout) => {
    setLayout(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Not remembered when storage is blocked; the choice still applies to this page.
    }
  };
  return [layout, update];
}
