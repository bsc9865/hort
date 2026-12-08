/** True on touch screens without a fine pointer (phones, tablets): no hover, no arrow keys. */
export function coarsePointer(): boolean {
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(pointer: coarse)').matches
  );
}
