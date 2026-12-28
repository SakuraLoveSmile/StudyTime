'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './TextButton.module.css';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  children: ReactNode;
  hit?: 'default' | 'write';
}

export function TextButton({ children, className = '', hit = 'default', ...rest }: Props) {
  return <button {...rest} type="button"
    className={[styles.textButton, hit === 'write' ? styles.write : '', className].filter(Boolean).join(' ')}>
    {children}
  </button>;
}
