// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml') as { load(text: string): unknown };
const read = (path: string) => readFileSync(path, 'utf8');

describe('private Linux Docker deployment contract', () => {
  it('uses one Node 24 Linux family for native modules and installs the locked browser', () => {
    const file = read('Dockerfile');
    expect(file).toContain('ARG NODE_IMAGE=node:24-bookworm-slim');
    expect(file).toContain('npm ci');
    expect(file).toContain('npm prune --omit=dev');
    expect(file).toContain('npm run build');
    expect(file).toContain('node node_modules/playwright/cli.js install --with-deps --only-shell chromium');
    expect(file).toContain('USER node');
    expect(file).toContain('CMD ["node", "scripts/start-local.mjs"]');
    expect(file).not.toMatch(/^COPY\s+\.\s/gm);
    expect(file).not.toMatch(/ARG\s+(?:OPENAI_API_KEY|SHIXI_.*KEY)/);
  });

  it('excludes local data, credentials, dependencies and review outputs from the build context', () => {
    const file = read('.dockerignore');
    for (const rule of ['.git', '.env*', 'data', 'node_modules', '.next', 'artifacts', 'test-results', '**/*.key', 'deploy/docker/runtime.env']) {
      expect(file.split('\n')).toContain(rule);
    }
  });

  it('preserves loopback rather than weakening exports for a bridge network', () => {
    const doc = yaml.load(read('compose.yaml')) as {
      services: { shixi: Record<string, unknown> };
      volumes: Record<string, unknown>;
    };
    const service = doc.services.shixi;
    expect(service.network_mode).toBe('host');
    expect(service).not.toHaveProperty('ports');
    expect(service).not.toHaveProperty('privileged');
    expect(service.read_only).toBe(true);
    expect(service.init).toBe(true);
    expect(service.cap_drop).toEqual(['ALL']);
    expect(service.security_opt).toEqual(['no-new-privileges:true']);
    expect(service.volumes).toEqual(['shixi-data:/app/data']);
    expect(doc.volumes).toHaveProperty('shixi-data');
    expect(read('scripts/start-local.mjs')).toContain("export const LOOPBACK_HOST = '127.0.0.1'");
  });

  it('keeps model credentials runtime-only and documents the host-network tradeoff', () => {
    expect(read('deploy/docker/runtime.env.example')).toContain('OPENAI_API_KEY=');
    const doc = read('docs/deployment/docker.md');
    for (const text of ['Linux', 'SSH', '127.0.0.1', 'data/files', 'Docker Desktop', '私网', '不代表', '首次使用', 'down -v']) expect(doc).toContain(text);
    expect(read('.gitignore')).toContain('deploy/docker/runtime.env');
  });

  it('provides a smoke test that refuses to write into real application data', () => {
    const smoke = read('deploy/docker/smoke.mjs');
    expect(smoke).toContain("process.env.SHIXI_DOCKER_SMOKE === '1'");
    expect(smoke).toContain("resolve('data') === '/app/data'");
    expect(smoke).toContain("existsSync(resolve('data/shixi.db'))");
    expect(smoke).toContain('chromium.launch');
    expect(smoke).toContain('/api/exports/backup');
    const env = { ...process.env };
    delete env.SHIXI_DOCKER_SMOKE;
    const rejected = spawnSync(process.execPath, ['deploy/docker/smoke.mjs'], { env, encoding: 'utf8' });
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain('explicit smoke opt-in required');
    const wrongRoot = spawnSync(process.execPath, ['deploy/docker/smoke.mjs'], {
      env: { ...env, SHIXI_DOCKER_SMOKE: '1' }, encoding: 'utf8',
    });
    expect(wrongRoot.status).toBe(1);
    expect(wrongRoot.stderr).toContain('run only in the image at /app');
  });

  it('cloud-builds on the nominated branch and separately gates owner-approved GHCR publication', () => {
    const path = '.github/workflows/docker-build.yml';
    const workflow = yaml.load(read(path)) as {
      on: { push: { branches: string[] }; workflow_dispatch: unknown };
      permissions: Record<string, string>;
      jobs: Record<string, { needs?: string; if?: string; permissions?: Record<string, string>; 'runs-on': string; steps: { uses?: string; with?: unknown; run?: string }[] }>;
    };
    expect(workflow.on.push.branches).toEqual(['ci/docker-build']);
    expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch']);
    expect(workflow.permissions).toEqual({ contents: 'read' });
    const job = workflow.jobs['build-and-smoke'];
    expect(job['runs-on']).toBe('ubuntu-24.04');
    const actions = job.steps.filter((step) => step.uses);
    expect(actions).toHaveLength(1);
    expect(actions[0].uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
    expect(actions[0].with).toEqual({ 'persist-credentials': false });
    const commands = job.steps.map((step) => step.run || '').join('\n');
    expect(commands).toContain('docker build --build-arg VCS_REF="$GITHUB_SHA"');
    expect(commands).toContain('--network none');
    expect(commands).toContain('for phase in seed verify');
    expect(commands).toContain('docker compose up -d --no-build --wait');
    expect(commands).not.toMatch(/docker (?:push|login)|secrets\./);
    const publication = workflow.jobs['publish-ghcr'];
    expect(publication.needs).toBe('build-and-smoke');
    expect(publication.if).toContain("github.event_name == 'push'");
    expect(publication.if).toContain("github.ref == 'refs/heads/ci/docker-build'");
    expect(publication.if).toContain('[publish-ghcr-20261219]');
    expect(publication.permissions).toEqual({ contents: 'read', packages: 'write' });
    const pubCommands = publication.steps.map((step) => step.run || '').join('\n');
    expect(pubCommands).toContain('docker push "$ref"');
    expect(pubCommands).toContain('docker pull "$GHCR_IMAGE@$digest"');
    expect(pubCommands).toContain('Refusing to overwrite an existing source tag');
    expect(pubCommands.indexOf('for phase in seed verify')).toBeLessThan(pubCommands.indexOf('docker push'));
    expect(pubCommands).not.toMatch(/:latest|--method PATCH|pull_request_target|curl .*TOKEN/);
    for (const shell of publication.steps.map((step) => step.run).filter((run): run is string => !!run)) {
      expect(spawnSync('bash', ['-n'], { input: shell, encoding: 'utf8' }).status).toBe(0);
    }
    for (const shell of job.steps.map((step) => step.run).filter((run): run is string => !!run)) {
      expect(spawnSync('bash', ['-n'], { input: shell, encoding: 'utf8' }).status).toBe(0);
    }
  });
});

describe('digest-pinned GHCR deployment', () => {
  it('does not build or publish ports and retains private runtime configuration', () => {
    const doc = yaml.load(read('compose.ghcr.yaml')) as { services: { shixi: Record<string, unknown> } };
    const service = doc.services.shixi;
    expect(service.image).toContain('SHIXI_IMAGE:?');
    expect(service.pull_policy).toBe('always');
    expect(service).not.toHaveProperty('build');
    expect(service).not.toHaveProperty('ports');
    expect(service.network_mode).toBe('host');
    expect(service.read_only).toBe(true);
    expect(service.volumes).toEqual(['shixi-data:/app/data']);
  });
});
