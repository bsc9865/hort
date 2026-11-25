/** Reads a text field from FormData (file inputs and missing fields yield ''). */
export function formString(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}
