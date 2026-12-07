import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const PDF_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/i;

/** Only UUID-named PDFs under data/files are served (OD2). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await context.params;
  if (!PDF_NAME.test(file)) return new Response('Not found', { status: 404 });
  try {
    const data = await readFile(join(process.cwd(), 'data', 'files', file));
    return new Response(data, {
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(data.byteLength),
        'content-disposition': 'inline',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}