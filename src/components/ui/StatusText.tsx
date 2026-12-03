import type { ComponentPropsWithoutRef } from 'react';
import type { SourceStatus } from '@/lib/view/types';
import styles from './StatusText.module.css';

type Props = ComponentPropsWithoutRef<'span'> & { state: SourceStatus };

export function StatusText({ state, className = '', ...props }: Props) {
  return <span {...props} data-state={state} className={`${styles.status} ${className}`.trim()} />;
}
