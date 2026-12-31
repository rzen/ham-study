export type KeyAction =
  | { type: 'select'; choice: number }
  | { type: 'commit' | 'got' | 'followup' | 'skip' | 'back' | 'jump' };

/**
 * What currently has focus:
 * - none: nothing interactive
 * - answer: one of the answer radios
 * - button: a button, link or summary (keeps Enter/Space for itself)
 * - field: any other form control (no shortcuts at all)
 */
export type FocusKind = 'none' | 'answer' | 'button' | 'field';

export function keyToAction(key: string, focus: FocusKind): KeyAction | null {
  if (focus === 'field') return null;
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (k.length === 1 && '1234'.includes(k)) return { type: 'select', choice: Number(k) - 1 };
  if (k.length === 1 && 'abcd'.includes(k)) return { type: 'select', choice: 'abcd'.indexOf(k) };
  if (k === 'Enter') return focus === 'button' ? null : { type: 'commit' };
  if (k === 'k' || k === 'g') return { type: 'got' }; // G: older alias
  if (k === 'f') return { type: 'followup' };
  if (k === 'j') return { type: 'jump' };
  if (k === 'n' || k === 's') return { type: 'skip' }; // S: older alias
  // Arrow keys move between radios natively.
  if (focus !== 'answer') {
    if (k === 'ArrowRight') return { type: 'skip' };
    if (k === 'ArrowLeft') return { type: 'back' };
  }
  return null;
}
