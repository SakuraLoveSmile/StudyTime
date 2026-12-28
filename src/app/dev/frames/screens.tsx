import { Shell } from '@/components/shell/Shell';
import { LessonPreviewProvider } from '@/components/shell/LessonPreviewSlot';
import { TodayScreen } from '@/components/today/TodayScreen';
import { ImportScreen } from '@/components/import/ImportScreen';
import { LibraryScreen } from '@/components/library/LibraryScreen';
import { LessonScreen } from '@/components/lesson/LessonScreen';
import { ReviewScreen } from '@/components/review/ReviewScreen';
import { MarkedList } from '@/components/review/MarkedList';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import type { FrameView } from '@/lib/view/types';

export function FrameScreen({ view }: { view: FrameView }) {
  const { shell } = view;
  let screen;
  switch (shell.screen) {
    case 'today': screen = <TodayScreen view={view.today!} />; break;
    case 'import': screen = <ImportScreen view={view.import!} />; break;
    case 'library': screen = <LibraryScreen view={view.library!} initialManage={view.manage} searchFrame={view.searchFrame} />; break;
    case 'lesson': screen = <LessonScreen key={`${view.lesson!.sourceId}:${view.searchLocation?.token ?? ''}:${view.searchLocation?.cardId ?? ''}`}
      view={view.lesson!} initialOpen={view.lessonOpen} initialManage={view.manage} resolvedSearch={view.searchLocation}
      initialWrite={view.lessonWrite} />; break;
    case 'review': screen = view.waiting
      ? <MarkedList place="page" cards={view.waiting.cards} initial={view.waiting.initial} />
      : <ReviewScreen view={view.review!} />; break;
    case 'settings': screen = <SettingsScreen view={view.settings!} />; break;
  }
  return <LessonPreviewProvider scope={'frames:' + shell.screen}><Shell view={shell}>{screen}</Shell></LessonPreviewProvider>;
}
