'use client';

import type { ReactNode } from 'react';
import styles from './Chip.module.css';

interface Props { children: ReactNode; onClick?: () => void; disabled?: boolean }

export function Chip({ children, onClick, disabled, ...props }: Props) {
  if (!onClick && !disabled) return <span className={styles.chip} {...props}>{children}</span>;
  return <button className={styles.chip} type="button" aria-disabled={disabled || undefined}
    onClick={disabled ? undefined : onClick} {...props}>{children}</button>;
}
