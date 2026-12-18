import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { chromium } from 'playwright';

// This command is deliberately not part of production startup.
// Only use it with a new, disposable named volume and --network none.
assert(process.env.SHIXI_DOCKER_SMOKE === '1', 'explicit smoke opt-in required');
assert(resolve('data') === '/app/data', 'run only in the image at /app');
assert(!existsSync(resolve('data/shixi.db')), 'refusing real/default application database');
const phase = process.argv[2] || 'seed';
assert(['seed', 'verify'].includes(phase), 'expected seed or verify');
const dbPath = resolve('data/docker-smoke.db');
const marker = resolve('data/.docker-smoke');
const pdfId = '00000000-0000-4000-8000-000000000008';
const pdfPath = resolve(`data/files/${pdfId}.pdf`);
const pdf = Buffer.from('%PDF-1.4\n% Synthetic Docker persistence fixture only\n%%EOF\n');
if (phase === 'seed') {
  assert(!existsSync(marker) && !existsSync(dbPath), 'use a fresh disposable volume for seed');
} else {
  assert.equal(readFileSync(marker, 'utf8'), 'shixi-docker-smoke-v1');
  assert.deepEqual(readFileSync(pdfPath), pdf);
  assert(existsSync(dbPath), 'database must survive container replacement');
}
const port = '18123';
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['scripts/start-local.mjs', '-p', port], {
  env: { ...process.env, NODE_ENV: 'production', SHIXI_DB: dbPath },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => {
  output = (output + chunk.toString()).slice(-4000);
});
let browser;
try {
  let ready = false;
  for (let index = 0; index < 120; index++) {
    if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}`);
    try {
      const response = await fetch(`${base}/settings`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) { ready = true; break; }
    } catch { /* startup */ }
    await new Promise((done) => setTimeout(done, 500));
  }
  assert(ready, 'production launcher must become healthy');
  assert(existsSync(dbPath), 'app must create/migrate the isolated SQLite database');
  const db = new Database(dbPath, { readonly: true });
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  assert(db.prepare("SELECT name FROM sqlite_master WHERE name = 'card_search_fts'").get(), 'FTS migration');
  assert.equal(db.prepare('SELECT count(*) AS n FROM sources').get().n, 0, 'no real sources');
  db.close();
  mkdirSync(resolve('data/files'), { recursive: true });
  if (phase === 'seed') {
    writeFileSync(pdfPath, pdf, { flag: 'wx' });
    writeFileSync(marker, 'shixi-docker-smoke-v1', { flag: 'wx' });
  }
  const served = await fetch(`${base}/files/${pdfId}.pdf`);
  assert.equal(served.status, 200);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), pdf);
  const headers = { Origin: base, 'X-Shixi-Export': '1', 'Sec-Fetch-Site': 'same-origin' };
  const backup = await fetch(`${base}/api/exports/backup`, { method: 'POST', headers });
  assert.equal(backup.status, 200, `backup endpoint: ${backup.status}`);
  assert.match(backup.headers.get('content-type') || '', /application\/zip/);
  assert(Buffer.from(await backup.arrayBuffer()).byteLength > 0);
  const refused = await fetch(`${base}/api/exports/backup`, {
    method: 'POST', headers: { ...headers, Origin: 'http://not-local.invalid' },
  });
  assert([400, 403].includes(refused.status), 'foreign-origin export must remain rejected');
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  assert((await page.goto(`${base}/settings`))?.ok(), 'bundled Chromium must render the app');
  assert((await page.locator('body').innerText()).includes('设置'));
  console.log(JSON.stringify({ phase, production: true, sqlite: true, pdfVolume: true, backup: true, originGuard: true, chromium: true }));
} catch (error) {
  console.error(output);
  throw error;
} finally {
  await browser?.close();
  child.kill('SIGTERM');
  if (child.exitCode === null) await Promise.race([once(child, 'exit'), new Promise((done) => setTimeout(done, 10_000))]);
  if (child.exitCode === null) child.kill('SIGKILL');
}
