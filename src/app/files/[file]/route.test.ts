// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GET } from './route';

const uuidPdf = '00000000-0000-4000-8000-000000000000.pdf';

function call(file: string): Promise<Response> {
  return GET(new Request(`http://localhost/files/${file}`), { params: Promise.resolve({ file }) });
}

describe('SPEC §5.13 PDF file service', () => {
  it('returns 404 for a non-UUID or nested file name', async () => {
    expect((await call('../shixi.db')).status).toBe(404);
    expect((await call('notes.pdf')).status).toBe(404);
    expect((await call(`${uuidPdf}.pdf`)).status).toBe(404);
  });

  it('returns 404 when the UUID-named PDF is absent', async () => {
    expect((await call(uuidPdf)).status).toBe(404);
  });
});