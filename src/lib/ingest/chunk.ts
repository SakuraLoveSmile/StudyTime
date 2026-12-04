import type { Section } from './sections';

/** 每块最多 6,000 个字符（计划步骤 5）。 */
export const MAX_CHUNK_CHARS = 6000;

export interface Chunk {
  /** 全文里的第几块，从 1 开始。 */
  idx: number;
  sectionIdx: number;
  text: string;
  pageStart?: number;
  pageEnd?: number;
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}

function packParagraphs(paragraphs: string[], maxChars: number): string[] {
  const chunks: string[] = [];
  let current = '';
  const flush = () => {
    const text = current.trim();
    if (text) chunks.push(text);
    current = '';
  };
  for (const paragraph of paragraphs) {
    if (paragraph.length > maxChars) {
      flush();
      for (let at = 0; at < paragraph.length; at += maxChars) {
        const piece = paragraph.slice(at, at + maxChars).trim();
        if (piece) chunks.push(piece);
      }
      continue;
    }
    if (current.length === 0) current = paragraph;
    else if (current.length + 2 + paragraph.length <= maxChars) current += `\n\n${paragraph}`;
    else {
      flush();
      current = paragraph;
    }
  }
  flush();
  return chunks;
}

/** 按节切块，长节按段落再切；每块带节号与页码范围（计划步骤 5）。 */
export function chunkSections(text: string, sections: Section[], maxChars = MAX_CHUNK_CHARS): Chunk[] {
  const chunks: Chunk[] = [];
  for (const section of sections) {
    const sectionText = text.slice(section.start, section.end);
    for (const piece of packParagraphs(splitParagraphs(sectionText), maxChars)) {
      chunks.push({
        idx: chunks.length + 1,
        sectionIdx: section.idx,
        text: piece,
        pageStart: section.pageStart,
        pageEnd: section.pageEnd,
      });
    }
  }
  return chunks;
}