import { Shell } from '@/components/shell/Shell';
import { TodayScreen } from '@/components/today/TodayScreen';
import { ImportScreen } from '@/components/import/ImportScreen';
import { LibraryScreen } from '@/components/library/LibraryScreen';
import { LessonScreen } from '@/components/lesson/LessonScreen';
import { ReviewScreen } from '@/components/review/ReviewScreen';
import type { FrameView } from '@/lib/view/types';

export function FrameScreen({ view }: { view: FrameView }) {
  const { shell } = view;
  let screen;
  switch (shell.screen) {
    case 'today': screen = <TodayScreen view={view.today!} />; break;
    case 'import': screen = <ImportScreen view={view.import!} />; break;
    case 'library': screen = <LibraryScreen view={view.library!} initialManage={view.manage} />; break;
    case 'lesson': screen = <LessonScreen key={view.lesson!.sourceId} view={view.lesson!} initialOpen={view.lessonOpen} initialManage={view.manage} />; break;
    case 'review': screen = <ReviewScreen view={view.review!} />; break;
  }
  return <Shell view={shell}>{screen}</Shell>;
}
