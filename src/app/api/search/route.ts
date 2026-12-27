import { searchCards } from '@/lib/db/search-repo';
import { ensureStartup } from '@/lib/view/live';
import type { SearchHit } from '@/lib/search/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_QUERY_UNITS = 180;
const NO_STORE = { 'Cache-Control': 'no-store' };

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalidQuery' }, 400);
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: 'invalidQuery' }, 400);
  }
  const query = (body as { query?: unknown }).query;
  if (typeof query !== 'string' || query.length > MAX_QUERY_UNITS) {
    return json({ error: 'invalidQuery' }, 400);
  }
  if (query.trim().length === 0) {
    return json({ hits: [] });
  }
  try {
    ensureStartup();
    const hits: SearchHit[] = searchCards(query);
    return json({ hits });
  } catch {
    return json({ error: 'searchFailed' }, 500);
  }
}
