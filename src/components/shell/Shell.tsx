'use client';

import type { ReactNode } from 'react';
import { t } from '@/copy/zh-CN';
import type { ShellView } from '@/lib/view/types';
import { NavItem, destinations } from './NavItem';
import { activePreviewRegistration, usePreviewSlot } from './LessonPreviewSlot';
import styles from './Shell.module.css';

export function Shell({ view, children }: { view: ShellView; children: ReactNode }) {
  const current = view.screen === 'lesson' ? 'library' : view.screen;
  const slot = usePreviewSlot();
  const registration = activePreviewRegistration(slot);
  return (
    <div
      className={styles.app}
      data-testid="sh-app"
      data-screen={view.screen}
      data-pdf-layout={registration ? registration.layout : undefined}
      data-pdf-open={registration ? String(registration.open) : undefined}
    >
      <nav className={styles.side} data-testid="sh-side" aria-label={t('nav.mainLabel')}>
        <div className={styles.logo} data-testid="sh-logo">
          <span className={styles.mark} data-testid="sh-logo-mark">{t('app.mark')}</span>
          <span className={styles.name} data-testid="sh-logo-name">{t('app.name')}</span>
        </div>
        {destinations.map(target => (
          <NavItem key={target} target={target} current={target === current} due={view.due} />
        ))}
      </nav>
      <main className={styles.main} data-testid="sh-main">{children}</main>
      {registration?.open ? <div className={styles.previewHost} ref={slot?.setHost ?? undefined} /> : null}
    </div>
  );
}
