import { tagKey, type Tag } from '@hort/shared';

export interface TagNode {
  tag: Tag;
  /** "Dev / Rust" – names from the top level down. */
  path: string;
  children: TagNode[];
}

const byName = (a: TagNode, b: TagNode) =>
  a.tag.name.localeCompare(b.tag.name, undefined, { sensitivity: 'base' });

/** Tags as a tree sorted by name; a tag whose parent is missing becomes a top-level tag. */
export function tagTree(tags: Tag[]): TagNode[] {
  const ids = new Set(tags.map((tag) => tag.id));
  const children = new Map<string | null, Tag[]>();
  for (const tag of tags) {
    const parent = tag.parentId && ids.has(tag.parentId) ? tag.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), tag]);
  }
  const seen = new Set<string>();
  const build = (parent: string | null, prefix: string): TagNode[] =>
    (children.get(parent) ?? [])
      .filter((tag) => !seen.has(tag.id) && seen.add(tag.id))
      .map((tag) => {
        const path = prefix ? `${prefix} / ${tag.name}` : tag.name;
        return { tag, path, children: build(tag.id, path) };
      })
      .sort(byName);
  return build(null, '');
}

/**
 * Keeps the tags whose name contains `filter` (case-insensitive), with their ancestors so the
 * place in the tree stays visible. An empty filter keeps everything.
 */
export function filterTree(nodes: TagNode[], filter: string): TagNode[] {
  const wanted = tagKey(filter);
  if (wanted === '') return nodes;
  return nodes.flatMap((node) => {
    const children = filterTree(node.children, filter);
    return tagKey(node.tag.name).includes(wanted) || children.length > 0
      ? [{ ...node, children }]
      : [];
  });
}

/** All nodes, parents before children. */
export function flatten(nodes: TagNode[]): TagNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children)]);
}

/** A tag and everything below it (it cannot be moved there). */
export function subtreeIds(tags: Tag[], id: string): Set<string> {
  const result = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const tag of tags) {
      if (tag.parentId && result.has(tag.parentId) && !result.has(tag.id)) {
        result.add(tag.id);
        grew = true;
      }
    }
  }
  return result;
}
