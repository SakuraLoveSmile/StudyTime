import Link from 'next/link';
import { t } from '@/copy/zh-CN';
import styles from './Shell.module.css';

export const destinations = ['today', 'import', 'library', 'review', 'settings'] as const;
type Destination = (typeof destinations)[number];

interface Props { target: Destination; current: boolean; due: number }

export function NavItem({ target, current, due }: Props) {
  return (
    <Link className={styles.item} href={target === 'today' ? '/' : '/' + target}
      prefetch={target === 'review' ? false : undefined}
      data-testid="sh-nav-item" data-target={target} data-current={current}
      data-act={target === 'library' ? 'entry' : undefined}
      aria-current={current ? 'page' : undefined}>
      <span>{t(`nav.${target}`)}</span>
      {target === 'today' && due > 0 &&
        <span className={styles.badge} data-testid="sh-nav-badge" data-count={due}>
          {due > 999 ? t('nav.badge.overflow') : due}
        </span>}
    </Link>
  );
}
