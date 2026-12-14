import type { Screen, ShellView } from '../types';
import { data } from './data';

const screens = {
  today: 'today', 'first-run': 'today', 'today-edge': 'today', 'today-empty-theme': 'today',
  'import-link': 'import', 'import-pdf': 'import', 'import-text': 'import', 'import-fu-draft': 'import',
  'import-running': 'import', 'import-review': 'import', 'import-error': 'import',
  'import-edit-open': 'import', 'import-edit-editing': 'import', 'import-edit-invalid': 'import', 'import-review-edited': 'import',
  library: 'library', 'library-empty': 'library', 'library-fu-pending': 'library',
  'library-source-menu': 'library', 'library-move-source': 'library', 'library-rename-deck': 'library', 'library-delete-source': 'library',
  'lesson-read': 'lesson', 'lesson-open': 'lesson', 'lesson-deep': 'lesson',
  'lesson-source': 'lesson', 'lesson-cheat': 'lesson', 'lesson-edited': 'lesson',
  'lesson-card-menu': 'lesson', 'lesson-card-paused': 'lesson', 'lesson-delete-card': 'lesson',
  'lesson-fu-idle': 'lesson', 'lesson-fu-generating': 'lesson', 'lesson-fu-added': 'lesson', 'lesson-fu-failed': 'lesson',
  'review-question': 'review', 'review-answer': 'review', 'review-done': 'review', 'review-empty': 'review', 'review-fu-generating': 'review',
} satisfies Record<string, Screen>;

export function shellFixture(state: string): ShellView {
  if (!Object.hasOwn(screens, state)) throw new Error(`Unknown frame state: ${state}`);
  const empty = ['first-run', 'library-empty', 'review-done', 'review-empty'].includes(state);
  const due = empty ? 0 : state === 'today-edge' ? data.todayEdge.due : data.today.due;
  return { screen: screens[state as keyof typeof screens], due };
}
