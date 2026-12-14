import Link from 'next/link';
import { t } from '@/copy/zh-CN';
import { lessonCrumb, lessonSource } from '@/lib/derive/lesson';
import { sourceHref } from '@/lib/derive/source';
import type { LessonView } from '@/lib/view/types';
import styles from './LessonHeader.module.css';

export function LessonHeader({ view }: { view: LessonView }) {
  const path = sourceHref({ id: view.sourceId, status: 'ready' });
  return <header className={styles.header}>
    <div className={styles.intro}>
      <p data-testid="ls-crumb">{lessonCrumb(view)}</p>
      <h1 data-testid="ls-title" tabIndex={-1}>{view.title}</h1>
      <p data-testid="ls-src">{lessonSource(view)}</p>
    </div>
    <div className={styles.segment} data-testid="ls-view">
      {(['read', 'cheat'] as const).map(mode => <Link key={mode} href={mode === 'read' ? path : path + '?view=cheat'}
        aria-pressed={view.view === mode} aria-current={view.view === mode ? 'page' : undefined}
        data-testid={'ls-view-' + mode}>{t(`lesson.view.${mode}`)}</Link>)}
    </div>
  </header>;
}
