import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Fixed source UUID used by the dev PDF lesson fixture (matches the design fixture origin). */
export const PDF_PREVIEW_FIXTURE_SOURCE_ID = '59dd2586-2d71-48e6-9355-d8cd017e2777';

export function fixturePdfPath(name: string): string {
  return join(process.cwd(), 'test', 'fixtures', 'pdf-preview', name);
}

/**
 * Synthetic PDF fixtures are staged into this worktree's gitignored data/files scratch copy;
 * the real user data directory in the primary checkout is never used.
 */
export function stagePdfFixture(pdfName: string, sourceId = PDF_PREVIEW_FIXTURE_SOURCE_ID): string {
  const source = fixturePdfPath(pdfName);
  if (!existsSync(source)) throw new Error(`Missing PDF fixture: ${source}`);
  const directory = join(process.cwd(), 'data', 'files');
  mkdirSync(directory, { recursive: true });
  const target = join(directory, `${sourceId}.pdf`);
  copyFileSync(source, target);
  return target;
}

export function removeStagedPdf(sourceId = PDF_PREVIEW_FIXTURE_SOURCE_ID): void {
  const target = join(process.cwd(), 'data', 'files', `${sourceId}.pdf`);
  rmSync(target, { force: true });
}
