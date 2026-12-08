import { getDb } from '@/lib/db/client';
import { getSource } from '@/lib/db/repo';
import { subscribeImport } from '@/lib/distill/jobs';
import { getImportView } from '@/lib/view/live-import';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (!getSource(id, getDb())) return new Response('Not found', { status: 404 });
  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe: (() => void) | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string) => {
        if (closed) return;
        controller.enqueue(encoder.encode(event));
      };
      const close = () => {
        if (closed) return;
        closed = true;
        unsubscribe?.();
        if (heartbeat) clearInterval(heartbeat);
        try { controller.close(); } catch { /* already closed */ }
      };
      const push = () => {
        if (closed) return;
        const view = getImportView(id);
        send(`data: ${JSON.stringify(view)}\n\n`);
        if (view.phase !== 'running') close();
      };

      push();
      if (closed) return;
      unsubscribe = subscribeImport(id, push);
      // Re-check after subscribing to close the race where the job ended first.
      push();
      heartbeat = setInterval(() => {
        if (closed) return;
        send(': ping\n\n');
        push();
      }, 15_000);
      request.signal.addEventListener('abort', close);
    },
    cancel() {
      closed = true;
      unsubscribe?.();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}