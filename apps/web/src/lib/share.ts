/** Trimmed value, or undefined when empty. */
const nonEmpty = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed === '' ? undefined : trimmed;
};

/**
 * What a share (Web Share Target, ?title=&text=&url=) means for the save form. Many Android apps
 * put the link into `text` ("Look at this https://…") instead of `url`; the rest of the text then
 * serves as the title when none was shared.
 */
export function sharedLink(params: {
  url?: string | undefined;
  title?: string | undefined;
  text?: string | undefined;
}): { url: string | undefined; title: string | undefined } {
  const text = params.text?.trim() ?? '';
  const raw = /https?:\/\/[^\s<>"]+/i.exec(text)?.[0];
  // Trailing punctuation belongs to the sentence, not to the link.
  const inText = raw?.replace(/[.,;:!?)\]]+$/, '');
  const url = nonEmpty(params.url) ?? nonEmpty(inText);
  const rest = raw ? text.replace(raw, '') : text;
  return { url, title: nonEmpty(params.title) ?? nonEmpty(rest) };
}
