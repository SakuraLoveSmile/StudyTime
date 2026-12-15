import type { CSSProperties, ReactNode } from 'react';
import { getSettings } from '@/lib/db/repo';
import { DEFAULT_SETTINGS, type SettingsValues } from '@/lib/settings/schema';
import '@/styles/global.css';

export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: ReactNode }) {
  let settings: SettingsValues = DEFAULT_SETTINGS;
  try {
    settings = getSettings();
  } catch {
    // Build-time or unavailable database falls back to defaults without a theme attribute.
  }
  const style = settings.fontScale !== 1
    ? ({ '--font-scale': String(settings.fontScale) } as CSSProperties)
    : undefined;
  const themeAttr = settings.theme === 'system' ? {} : { 'data-theme': settings.theme };
  const styleAttr = style ? { style } : {};
  return (
    <html lang="zh-CN" {...themeAttr} {...styleAttr}>
      <body>{children}</body>
    </html>
  );
}
