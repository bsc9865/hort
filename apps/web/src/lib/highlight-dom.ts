/** DOM helpers to show highlights in the reader view's article (ADR 0035). */

function textNodes(container: Node): Text[] {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}

/** The article's plain text: what offsets in selectors refer to. */
export function plainText(container: Node): string {
  return textNodes(container)
    .map((node) => node.data)
    .join('');
}

/** Character offsets of a DOM range inside the container, or null if it lies outside. */
export function rangeOffsets(container: Node, range: Range): { start: number; end: number } | null {
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
    return null;
  }
  const offsetOf = (node: Node, offset: number) => {
    const before = document.createRange();
    before.selectNodeContents(container);
    before.setEnd(node, offset);
    return before.toString().length;
  };
  const start = offsetOf(range.startContainer, range.startOffset);
  const end = offsetOf(range.endContainer, range.endOffset);
  return end > start ? { start, end } : null;
}

/**
 * Wraps the characters [start, end) in <mark> elements (one per text node they span), tagged
 * with the highlight's id and color. Whitespace-only pieces between blocks stay unmarked.
 */
export function wrapRange(
  container: Node,
  start: number,
  end: number,
  attributes: { id: string; color: string; label: string },
): void {
  let offset = 0;
  for (const node of textNodes(container)) {
    const nodeStart = offset;
    const nodeEnd = offset + node.data.length;
    offset = nodeEnd;
    if (nodeEnd <= start || nodeStart >= end) continue;
    let target = node;
    const from = Math.max(start, nodeStart) - nodeStart;
    const to = Math.min(end, nodeEnd) - nodeStart;
    if (from > 0) target = target.splitText(from);
    if (to - from < target.data.length) target.splitText(to - from);
    if (target.data.trim() === '') continue;
    const mark = document.createElement('mark');
    mark.dataset.highlight = attributes.id;
    mark.dataset.color = attributes.color;
    mark.title = attributes.label;
    target.replaceWith(mark);
    mark.append(target);
  }
}
