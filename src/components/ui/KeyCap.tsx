import type { ComponentPropsWithoutRef } from 'react';
import styles from './KeyCap.module.css';

export function KeyCap({ className = '', ...props }: ComponentPropsWithoutRef<'kbd'>) {
  return <kbd {...props} className={`${styles.key} ${className}`.trim()} />;
}
