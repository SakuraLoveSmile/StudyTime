#!/usr/bin/env node
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const LISTENER_CONTEXT_KEY = Symbol.for('shixi.export.listener');
export const DEFAULT_PORT = 3000;
export const LOOPBACK_HOST = '127.0.0.1';

const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;

function parsePortText(value, source) {
  if (typeof value !== 'string' || !PORT_PATTERN.test(value)) throw new Error(`invalid ${source} port`);
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`invalid ${source} port`);
  return port;
}

function requireValue(argv, index, flag) {
  if (index + 1 >= argv.length) throw new Error(`missing value for ${flag}`);
  return argv[index + 1];
}

/**
 * Parse only the supported binding arguments; CLI port takes precedence over PORT.
 * @param {string[]} argv
 * @param {{ PORT?: string }} [env]
 */
export function parseLauncherArgs(argv, env = process.env) {
  let hostname = null;
  let cliPort = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--hostname') {
      if (hostname !== null) throw new Error('duplicate --hostname');
      const value = requireValue(argv, index, arg);
      if (value !== LOOPBACK_HOST) throw new Error('unsupported hostname');
      hostname = LOOPBACK_HOST;
      index += 1;
    } else if (arg.startsWith('--hostname=')) {
      if (hostname !== null) throw new Error('duplicate --hostname');
      const value = arg.slice('--hostname='.length);
      if (value !== LOOPBACK_HOST) throw new Error('unsupported hostname');
      hostname = LOOPBACK_HOST;
    } else if (arg === '-p' || arg === '--port') {
      if (cliPort !== null) throw new Error('duplicate port');
      const value = requireValue(argv, index, arg);
      cliPort = parsePortText(value, 'CLI');
      index += 1;
    } else if (arg.startsWith('--port=')) {
      if (cliPort !== null) throw new Error('duplicate port');
      cliPort = parsePortText(arg.slice('--port='.length), 'CLI');
    } else {
      throw new Error('unsupported argument');
    }
  }
  let port = cliPort;
  if (port === null) {
    const envPort = env.PORT;
    if (envPort === undefined || envPort === '') port = DEFAULT_PORT;
    else port = parsePortText(envPort, 'PORT');
  }
  return { hostname: hostname ?? LOOPBACK_HOST, port };
}

export function isExportRequestUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const pathOnly = rawUrl.split('?')[0].replaceAll('\\', '/').replace(/\/+/g, '/');
  return pathOnly === '/api/exports' || pathOnly.startsWith('/api/exports/');
}

export function isLoopbackPeer(address) {
  if (typeof address !== 'string') return false;
  return /^127\.(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])\.(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])\.(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])$/.test(address)
    || address === '::1';
}

export function exportSocketAllowed(socket, actualPort) {
  if (!socket) return false;
  return socket.localAddress === LOOPBACK_HOST
    && socket.localPort === actualPort
    && isLoopbackPeer(socket.remoteAddress);
}

export function hasCallerProxyHeaders(rawHeaders) {
  if (!Array.isArray(rawHeaders)) return false;
  for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
    const name = String(rawHeaders[index]).toLowerCase();
    if (name === 'forwarded' || name.startsWith('x-forwarded-')) return true;
  }
  return false;
}

export function countRequestHeader(req, name) {
  const distinct = req?.headersDistinct;
  if (distinct && typeof distinct === 'object') {
    const values = distinct[name];
    if (Array.isArray(values)) return values.length;
  }
  const rawHeaders = req?.rawHeaders;
  if (!Array.isArray(rawHeaders)) return 0;
  let count = 0;
  for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
    if (String(rawHeaders[index]).toLowerCase() === name) count += 1;
  }
  return count;
}

export function exportRequestRejected(req, actualPort) {
  if (!isExportRequestUrl(req?.url)) return false;
  if (!exportSocketAllowed(req.socket, actualPort)) return true;
  if (hasCallerProxyHeaders(req.rawHeaders)) return true;
  if (countRequestHeader(req, 'host') !== 1) return true;
  if (countRequestHeader(req, 'origin') !== 1) return true;
  return false;
}

export function publishListenerContext(addressInfo, requestedPort) {
  if (
    !addressInfo
    || typeof addressInfo !== 'object'
    || addressInfo.address !== LOOPBACK_HOST
    || addressInfo.family !== 'IPv4'
    || addressInfo.port !== requestedPort
  ) {
    throw new Error('listening address does not match the requested loopback socket');
  }
  const context = Object.freeze({ address: LOOPBACK_HOST, family: 'IPv4', port: requestedPort });
  globalThis[LISTENER_CONTEXT_KEY] = context;
  return context;
}

export function clearListenerContext(context) {
  if (context === undefined || globalThis[LISTENER_CONTEXT_KEY] === context) {
    delete globalThis[LISTENER_CONTEXT_KEY];
  }
}

function writeRejected(res) {
  res.statusCode = 403;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store, no-transform');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify({ code: 'EXPORT_FAILED' }));
}

export function createRequestHandler(getHandle, getActualPort) {
  return (req, res) => {
    if (exportRequestRejected(req, getActualPort())) {
      writeRejected(res);
      return;
    }
    const handle = getHandle();
    if (handle === null) {
      res.statusCode = 503;
      res.end();
      return;
    }
    Promise.resolve(handle(req, res)).catch(() => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'private, no-store, no-transform');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(JSON.stringify({ code: 'EXPORT_FAILED' }));
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  };
}

async function main() {
  const dev = process.env.npm_lifecycle_event === 'dev';
  let options;
  try {
    options = parseLauncherArgs(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`start-local: ${error instanceof Error ? error.message : 'invalid arguments'}`);
    process.exit(1);
  }
  process.env.NODE_ENV = dev ? 'development' : 'production';
  const { hostname, port } = options;
  let server = null;
  let published = null;
  let handle = null;
  let actualPort = port;
  try {
    server = createServer(createRequestHandler(() => handle, () => actualPort));
    server.on('clientError', (_error, socket) => {
      socket.destroy();
    });

    const { default: next } = await import('next');
    const app = next({ dev, dir: process.cwd(), hostname, port, httpServer: server });
    await app.prepare();
    handle = app.getRequestHandler();

    await new Promise((resolveListen, rejectListen) => {
      const onError = (error) => rejectListen(error);
      server.once('error', onError);
      server.listen({ host: hostname, port, exclusive: true }, () => {
        server.off('error', onError);
        try {
          const address = server.address();
          published = publishListenerContext(address, port);
          resolveListen();
        } catch (error) {
          rejectListen(error);
        }
      });
    });
    actualPort = port;
    server.on('close', () => {
      clearListenerContext(published);
      published = null;
    });
    server.on('error', (error) => {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'error';
      console.error(`start-local: listener error (${code})`);
    });

    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      if (!server) process.exit(0);
      server.close(() => {
        clearListenerContext(published);
        process.exit(0);
      });
      const timer = setTimeout(() => process.exit(0), 2000);
      timer.unref?.();
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    console.log(`start-local: listening on http://${hostname}:${port} (${dev ? 'development' : 'production'})`);
  } catch (error) {
    clearListenerContext(published);
    published = null;
    if (server) {
      try {
        await new Promise((resolveClose) => server.close(resolveClose));
      } catch {
        // listener never started
      }
    }
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'startup-failed';
    console.error(`start-local: failed to start (${code})`);
    process.exit(1);
  }
}

const entry = process.argv[1] ? resolve(process.argv[1]) : '';
if (entry !== '' && entry === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
