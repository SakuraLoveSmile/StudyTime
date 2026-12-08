import type { FrameView } from '../types';
import { shellFixture } from './shell';
import { todayFixture } from './today';
import { importFixture } from './import';
import { libraryFixture } from './library';
import { lessonFixture } from './lesson';
import { reviewFixture } from './review';
import { draftEditImportFixture, draftEditLessonFixture } from './draftEdit';
import { followupImportFixture, followupLessonFixture, followupLibraryFixture, followupReviewFixture } from './followup';

export function fixtureView(state: string): FrameView {
  const shell = shellFixture(state);
  if (state.startsWith('import-edit-') || state === 'import-review-edited') {
    return { shell, import: draftEditImportFixture(state) };
  }
  if (state === 'lesson-edited') return { shell, ...draftEditLessonFixture() };
  if (state.startsWith('lesson-fu-')) return { shell, ...followupLessonFixture(state) };
  if (state === 'review-fu-generating') return { shell, review: followupReviewFixture() };
  if (state === 'import-fu-draft') return { shell, import: followupImportFixture() };
  if (state === 'library-fu-pending') return { shell, library: followupLibraryFixture() };
  switch (shell.screen) {
    case 'today': return { shell, today: todayFixture(state) };
    case 'import': return { shell, import: importFixture(state) };
    case 'library': return { shell, library: libraryFixture(state) };
    case 'lesson': return { shell, ...lessonFixture(state) };
    case 'review': return { shell, review: reviewFixture(state) };
  }
}
