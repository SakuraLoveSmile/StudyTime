import Link from 'next/link';
import type { MouseEvent } from 'react';
import { HighlightedText } from '@/components/search/HighlightedText';
import { t } from '@/copy/zh-CN';
import { lessonCrumb, lessonSource } from '@/lib/derive/lesson';
import { sourceHref } from '@/lib/derive/source';
import type { LessonView } from '@/lib/view/types';
import styles from './LessonHeader.module.css';

export function LessonHeader({ view, highlightTokens, onBack, searchMode = false }: {
  view: LessonView;
  highlightTokens?: readonly string[];
  onBack?: (event: MouseEvent<HTMLAnchorElement>) => void;
  searchMode?: boolean;
}) {
  const path = sourceHref({ id: view.sourceId, status: 'ready' });
  if (searchMode) {
    return <>
      {onBack && <a href="/library" className={styles.back} data-testid="ps-back" data-act="back" onClick={onBack}>
        <span aria-hidden="true">← </span>{t('search.lesson.back')}
      </a>}
      <header className={styles.searchHeader}>
        <p data-testid="ls-crumb">{lessonCrumb(view)}</p>
        <h1 data-testid="ls-title" tabIndex={-1}><HighlightedText text={view.title} tokens={highlightTokens} /></h1>
      </header>
    </>;
  }
  return <>
    {onBack && <a href="/library" className={styles.back} data-testid="ps-back" data-act="back" onClick={onBack}>
      <span aria-hidden="true">← </span>{t('search.lesson.back')}
    </a>}
    <header className={styles.header}>
      <div className={styles.intro}>
        <p data-testid="ls-crumb">{lessonCrumb(view)}</p>
        <h1 data-testid="ls-title" tabIndex={-1}><HighlightedText text={view.title} tokens={highlightTokens} /></h1>
        <p data-testid="ls-src">{lessonSource(view)}</p>
      </div>
      <div className={styles.segment} data-testid="ls-view">
        {(['read', 'cheat'] as const).map(mode => <Link key={mode} href={mode === 'read' ? path : path + '?view=cheat'}
          aria-pressed={view.view === mode} aria-current={view.view === mode ? 'page' : undefined}
          data-testid={'ls-view-' + mode}>{t(`lesson.view.${mode}`)}</Link>)}
      </div>
    </header>
  </>;
}
