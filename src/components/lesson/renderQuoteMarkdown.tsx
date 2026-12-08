import type { ReactNode } from 'react';

/**
 * Renders the safe Markdown subset used by SourceQuote with React nodes.
 * Raw HTML, links and images are never interpreted here; prepareQuoteMarkdown
 * removes them before this function runs.
 */

type Block = { kind: 'p'; inline: ReactNode[] } | { kind: 'other'; node: ReactNode };

const INLINE_TOKEN = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|(?<![\p{L}\p{N}_\\])_[^_\n]+_(?![\p{L}\p{N}_]))/u;
const FENCE = /^\s*(```|~~~)/u;
const BLOCKQUOTE = /^\s*>/u;
const LIST_ITEM = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/u;
const INDENTED = /^(?: {4}|\t)/u;

function restoreEscapes(text: string, escapes: string[]): string {
  return text.replace(/\uE000(\d+)\uE001/gu, (_, index: string) => escapes[Number(index)] ?? '');
}

function plainNodes(text: string, keyBase: string, escapes: string[]): ReactNode[] {
  return text.split('\n').flatMap((part, index) => {
    const nodes: ReactNode[] = [];
    if (index > 0) nodes.push(<br key={`${keyBase}-br-${index}`} />);
    if (part) nodes.push(restoreEscapes(part, escapes));
    return nodes;
  });
}

function inlineNodes(text: string, keyBase: string, escapes: string[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = text;
  let index = 0;
  while (rest.length > 0) {
    const match = INLINE_TOKEN.exec(rest);
    if (!match) {
      nodes.push(...plainNodes(rest, `${keyBase}-${index}`, escapes));
      break;
    }
    if (match.index > 0) nodes.push(...plainNodes(rest.slice(0, match.index), `${keyBase}-${index}-p`, escapes));
    const token = match[0];
    const key = `${keyBase}-${index}`;
    if (token.startsWith('`')) {
      nodes.push(<code key={key}>{restoreEscapes(token.slice(1, -1), escapes)}</code>);
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(<strong key={key}>{inlineNodes(token.slice(2, -2), key, escapes)}</strong>);
    } else {
      nodes.push(<em key={key}>{inlineNodes(token.slice(1, -1), key, escapes)}</em>);
    }
    rest = rest.slice(match.index + token.length);
    index += 1;
  }
  return nodes;
}

function isBlockStart(line: string): boolean {
  return FENCE.test(line) || INDENTED.test(line) || BLOCKQUOTE.test(line) || LIST_ITEM.test(line);
}

function parseBlocks(lines: string[], escapes: string[], keyBase: string): Block[] {
  const blocks: Block[] = [];
  let at = 0;
  let key = 0;
  while (at < lines.length) {
    const line = lines[at]!;
    if (!line.trim()) {
      at += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1]!;
      const code: string[] = [];
      at += 1;
      while (at < lines.length && !lines[at]!.trimStart().startsWith(marker)) {
        code.push(lines[at]!);
        at += 1;
      }
      if (at < lines.length) at += 1;
      blocks.push({ kind: 'other', node: <pre key={`${keyBase}-${key}`}><code>{restoreEscapes(code.join('\n'), escapes)}</code></pre> });
      key += 1;
      continue;
    }
    if (INDENTED.test(line)) {
      const code: string[] = [];
      while (at < lines.length && (lines[at] === '' || INDENTED.test(lines[at]!))) {
        code.push(lines[at]!.replace(INDENTED, ''));
        at += 1;
      }
      blocks.push({ kind: 'other', node: <pre key={`${keyBase}-${key}`}><code>{restoreEscapes(code.join('\n').trimEnd(), escapes)}</code></pre> });
      key += 1;
      continue;
    }
    if (BLOCKQUOTE.test(line)) {
      const inner: string[] = [];
      while (at < lines.length && BLOCKQUOTE.test(lines[at]!)) {
        inner.push(lines[at]!.replace(/^\s*>\s?/u, ''));
        at += 1;
      }
      blocks.push({ kind: 'other', node: <blockquote key={`${keyBase}-${key}`}>{parseBlocks(inner, escapes, `${keyBase}-q${key}`).map((block, index) => block.kind === 'p' ? <p key={`${keyBase}-qp-${key}-${index}`}>{block.inline}</p> : block.node)}</blockquote> });
      key += 1;
      continue;
    }
    const list = LIST_ITEM.exec(line);
    if (list) {
      const ordered = Boolean(list[2]);
      const items: string[] = [];
      while (at < lines.length) {
        const match = LIST_ITEM.exec(lines[at]!);
        if (!match || Boolean(match[2]) !== ordered) break;
        items.push(match[3]!);
        at += 1;
      }
      const rendered = items.map((item, index) => <li key={`${keyBase}-li-${key}-${index}`}>{inlineNodes(item, `${keyBase}-li-${key}-${index}`, escapes)}</li>);
      blocks.push({ kind: 'other', node: ordered
        ? <ol key={`${keyBase}-${key}`}>{rendered}</ol>
        : <ul key={`${keyBase}-${key}`}>{rendered}</ul> });
      key += 1;
      continue;
    }
    const paragraph: string[] = [];
    while (at < lines.length && lines[at]!.trim() && !isBlockStart(lines[at]!)) {
      paragraph.push(lines[at]!);
      at += 1;
    }
    blocks.push({ kind: 'p', inline: inlineNodes(paragraph.join('\n'), `${keyBase}-p${key}`, escapes) });
    key += 1;
  }
  return blocks;
}

export function renderQuoteMarkdown(source: string): ReactNode {
  const escapes: string[] = [];
  const protectedSource = source.replace(/\\([\\`*_{}\[\]()#+\-.!>])/gu, (_, character: string) => {
    escapes.push(character);
    return `\uE000${escapes.length - 1}\uE001`;
  });
  const blocks = parseBlocks(protectedSource.split('\n'), escapes, 'q');
  if (blocks.length > 0 && blocks.every((block) => block.kind === 'p')) {
    return blocks.flatMap((block) => block.kind === 'p' ? block.inline : []);
  }
  return blocks.map((block, index) => block.kind === 'p' ? <p key={`q-top-${index}`}>{block.inline}</p> : block.node);
}