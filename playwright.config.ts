import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// Keep the fake model slow enough for the background-run tests to observe
// the running state; callers can override the value explicitly.
process.env.SHIXI_FAKE_MODEL_DELAY_MS ??= '400';

export const portBase = Number(process.env.SHIXI_PORT_BASE ?? 3100);
export const layoutDbPath = join(tmpdir(), `shixi-layout-${portBase}.db`);
for (const suffix of ['', '-wal', '-shm']) rmSync(`${layoutDbPath}${suffix}`, { force: true });
const host = 'http://127.0.0.1';
const webEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
);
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
      env: { ...webEnv, SHIXI_DB: layoutDbPath },
    },
  ],
  projects: [
    // The flow specs reseed one shared database for every test, so they cannot run in parallel.
    // Playwright's documented setting for a project with one shared resource is a single worker.
    { name: 'e2e', testMatch: ['**/flows/**/*.spec.ts', '**/smoke.spec.ts'], workers: 1, use: { baseURL: `${host}:${portBase}` } },
    { name: 'layout', testMatch: '**/layout/**/*.spec.ts', use: { baseURL: `${host}:${portBase + 200}` } },
    { name: 'capture', testMatch: [], use: browserSettings },
  ],
});
