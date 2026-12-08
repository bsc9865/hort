/** Reads a text field from FormData (file inputs and missing fields yield ''). */
export function formString(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

/** Focuses a named field of a form – which also scrolls it into view – e.g. after a failed check. */
export function focusField(form: HTMLFormElement, name: string): void {
  const field = form.elements.namedItem(name);
  if (field instanceof HTMLElement) field.focus();
}
