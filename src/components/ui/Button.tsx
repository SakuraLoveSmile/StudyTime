'use client';

import Link from 'next/link';
import type { MouseEventHandler, ReactNode } from 'react';
import styles from './Button.module.css';

interface Props {
  children: ReactNode;
  variant?: 'primary' | 'ghost' | 'danger';
  href?: string;
  prefetch?: boolean;
  disabled?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement | HTMLAnchorElement>;
  className?: string;
  type?: 'button' | 'submit';
}

export function Button({ children, variant = 'primary', href, prefetch, disabled = false, onClick, className = '', type = 'button', ...rest }: Props) {
  const props = {
    ...rest,
    className: [styles.button, styles[variant], className].filter(Boolean).join(' '),
    'aria-disabled': disabled || undefined,
  };
  if (href !== undefined) {
    if (disabled) return <a {...props} role="link" tabIndex={0}>{children}</a>;
    return <Link {...props} href={href} prefetch={prefetch} onClick={onClick}>{children}</Link>;
  }
  return <button {...props} type={type} onClick={event => {
    if (disabled) { event.preventDefault(); return; }
    onClick?.(event);
  }}>{children}</button>;
}
