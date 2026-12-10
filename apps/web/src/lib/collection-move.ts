import type { CollectionSummary } from '@hort/shared';

/** Where a dragged collection lands relative to the row under the pointer. */
export type DropZone = 'before' | 'inside' | 'after';

export interface CollectionPlace {
  parentId: string | null;
  index: number;
}

/** Siblings under `parentId` in their order (the API lists collections in tree order). */
export function siblingsOf(
  collections: CollectionSummary[],
  parentId: string | null,
): CollectionSummary[] {
  return collections.filter((c) => c.parentId === parentId);
}

/** Where a collection is now: its parent and its index among the siblings. */
export function placeOf(collections: CollectionSummary[], id: string): CollectionPlace | null {
  const node = collections.find((c) => c.id === id);
  if (!node) return null;
  return {
    parentId: node.parentId,
    index: siblingsOf(collections, node.parentId).findIndex((c) => c.id === id),
  };
}

/** The collection and everything below it (a collection cannot move into these). */
export function subtreeOf(collections: CollectionSummary[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of collections) {
      if (c.parentId !== null && out.has(c.parentId) && !out.has(c.id)) {
        out.add(c.id);
        grew = true;
      }
    }
  }
  return out;
}

/** The middle half of a row drops inside it; the upper and lower quarters before or after. */
export function zoneAt(pointerY: number, top: number, height: number): DropZone {
  const offset = pointerY - top;
  if (offset < height * 0.25) return 'before';
  if (offset > height * 0.75) return 'after';
  return 'inside';
}

/**
 * The place for dropping `activeId` on `overId` in `zone`; null when that is not possible
 * (onto itself or below itself). Smart lists take no sub-collections: "inside" becomes "after".
 * Indexes count the siblings without the moved collection, as the API expects.
 */
export function dropPlace(
  collections: CollectionSummary[],
  activeId: string,
  overId: string,
  zone: DropZone,
): CollectionPlace | null {
  if (subtreeOf(collections, activeId).has(overId)) return null;
  const over = collections.find((c) => c.id === overId);
  if (!over) return null;
  const effective = zone === 'inside' && over.smartQuery !== null ? 'after' : zone;
  if (effective === 'inside') {
    return {
      parentId: over.id,
      index: siblingsOf(collections, over.id).filter((c) => c.id !== activeId).length,
    };
  }
  const siblings = siblingsOf(collections, over.parentId).filter((c) => c.id !== activeId);
  const at = siblings.findIndex((c) => c.id === overId);
  return { parentId: over.parentId, index: effective === 'before' ? at : at + 1 };
}

/**
 * Alt + arrow keys: up/down among the siblings, right into the previous sibling (at its end),
 * left out of the parent (right after it). Null when there is nowhere to go.
 */
export function keyboardPlace(
  collections: CollectionSummary[],
  id: string,
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): CollectionPlace | null {
  const node = collections.find((c) => c.id === id);
  if (!node) return null;
  const siblings = siblingsOf(collections, node.parentId);
  const index = siblings.findIndex((c) => c.id === id);
  switch (key) {
    case 'ArrowUp':
      return index > 0 ? { parentId: node.parentId, index: index - 1 } : null;
    case 'ArrowDown':
      return index < siblings.length - 1 ? { parentId: node.parentId, index: index + 1 } : null;
    case 'ArrowRight': {
      const previous = siblings[index - 1];
      if (previous?.smartQuery !== null) return null;
      return { parentId: previous.id, index: siblingsOf(collections, previous.id).length };
    }
    case 'ArrowLeft': {
      if (node.parentId === null) return null;
      const parent = collections.find((c) => c.id === node.parentId);
      if (!parent) return null;
      const parentIndex = siblingsOf(collections, parent.parentId).findIndex(
        (c) => c.id === parent.id,
      );
      return { parentId: parent.parentId, index: parentIndex + 1 };
    }
  }
}
