'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { LessonPreviewProvider } from '@/components/shell/LessonPreviewSlot';
import { DueProvider } from '@/components/shell/DueSlot';
import { AppShellInner, screenOf } from '@/components/shell/AppShellInner';

export { screenOf };

export function AppShell({ base, children }: { base: { due: number }; children: ReactNode }) {
  const pathname = usePathname();
  return (
    <LessonPreviewProvider scope={pathname}>
      <DueProvider base={base}>
        <AppShellInner>{children}</AppShellInner>
      </DueProvider>
    </LessonPreviewProvider>
  );
}
