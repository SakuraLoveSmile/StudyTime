import type { ComponentPropsWithoutRef } from 'react';
import styles from './Box.module.css';

export function Box({ className = '', ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div {...props} className={`${styles.box} ${className}`.trim()} />;
}
