import { defineConfig } from '@playwright/test';

export const portBase = Number(process.env.SHIXI_PORT_BASE ?? 3100);
const host = 'http://127.0.0.1';
export const browserSettings = {
  browserName: 'chromium',
  deviceScaleFactor: 2,
  reducedMotion: 'reduce',
} as const;

export default defineConfig({
  testDir: './e2e',
  use: browserSettings,
  webServer: [
    {
      command: `npm run build && npm run start -- --hostname 127.0.0.1 -p ${portBase}`,
      port: portBase,
      timeout: 180_000,
    },
    {
      command: `npm run dev -- --hostname 127.0.0.1 -p ${portBase + 200}`,
      url: `${host}:${portBase + 200}/dev/frames?state=today`,
      timeout: 120_000,
    },
  ],
  projects: [
    { name: 'e2e', testMatch: ['**/flows/**/*.spec.ts', '**/smoke.spec.ts'], use: { baseURL: `${host}:${portBase}` } },
    { name: 'layout', testMatch: '**/layout/**/*.spec.ts', use: { baseURL: `${host}:${portBase + 200}` } },
    { name: 'capture', testMatch: [], use: browserSettings },
  ],
});
