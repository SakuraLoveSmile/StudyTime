import type { LessonView } from '@/lib/view/types';
import { tocRows } from '@/lib/derive/lesson';
import styles from './Toc.module.css';

export function Toc({ sections, search = false, activeSectionId }: {
  sections: LessonView['sections'];
  search?: boolean;
  activeSectionId?: string;
}) {
  return <nav className={`${styles.toc} ${search ? styles.searchToc : ''}`.trim()} data-testid="ls-toc">
    {tocRows(sections).map(section => <a key={section.id} href={'#' + encodeURIComponent(section.id)}
      className={search && section.id === activeSectionId ? styles.active : undefined}
      data-section={section.id} data-testid="ls-toc-item">{section.title}{search ? ' ' : null}<span>{section.count}</span></a>)}
  </nav>;
}
