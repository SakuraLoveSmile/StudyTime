import type { ReactNode } from 'react';
import { getDue } from '@/lib/view/live';
import RootLayout from '../root-layout';
import { AppShell } from './AppShell';

export const dynamic = 'force-dynamic';

export default function AppLayout({ children }: { children: ReactNode }) {
  return <RootLayout><AppShell base={{ due: getDue() }}>{children}</AppShell></RootLayout>;
}
