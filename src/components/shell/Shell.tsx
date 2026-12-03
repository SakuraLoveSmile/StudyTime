import type { ReactNode } from 'react';
import type { ShellView } from '@/lib/view/types';

export function Shell({ children }: { view: ShellView; children: ReactNode }) {
  return <div data-placeholder="Shell">{children}</div>;
}
