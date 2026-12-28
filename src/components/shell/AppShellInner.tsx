'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Shell } from '@/components/shell/Shell';
import type { Screen } from '@/lib/view/types';
import { useDue } from './DueSlot';

export function screenOf(pathname: string): Screen {
  if (pathname === '/library' || pathname.startsWith('/library/')) return 'library';
  if (pathname.startsWith('/lesson/')) return 'lesson';
  if (pathname === '/review' || pathname.startsWith('/review/')) return 'review';
  if (pathname === '/import' || pathname.startsWith('/import/')) return 'import';
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return 'settings';
  return 'today';
}

export function AppShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const due = useDue();
  return <Shell view={{ screen: screenOf(pathname), due }}>{children}</Shell>;
}
