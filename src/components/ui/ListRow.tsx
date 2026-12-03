import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './ListRow.module.css';

interface Props {
  title: ReactNode;
  meta: ReactNode;
  status: ReactNode;
  href?: string;
}

export function ListRow({ title, meta, status, href, ...props }: Props) {
  const content = <><span className={styles.main}><span className={styles.title}>{title}</span>
    <span className={styles.meta}>{meta}</span></span>{status}</>;
  return href !== undefined
    ? <Link href={href} className={styles.row} {...props}>{content}</Link>
    : <div className={styles.row} {...props}>{content}</div>;
}
