// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LISTENER_CONTEXT_KEY,
  clearListenerContext,
  countRequestHeader,
  createRequestHandler,
  exportRequestRejected,
  exportSocketAllowed,
  hasCallerProxyHeaders,
  isExportRequestUrl,
  isLoopbackPeer,
  parseLauncherArgs,
  publishListenerContext,
} from './start-local.mjs';

afterEach(() => {
  clearListenerContext();
});

describe('P1-07 launcher IF-01: binding argument parser (B-09/ARCHITECTURE §5)', () => {
  it('defaults to 127.0.0.1:3000 and supports PORT, -p/--port and --hostname 127.0.0.1', () => {
    expect(parseLauncherArgs([], {})).toEqual({ hostname: '127.0.0.1', port: 3000 });
    expect(parseLauncherArgs([], { PORT: '7200' })).toEqual({ hostname: '127.0.0.1', port: 7200 });
    expect(parseLauncherArgs([], { PORT: '' })).toEqual({ hostname: '127.0.0.1', port: 3000 });
    expect(parseLauncherArgs(['-p', '7100'], { PORT: '7200' })).toEqual({ hostname: '127.0.0.1', port: 7100 });
    expect(parseLauncherArgs(['--port', '7101', '--hostname', '127.0.0.1'], {})).toEqual({ hostname: '127.0.0.1', port: 7101 });
    expect(parseLauncherArgs(['--port=7102'], {})).toEqual({ hostname: '127.0.0.1', port: 7102 });
    expect(parseLauncherArgs(['--hostname=127.0.0.1', '-p', '65535'], {})).toEqual({ hostname: '127.0.0.1', port: 65535 });
    expect(parseLauncherArgs(['-p', '1'], {})).toEqual({ hostname: '127.0.0.1', port: 1 });
    expect(parseLauncherArgs(['-p', '7100'], { PORT: 'not-a-port' })).toEqual({ hostname: '127.0.0.1', port: 7100 });
  });

  it('rejects wildcard and non-loopback hostnames, duplicates, unknown arguments and invalid ports', () => {
    const rejected: [string[], Record<string, string>][] = [
      [['--hostname', '0.0.0.0'], {}],
      [['--hostname', 'localhost'], {}],
      [['--hostname', '::1'], {}],
      [['--hostname', '[::1]'], {}],
      [['--hostname', '127.0.0.2'], {}],
      [['--hostname', '192.168.1.10'], {}],
      [['--hostname'], {}],
      [['--hostname', '127.0.0.1', '--hostname', '127.0.0.1'], {}],
      [['--hostname', '127.0.0.1', '--hostname=127.0.0.1'], {}],
      [['-p', '7100', '--port', '7101'], {}],
      [['--port=7100', '-p', '7101'], {}],
      [['-p'], {}],
      [['-p', '0'], {}],
      [['-p', '65536'], {}],
      [['-p', '-1'], {}],
      [['-p', 'abc'], {}],
      [['-p', '3000.5'], {}],
      [['-p', '+3000'], {}],
      [['-p', ' 3000'], {}],
      [['--port='], {}],
      [['--unknown'], {}],
      [['--port', '7100', 'extra'], {}],
      [['-H', '127.0.0.1'], {}],
      [['-p7100'], {}],
      [[], { PORT: '0' }],
      [[], { PORT: '65536' }],
      [[], { PORT: 'abc' }],
      [[], { PORT: ' 3000' }],
    ];
    for (const [argv, env] of rejected) {
      expect(() => parseLauncherArgs(argv, env), `${JSON.stringify(argv)} ${JSON.stringify(env)}`).toThrow();
    }
  });

  it('rejects invalid arguments in the CLI entry before importing Next or listening', () => {
    const script = resolve('scripts/start-local.mjs');
    for (const args of [
      ['--hostname', '0.0.0.0'],
      ['-p', '0'],
      ['-p', '7100', '--port', '7100'],
      ['--unknown'],
    ]) {
      const result = spawnSync(process.execPath, [script, ...args], {
        encoding: 'utf8',
        timeout: 5000,
        env: { ...process.env, SHIXI_DB: '/tmp/shixi-unused.db' },
      });
      expect(result.status, args.join(' ')).toBe(1);
      expect(result.stderr).toContain('start-local:');
      expect(result.stdout).not.toContain('listening');
    }
  });
});

describe('P1-07 launcher IF-01: listener context publishing and ingress guard (B-09)', () => {
  it('publishes a frozen process-local context only for the verified IPv4 loopback socket and clears it', () => {
    const address = { address: '127.0.0.1', family: 'IPv4', port: 7100 };
    const context = publishListenerContext(address, 7100);
    expect(Object.isFrozen(context)).toBe(true);
    expect(context).toEqual({ address: '127.0.0.1', family: 'IPv4', port: 7100 });
    expect(LISTENER_CONTEXT_KEY).toBe(Symbol.for('shixi.export.listener'));
    expect((globalThis as unknown as Record<symbol, unknown>)[LISTENER_CONTEXT_KEY]).toBe(context);
    clearListenerContext(context);
    expect((globalThis as unknown as Record<symbol, unknown>)[LISTENER_CONTEXT_KEY]).toBeUndefined();

    for (const [info, port] of [
      [{ address: '0.0.0.0', family: 'IPv4', port: 7100 }, 7100],
      [{ address: '::1', family: 'IPv6', port: 7100 }, 7100],
      [{ address: '127.0.0.1', family: 'IPv6', port: 7100 }, 7100],
      [{ address: '127.0.0.1', family: 'IPv4', port: 7101 }, 7100],
      [{ address: '127.0.0.1', family: 'IPv4', port: 7100 }, 70000],
      [null, 7100],
      ['127.0.0.1', 7100],
    ] as const) {
      expect(() => publishListenerContext(info as never, port)).toThrow();
      expect((globalThis as unknown as Record<symbol, unknown>)[LISTENER_CONTEXT_KEY]).toBeUndefined();
    }
  });

  it('recognizes export paths, loopback peers, matching local sockets and caller proxy headers', () => {
    expect(isExportRequestUrl('/api/exports/backup')).toBe(true);
    expect(isExportRequestUrl('/api/exports/csv?x=1')).toBe(true);
    expect(isExportRequestUrl('/api/exports')).toBe(true);
    expect(isExportRequestUrl('//api/exports/backup')).toBe(true);
    expect(isExportRequestUrl('\\api\\exports\\backup')).toBe(true);
    expect(isExportRequestUrl('/api/exportsX')).toBe(false);
    expect(isExportRequestUrl('/api/exports-extra/backup')).toBe(false);
    expect(isExportRequestUrl('/api/exportsbackup')).toBe(false);
    expect(isExportRequestUrl('/settings')).toBe(false);
    expect(isExportRequestUrl(undefined)).toBe(false);

    expect(isLoopbackPeer('127.0.0.1')).toBe(true);
    expect(isLoopbackPeer('127.8.9.10')).toBe(true);
    expect(isLoopbackPeer('::1')).toBe(true);
    expect(isLoopbackPeer('10.0.0.1')).toBe(false);
    expect(isLoopbackPeer('192.168.1.5')).toBe(false);
    expect(isLoopbackPeer('::2')).toBe(false);
    expect(isLoopbackPeer(undefined)).toBe(false);

    const socket = { localAddress: '127.0.0.1', localPort: 7100, remoteAddress: '127.0.0.1' };
    expect(exportSocketAllowed(socket, 7100)).toBe(true);
    expect(exportSocketAllowed({ ...socket, localAddress: '0.0.0.0' }, 7100)).toBe(false);
    expect(exportSocketAllowed({ ...socket, localPort: 7101 }, 7100)).toBe(false);
    expect(exportSocketAllowed({ ...socket, remoteAddress: '10.0.0.5' }, 7100)).toBe(false);
    expect(exportSocketAllowed(null, 7100)).toBe(false);

    expect(hasCallerProxyHeaders(['Host', 'localhost:7100', 'Forwarded', 'for=1'])).toBe(true);
    expect(hasCallerProxyHeaders(['X-Forwarded-For', '127.0.0.1'])).toBe(true);
    expect(hasCallerProxyHeaders(['x-forwarded-host', 'localhost:7100'])).toBe(true);
    expect(hasCallerProxyHeaders(['Host', 'localhost:7100', 'Origin', 'http://localhost:7100'])).toBe(false);
    expect(hasCallerProxyHeaders(undefined)).toBe(false);

    const goodReq = {
      url: '/api/exports/backup',
      socket,
      rawHeaders: ['Host', 'localhost:7100', 'Origin', 'http://localhost:7100'],
    };
    expect(exportRequestRejected(goodReq, 7100)).toBe(false);
    expect(exportRequestRejected({ ...goodReq, url: '/settings' }, 7100)).toBe(false);
    expect(exportRequestRejected({ ...goodReq, url: '/settings', socket: { ...socket, localAddress: '0.0.0.0' } }, 7100)).toBe(false);
    expect(exportRequestRejected({ ...goodReq, socket: { ...socket, localAddress: '0.0.0.0' } }, 7100)).toBe(true);
    expect(exportRequestRejected({ ...goodReq, socket: { ...socket, localPort: 7101 } }, 7100)).toBe(true);
    expect(exportRequestRejected({ ...goodReq, rawHeaders: ['X-Forwarded-Proto', 'https'] }, 7100)).toBe(true);
    expect(exportRequestRejected({ ...goodReq, rawHeaders: ['Forwarded', 'for=127.0.0.1'] }, 7100)).toBe(true);
    expect(exportRequestRejected({ ...goodReq, rawHeaders: ['Host', 'localhost:7100'] }, 7100)).toBe(true);
    expect(exportRequestRejected({ ...goodReq, rawHeaders: ['Origin', 'http://localhost:7100'] }, 7100)).toBe(true);
    const duplicateProbe = {
      ...goodReq,
      rawHeaders: ['Host', 'localhost:7100', 'Host', 'localhost:7100', 'Origin', 'http://localhost:7100'],
      headersDistinct: { host: ['localhost:7100', 'localhost:7100'], origin: ['http://localhost:7100'] },
    };
    expect(countRequestHeader(duplicateProbe, 'host')).toBe(2);
    expect(exportRequestRejected(duplicateProbe, 7100)).toBe(true);
  });

  it('rejects duplicate or missing Host and Origin at the raw listener without invoking the service handler', async () => {
    const service = vi.fn((_req: unknown, res: { statusCode: number; end: (body: string) => void }) => {
      res.statusCode = 200;
      res.end('service');
    });
    let actualPort = 0;
    const server = createServer(createRequestHandler(() => service, () => actualPort));
    await new Promise<void>((resolveListen) => {
      server.listen(0, '127.0.0.1', () => {
        actualPort = (server.address() as { port: number }).port;
        resolveListen();
      });
    });
    const send = (headers: string) => new Promise<{ status: number; body: string }>((resolveRequest, rejectRequest) => {
      const socket = connect(actualPort, '127.0.0.1', () => {
        socket.write(`POST /api/exports/backup HTTP/1.1\r\n${headers}Content-Length: 0\r\nConnection: close\r\n\r\n`);
      });
      let raw = '';
      socket.on('data', (chunk) => { raw += chunk.toString('latin1'); });
      socket.on('error', rejectRequest);
      socket.on('end', () => {
        const [head, ...rest] = raw.split('\r\n\r\n');
        resolveRequest({ status: Number(head?.split(' ')[1]), body: rest.join('\r\n\r\n') });
      });
    });
    try {
      const port = actualPort;
      const good = await send(`Host: localhost:${port}\r\nOrigin: http://localhost:${port}\r\nX-Shixi-Export: 1\r\n`);
      expect(good.status).toBe(200);
      expect(good.body).toBe('service');
      expect(service).toHaveBeenCalledTimes(1);
      service.mockClear();
      const duplicateHeaders = [
        `Host: localhost:${port}\r\nHost: localhost:${port}\r\nOrigin: http://localhost:${port}\r\nX-Shixi-Export: 1\r\n`,
        `Host: localhost:${port}\r\nOrigin: http://localhost:${port}\r\nOrigin: http://localhost:${port}\r\nX-Shixi-Export: 1\r\n`,
      ];
      for (const headers of duplicateHeaders) {
        const response = await send(headers);
        expect(response.status, headers).toBe(403);
        expect(JSON.parse(response.body), headers).toEqual({ code: 'EXPORT_FAILED' });
      }
      const missingOrigin = await send(`Host: localhost:${port}\r\nX-Shixi-Export: 1\r\n`);
      expect(missingOrigin.status).toBe(403);
      expect(JSON.parse(missingOrigin.body)).toEqual({ code: 'EXPORT_FAILED' });
      const missingHost = await send(`Origin: http://localhost:${port}\r\nX-Shixi-Export: 1\r\n`);
      expect([400, 403]).toContain(missingHost.status);
      expect(service).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
  });
});
