import type { LessonView } from '@/lib/view/types';
import { tocRows } from '@/lib/derive/lesson';
import styles from './Toc.module.css';

export function Toc({ sections }: { sections: LessonView['sections'] }) {
  return <nav className={styles.toc} data-testid="ls-toc">
    {tocRows(sections).map(section => <a key={section.id} href={'#' + encodeURIComponent(section.id)}
      data-section={section.id} data-testid="ls-toc-item">{section.title}<span>{section.count}</span></a>)}
  </nav>;
}
