import { ExportError, generateExport } from '@/lib/export/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LISTENER_CONTEXT_KEY = Symbol.for('shixi.export.listener');
const ERROR_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
} as const;
const ALLOWED_ERROR_STATUSES = new Set([400, 403, 404, 405, 409, 413, 500, 504]);

interface TrustedContext {
  address: '127.0.0.1';
  family: 'IPv4';
  port: number;
}

function errorResponse(status: number): Response {
  return new Response(JSON.stringify({ code: 'EXPORT_FAILED' }), {
    status,
    headers: ERROR_HEADERS,
  });
}

function readTrustedContext(): TrustedContext | null {
  const store = globalThis as unknown as Record<symbol, unknown>;
  const value = store[LISTENER_CONTEXT_KEY];
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.address !== '127.0.0.1' || candidate.family !== 'IPv4') return null;
  const port = candidate.port;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { address: '127.0.0.1', family: 'IPv4', port };
}

function singleHeader(headers: Headers, name: string): string | null {
  const value = headers.get(name);
  if (value === null || value.length === 0) return null;
  if (value !== value.trim() || value.includes(',') || /\s/.test(value)) return null;
  return value;
}

function matchingPair(headers: Headers, port: number): { host: string; origin: string } | null {
  const host = singleHeader(headers, 'host');
  const origin = singleHeader(headers, 'origin');
  if (host === null || origin === null) return null;
  const suffix = port === 80 ? '' : `:${port}`;
  const pairs = [
    { host: `localhost${suffix}`, origin: `http://localhost${suffix}` },
    { host: `127.0.0.1${suffix}`, origin: `http://127.0.0.1${suffix}` },
  ];
  const match = pairs.find((pair) => pair.host === host && pair.origin === origin);
  return match ? { host: match.host, origin: match.origin } : null;
}

function hasProxyMetadata(headers: Headers, context: TrustedContext, expectedHost: string): boolean {
  if (headers.has('forwarded')) return true;
  const names: string[] = [];
  headers.forEach((_value, key) => {
    if (key.toLowerCase().startsWith('x-forwarded-')) names.push(key.toLowerCase());
  });
  if (names.length === 0) return false;
  // Next's server adds this exact internal quartet when the caller supplied none; caller-supplied
  // proxy metadata is rejected at the loopback HTTP listener before reaching Next.
  const internal = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-port', 'x-forwarded-proto'];
  if (names.length !== internal.length || !internal.every((name) => names.includes(name))) return true;
  if (singleHeader(headers, 'x-forwarded-host') !== expectedHost) return true;
  if (singleHeader(headers, 'x-forwarded-port') !== String(context.port)) return true;
  if (singleHeader(headers, 'x-forwarded-proto') !== 'http') return true;
  const forwardedFor = singleHeader(headers, 'x-forwarded-for');
  if (forwardedFor !== '127.0.0.1' && forwardedFor !== '::ffff:127.0.0.1') return true;
  return false;
}

async function hasRequestBody(request: Request): Promise<boolean> {
  if (request.headers.has('transfer-encoding')) return true;
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null && contentLength !== '0') return true;
  if (request.body === null) return false;
  const reader = request.body.getReader();
  try {
    const first = await reader.read();
    return !first.done && (first.value?.byteLength ?? 0) > 0;
  } catch {
    return true;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // stream already closed or disturbed
    }
  }
}

async function guardFailure(request: Request, kind: unknown): Promise<number | null> {
  if (request.method !== 'POST') return 405;
  if (kind !== 'backup' && kind !== 'csv') return 404;
  if (request.url.includes('?')) return 400;
  if (await hasRequestBody(request)) return 400;
  const context = readTrustedContext();
  if (!context) return 403;
  const pair = matchingPair(request.headers, context.port);
  if (!pair) return 400;
  if (hasProxyMetadata(request.headers, context, pair.host)) return 403;
  if (request.headers.get('x-shixi-export') !== '1') return 403;
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') return 403;
  return null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ kind: string }> },
): Promise<Response> {
  try {
    const { kind } = await context.params;
    const failure = await guardFailure(request, kind);
    if (failure !== null) return errorResponse(failure);
    if (kind !== 'backup' && kind !== 'csv') return errorResponse(404);
    const file = await generateExport(kind, request.signal);
    const expectedMime = kind === 'backup' ? 'application/zip' : 'text/csv; charset=utf-8';
    const expectedName = kind === 'backup'
      ? /^shixi-backup-\d{8}T\d{6}Z\.zip$/
      : /^shixi-anki-\d{8}T\d{6}Z\.csv$/;
    if (
      file.mime !== expectedMime
      || !expectedName.test(file.filename)
      || !/^[0-9a-f]{64}$/.test(file.sha256)
      || file.byteLength !== file.bytes.byteLength
      || file.byteLength === 0
    ) {
      return errorResponse(500);
    }
    return new Response(file.bytes as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': file.mime,
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'X-Shixi-Bytes': String(file.byteLength),
        'X-Shixi-SHA256': file.sha256,
        'Cache-Control': 'private, no-store, no-transform',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof ExportError) {
      return errorResponse(ALLOWED_ERROR_STATUSES.has(error.status) ? error.status : 500);
    }
    return errorResponse(500);
  }
}

export async function GET(
  _request: Request,
  _context: { params: Promise<{ kind: string }> },
): Promise<Response> {
  void _request;
  void _context;
  return errorResponse(405);
}

export async function PUT(
  _request: Request,
  _context: { params: Promise<{ kind: string }> },
): Promise<Response> {
  void _request;
  void _context;
  return errorResponse(405);
}

export async function PATCH(
  _request: Request,
  _context: { params: Promise<{ kind: string }> },
): Promise<Response> {
  void _request;
  void _context;
  return errorResponse(405);
}

export async function DELETE(
  _request: Request,
  _context: { params: Promise<{ kind: string }> },
): Promise<Response> {
  void _request;
  void _context;
  return errorResponse(405);
}

export async function OPTIONS(
  _request: Request,
  _context: { params: Promise<{ kind: string }> },
): Promise<Response> {
  void _request;
  void _context;
  return errorResponse(405);
}

export async function HEAD(
  _request: Request,
  _context: { params: Promise<{ kind: string }> },
): Promise<Response> {
  void _request;
  void _context;
  return errorResponse(405);
}
