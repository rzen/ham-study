import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REVEAL_DELAY_MS, REVEAL_FADE_MS, startReveal } from '../src/lib/reveal';

describe('startReveal', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('waits, fades in, then is shown', () => {
    const phases: string[] = [];
    startReveal((p) => phases.push(p));
    vi.advanceTimersByTime(REVEAL_DELAY_MS - 1);
    expect(phases).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(phases).toEqual(['entering']);
    vi.advanceTimersByTime(REVEAL_FADE_MS);
    expect(phases).toEqual(['entering', 'shown']);
  });

  it('reveals nothing once cancelled', () => {
    const onPhase = vi.fn();
    startReveal(onPhase)();
    vi.advanceTimersByTime(REVEAL_DELAY_MS + REVEAL_FADE_MS);
    expect(onPhase).not.toHaveBeenCalled();
  });
});
