import { expect, describe, it } from 'vitest';
import { pickLessonSectionId, type LessonAnchor } from './lesson-links';

const anchors: LessonAnchor[] = [
  { start: 0, lessonSectionId: 's1', sectionIdx: 1 },
  { start: 100, lessonSectionId: 's2', sectionIdx: 2 },
  { start: 200, lessonSectionId: 's3', sectionIdx: 3 },
];

describe('pickLessonSectionId', () => {
  it.each([
    [40, 's1'],
    [140, 's2'],
    [160, 's3'],
    [101, 's2'],
    [50, 's1'],
  ])('picks the nearest anchor for %i', (start, expected) => {
    expect(pickLessonSectionId(start, anchors, 's3')).toBe(expected);
  });

  it('prefers the earlier anchor on a tie, then the smaller section index', () => {
    expect(pickLessonSectionId(50, anchors, 's3')).toBe('s1');
    expect(pickLessonSectionId(0, [
      { start: 0, lessonSectionId: 'late', sectionIdx: 3 },
      { start: 0, lessonSectionId: 'early', sectionIdx: 1 },
    ], 'late')).toBe('early');
  });

  it('falls back to the last section when the quote or any anchor is missing', () => {
    expect(pickLessonSectionId(null, anchors, 's3')).toBe('s3');
    expect(pickLessonSectionId(40, [], 's3')).toBe('s3');
    expect(pickLessonSectionId(40, [], null)).toBeNull();
  });
});
