import { Button } from '@/components/ui/Button';
import { EmptyBlock } from '@/components/ui/EmptyBlock';
import { t } from '@/copy/zh-CN';
import { libraryGroups, librarySubtitle, hasSources } from '@/lib/derive/library';
import type { LibraryView } from '@/lib/view/types';
import { LibraryGroup } from './LibraryGroup';
import styles from './LibraryScreen.module.css';

export function LibraryScreen({ view }: { view: LibraryView }) {
  const title = <h1 className={styles.title} data-testid="lb-title">{t('library.title')}</h1>;
  if (!hasSources(view)) return <>{title}
    <EmptyBlock data-testid="lb-empty" titleTestId="lb-empty-title" bodyTestId="lb-empty-body"
      title={t('library.empty.title')} body={t('library.empty.body')}
      action={<Button href="/import" data-testid="lb-empty-cta">{t('action.import')}</Button>} />
  </>;
  const groups = libraryGroups(view);
  const subtitle = librarySubtitle(view);
  return <>
    <header className={styles.header}>
      <div>{title}<p className={styles.sub} data-testid="lb-sub">{subtitle}</p></div>
      <Button href="/import" data-testid="lb-import">{t('action.import')}</Button>
    </header>
    {groups.map(group => <LibraryGroup key={group.deck} group={group} />)}
  </>;
}
