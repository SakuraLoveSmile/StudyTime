import { executeFollowup } from '@/lib/distill/followup';

/** P1-02: the follow-up chip asks for one pending draft through a plain POST, not a server action. */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return failed(400);
  }
  if (typeof body !== 'object' || body === null) return failed(400);
  const { sourceId, cardId, question } = body as Record<string, unknown>;
  if (typeof sourceId !== 'string' || typeof cardId !== 'string' || typeof question !== 'string') return failed(400);
  try {
    return Response.json(await executeFollowup(sourceId.trim(), cardId.trim(), question));
  } catch {
    return Response.json({ state: 'failed', reason: 'unexpected' });
  }
}

function failed(status: number): Response {
  return Response.json({ state: 'failed', reason: 'unexpected' }, { status });
}
