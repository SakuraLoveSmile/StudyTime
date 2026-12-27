'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Shell } from '@/components/shell/Shell';
import { LessonPreviewProvider } from '@/components/shell/LessonPreviewSlot';
import type { Screen } from '@/lib/view/types';

export function screenOf(pathname: string): Screen {
  if (pathname === '/library' || pathname.startsWith('/library/')) return 'library';
  if (pathname.startsWith('/lesson/')) return 'lesson';
  if (pathname === '/review' || pathname.startsWith('/review/')) return 'review';
  if (pathname === '/import' || pathname.startsWith('/import/')) return 'import';
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return 'settings';
  return 'today';
}

const HideTodayBadge = createContext<((hidden: boolean) => void) | null>(null);

/** A screen that should not show the today badge (SH-NAV-BADGE: no number on the review done page). */
export function useReviewDoneBadge(done: boolean): void {
  const setHidden = useContext(HideTodayBadge);
  useEffect(() => {
    if (!setHidden) return;
    setHidden(done);
    return () => setHidden(false);
  }, [done, setHidden]);
}

export function AppShell({ due, children }: { due: number; children: ReactNode }) {
  const pathname = usePathname();
  const [hideDue, setHideDue] = useState(false);
  return (
    <LessonPreviewProvider scope={pathname}>
      <HideTodayBadge.Provider value={setHideDue}>
        <Shell view={{ screen: screenOf(pathname), due: hideDue ? 0 : due }}>{children}</Shell>
      </HideTodayBadge.Provider>
    </LessonPreviewProvider>
  );
}
