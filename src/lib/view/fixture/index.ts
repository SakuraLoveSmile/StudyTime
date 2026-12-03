import type { FrameView } from '../types';
import { shellFixture } from './shell';
import { todayFixture } from './today';
import { importFixture } from './import';
import { libraryFixture } from './library';
import { lessonFixture } from './lesson';
import { reviewFixture } from './review';

export function fixtureView(state: string): FrameView {
  const shell = shellFixture(state);
  switch (shell.screen) {
    case 'today': return { shell, today: todayFixture(state) };
    case 'import': return { shell, import: importFixture(state) };
    case 'library': return { shell, library: libraryFixture(state) };
    case 'lesson': return { shell, ...lessonFixture(state) };
    case 'review': return { shell, review: reviewFixture(state) };
  }
}
