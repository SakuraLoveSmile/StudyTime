import type { ComponentPropsWithoutRef } from 'react';
import styles from './ProgressBar.module.css';

type Props = ComponentPropsWithoutRef<'div'> & { value: number };

export function ProgressBar({ value, className = '', ...props }: Props) {
  const percent = Math.min(100, Math.max(0, value));
  return <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
    {...props} className={`${styles.track} ${className}`.trim()}>
    <span className={styles.fill} style={{ width: `${percent}%` }} />
  </div>;
}
