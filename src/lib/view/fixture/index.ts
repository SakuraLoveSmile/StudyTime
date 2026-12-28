import type { FrameView } from '../types';
import { shellFixture } from './shell';
import { todayFixture } from './today';
import { importFixture } from './import';
import { libraryFixture } from './library';
import { isPdfFixtureState, lessonFixture, pdfLessonFixture } from './lesson';
import { reviewFixture } from './review';
import { draftEditImportFixture, draftEditLessonFixture } from './draftEdit';
import { followupImportFixture, followupLessonFixture, followupLibraryFixture, followupReviewFixture } from './followup';
import { manageFixture } from './manage';
import { isSettingsState, settingsFixture } from './settings';
import { isSearchFrameState, searchFrameFixture, searchLessonFixture, searchLibraryView } from './search';
import { isReviewEditState, reviewEditFixture } from './reviewEdit';

export function fixtureView(state: string, options: { scale?: number; source?: string } = {}): FrameView {
  const shell = shellFixture(state);
  if (isReviewEditState(state)) return { shell, ...reviewEditFixture(state) };
  if (isSettingsState(state)) {
    return { shell, settings: settingsFixture(state, options.scale) };
  }
  if (state.startsWith('import-edit-') || state === 'import-review-edited') {
    return { shell, import: draftEditImportFixture(state) };
  }
  if (isSearchFrameState(state)) {
    if (state === 'lesson') return { shell, ...searchLessonFixture() };
    return { shell, library: searchLibraryView(), searchFrame: searchFrameFixture(state, { source: options.source }) };
  }
  if (state === 'lesson-edited') return { shell, ...draftEditLessonFixture() };
  if (isPdfFixtureState(state)) return { shell, ...pdfLessonFixture(state) };
  if (state.startsWith('lesson-fu-')) return { shell, ...followupLessonFixture(state) };
  if (state === 'review-fu-generating') return { shell, review: followupReviewFixture() };
  if (state === 'import-fu-draft') return { shell, import: followupImportFixture() };
  if (state === 'library-fu-pending') return { shell, library: followupLibraryFixture() };
  if (state.startsWith('lesson-card-') || state === 'lesson-delete-card' ||
    ['library-source-menu', 'library-move-source', 'library-rename-deck', 'library-delete-source', 'today-empty-theme'].includes(state)) {
    return { shell, ...manageFixture(state) };
  }
  switch (shell.screen) {
    case 'today': return { shell, today: todayFixture(state) };
    case 'import': return { shell, import: importFixture(state) };
    case 'library': return { shell, library: libraryFixture(state) };
    case 'lesson': return { shell, ...lessonFixture(state) };
    case 'review': return { shell, review: reviewFixture(state) };
    case 'settings': return { shell, settings: settingsFixture(state, options.scale) };
  }
}
