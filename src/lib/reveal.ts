// Study mode shows a new question's options plain, then fades in the marking of
// the correct one. The explanation and reference cards are not delayed.

/** How long the options stay plain. */
export const REVEAL_DELAY_MS = 1000;
/** Matches the `reveal-in` animation in global.css. */
export const REVEAL_FADE_MS = 350;

/** waiting: no option is marked; entering: the marking is fading in. */
export type RevealPhase = 'waiting' | 'entering' | 'shown';

/** Time one question's reveal. Returns the cancel function. */
export function startReveal(onPhase: (phase: 'entering' | 'shown') => void): () => void {
  const timers = [
    setTimeout(() => onPhase('entering'), REVEAL_DELAY_MS),
    setTimeout(() => onPhase('shown'), REVEAL_DELAY_MS + REVEAL_FADE_MS),
  ];
  return () => timers.forEach(clearTimeout);
}
