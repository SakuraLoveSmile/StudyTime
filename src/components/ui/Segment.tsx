'use client';

import type { ReactNode } from 'react';
import styles from './Segment.module.css';

interface Props<T extends string> {
  options: readonly { value: T; label: ReactNode; testId?: string; mode?: string }[];
  value: T;
  onChange: (value: T) => void;
}

export function Segment<T extends string>({ options, value, onChange, ...props }: Props<T>) {
  return <div className={styles.segment} {...props}>
    {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value}
      data-testid={option.testId} data-mode={option.mode} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}
