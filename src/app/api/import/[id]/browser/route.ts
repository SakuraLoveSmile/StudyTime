import { startBrowserAttempt } from '@/lib/distill/browser-attempt';

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  const result = await startBrowserAttempt(id);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ sourceId: result.sourceId, runId: result.runId }, { status: 202 });
}
