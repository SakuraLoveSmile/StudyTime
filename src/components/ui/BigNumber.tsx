import type { ComponentPropsWithoutRef } from 'react';
import styles from './BigNumber.module.css';

export function BigNumber({ className = '', ...props }: ComponentPropsWithoutRef<'span'>) {
  return <span {...props} className={`${styles.number} ${className}`.trim()} />;
}
