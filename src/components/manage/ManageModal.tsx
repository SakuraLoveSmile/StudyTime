'use client';

import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import styles from './ManageModal.module.css';

interface Props {
  testId: string;
  title: string;
  titleTestId: string;
  bodyTestId: string;
  keys: ReactNode;
  keysTestId: string;
  actions: ReactNode;
  actionsTestId: string;
  initialFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
}

/** P1-03 dialogs reuse the P1-01 modal tokens with a 520px dialog and safe focus. */
export function ManageModal({
  testId, title, titleTestId, bodyTestId, keys, keysTestId, actions, actionsTestId, initialFocusRef, onClose, children,
}: Props) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const fallback = dialogRef.current?.querySelector<HTMLElement>('button, input, select, textarea, a[href]');
    (initialFocusRef.current ?? fallback)?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [initialFocusRef]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]');
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return <div className={styles.overlay} data-testid="mg-modal">
    <div ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}
      data-testid={testId} onKeyDown={onKeyDown}>
      <h2 id={titleId} className={styles.title} data-testid={titleTestId}>{title}</h2>
      <div className={styles.body} data-testid={bodyTestId}>{children}</div>
      <div className={styles.foot}>
        <span className={styles.keys} data-testid={keysTestId}>{keys}</span>
        <div className={styles.actions} data-testid={actionsTestId}>{actions}</div>
      </div>
    </div>
  </div>;
}