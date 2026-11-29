import { browser } from 'wxt/browser';
import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import {
  selectionContext,
  type HighlightMessage,
  type HighlightReply,
} from '../lib/page-highlight.js';

/**
 * Highlighting on the live page (ADR 0071), injected only when the person clicks "Highlight
 * on this page" in the popup. Selected text gets a small "Highlight in Hort" button; saved
 * highlights of the page are marked. Nothing runs on pages the person did not choose.
 */
export default defineUnlistedScript(() => {
  const marker = '__hortHighlighter';
  const scope = globalThis as unknown as Record<string, boolean>;
  if (scope[marker]) return;
  scope[marker] = true;

  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;z-index:2147483647;display:none';
  const shadow = host.attachShadow({ mode: 'open' });
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = browser.i18n.getUILanguage().startsWith('de')
    ? 'In Hort markieren'
    : 'Highlight in Hort';
  button.style.cssText =
    'font:600 13px system-ui,sans-serif;padding:6px 10px;border-radius:6px;border:0;background:#1c1917;color:#fff;cursor:pointer;box-shadow:0 2px 8px rgb(0 0 0 / .3)';
  shadow.append(button);
  document.body.append(host);

  const mark = (range: Range) => {
    try {
      const wrap = document.createElement('mark');
      wrap.style.cssText = 'background:#fde68a;color:inherit';
      range.surroundContents(wrap);
    } catch {
      // Spans several elements: saved, just not drawn here.
    }
  };

  /** Marks the first occurrence of each saved text (within one text node). */
  const markSaved = (texts: string[]) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const pending = new Set(texts.filter((t) => t.trim() !== ''));
    for (let node = walker.nextNode(); node && pending.size > 0; node = walker.nextNode()) {
      const value = node.nodeValue ?? '';
      for (const text of pending) {
        const index = value.indexOf(text);
        if (index === -1) continue;
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + text.length);
        mark(range);
        pending.delete(text);
        break;
      }
    }
  };

  void browser.runtime
    .sendMessage<HighlightMessage, HighlightReply>({ type: 'hort-highlights', url: location.href })
    .then((reply) => {
      if (reply.ok) markSaved(reply.texts);
    });

  let current: Range | null = null;
  document.addEventListener('mouseup', (event) => {
    if (event.composedPath().includes(host)) return;
    const selection = document.getSelection();
    const text = selection?.toString().trim() ?? '';
    if (!selection || selection.rangeCount === 0 || text.length < 2) {
      host.style.display = 'none';
      return;
    }
    current = selection.getRangeAt(0).cloneRange();
    const rect = current.getBoundingClientRect();
    host.style.left = `${String(window.scrollX + rect.left)}px`;
    host.style.top = `${String(window.scrollY + rect.bottom + 6)}px`;
    host.style.display = 'block';
  });

  button.addEventListener('click', () => {
    const range = current;
    if (!range) return;
    host.style.display = 'none';
    // Context from the surrounding text of the start node's block.
    const whole = document.body.innerText;
    const text = range.toString().trim();
    const start = whole.indexOf(text);
    const context =
      start === -1
        ? { text, prefix: '', suffix: '' }
        : selectionContext(whole, start, start + text.length);
    void browser.runtime
      .sendMessage<HighlightMessage, HighlightReply>({
        type: 'hort-highlight',
        url: location.href,
        title: document.title,
        ...context,
      })
      .then((reply) => {
        if (reply.ok) mark(range);
        else button.title = reply.error;
      });
  });
});
