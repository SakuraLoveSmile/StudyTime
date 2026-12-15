import { listAvailableModels } from '@/lib/distill/client';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    const models = await listAvailableModels();
    return Response.json({ ok: true, models });
  } catch {
    return Response.json({ ok: false, error: 'fetchFailed' }, { status: 502 });
  }
}
