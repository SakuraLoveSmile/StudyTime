import type { ReactNode } from 'react';
import { getDue } from '@/lib/view/live';
import { AppShell } from './AppShell';

export const dynamic = 'force-dynamic';

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell due={getDue()}>{children}</AppShell>;
}