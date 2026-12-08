import { describe, expect, it } from 'vitest';
import { chunkTarget, totalTarget } from './targets';

describe('card targets', () => {
  it('matches the plan sample: 6,214 chars / 30 questions / standard = 34', () => {
    expect(totalTarget({ material: 'qa', size: 'standard', chars: 6214, questionCount: 30, sectionCount: 5 })).toBe(34);
  });

  it('caps every import at 80 cards', () => {
    expect(totalTarget({ material: 'article', size: 'large', chars: 100_000, questionCount: 0, sectionCount: 8 })).toBe(80);
  });

  it('keeps at least one card per section for standard articles', () => {
    expect(totalTarget({ material: 'article', size: 'standard', chars: 600, questionCount: 0, sectionCount: 4 })).toBe(4);
  });

  it('distributes the target by chunk length with a minimum of one', () => {
    expect(chunkTarget(34, 3000, 6214)).toBe(16);
    expect(chunkTarget(34, 50, 6214)).toBe(1);
    expect(chunkTarget(0, 500, 1000)).toBe(0);
  });
});