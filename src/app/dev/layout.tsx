import type { ReactNode } from 'react';
import '@/styles/global.css';

export default function DevLayout({ children }: { children: ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
