import { IngestError, thinFailure } from './errors';
import { MIN_SOURCE_CHARS } from './extract-web';
import { nonWhitespaceChars } from './normalize';
import { splitByHeadings, type ExtractedSource } from './sections';

/** 统一换行、去掉多余空行。 */
export function cleanPastedText(text: string): string {
  return text
    .replace(/\r\n?/gu, '\n')
    .replace(/[ \t]+$/gmu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

/** 节名取第一行前 12 个字。 */
export function titleOfPastedText(text: string): string {
  const first = text.split('\n').find((line) => line.trim().length > 0) ?? '';
  return Array.from(first.trim()).slice(0, 12).join('');
}

export function extractText(pasted: string): ExtractedSource {
  const text = cleanPastedText(pasted);
  const chars = nonWhitespaceChars(text);
  if (chars < MIN_SOURCE_CHARS) throw new IngestError(thinFailure(chars));
  const title = titleOfPastedText(text);
  return { title, text, chars, sections: splitByHeadings(text, title) };
}