'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Shell } from '@/components/shell/Shell';
import { LessonPreviewProvider } from '@/components/shell/LessonPreviewSlot';
import { DueProvider, useDue } from '@/components/shell/DueSlot';
import type { Screen } from '@/lib/view/types';

export function screenOf(pathname: string): Screen {
  if (pathname === '/library' || pathname.startsWith('/library/')) return 'library';
  if (pathname.startsWith('/lesson/')) return 'lesson';
  if (pathname === '/review' || pathname.startsWith('/review/')) return 'review';
  if (pathname === '/import' || pathname.startsWith('/import/')) return 'import';
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return 'settings';
  return 'today';
}

function ShellWithDue({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const due = useDue();
  return <Shell view={{ screen: screenOf(pathname), due }}>{children}</Shell>;
}

export function AppShell({ base, children }: { base: { due: number }; children: ReactNode }) {
  const pathname = usePathname();
  return (
    <LessonPreviewProvider scope={pathname}>
      <DueProvider base={base}>
        <ShellWithDue>{children}</ShellWithDue>
      </DueProvider>
    </LessonPreviewProvider>
  );
}
