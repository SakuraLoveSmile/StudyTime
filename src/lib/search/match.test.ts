import { describe, expect, it } from 'vitest';
import {
  EXCERPT_BUDGET,
  answerSegments,
  excerptAnswer,
  excerptForMatch,
  literalTokens,
  mapRangeToNodes,
  matchRanges,
  projectDeepText,
} from './match';

describe('IF-03 literal tokens and ranges', () => {
  it('IF-03 trims, splits on Unicode whitespace, case-folds and deduplicates tokens', () => {
    expect(literalTokens('  Cache\u3000Control\t\n缓存\u00a0穿透  ')).toEqual(['cache', 'control', '缓存', '穿透']);
    expect(literalTokens('Cache cache CACHE 缓存 缓存')).toEqual(['cache', '缓存']);
    expect(literalTokens(' \t\n\u3000\u00a0 ')).toEqual([]);
    expect(literalTokens('')).toEqual([]);
  });

  it('IF-03 keeps punctuation literal instead of query syntax', () => {
    expect(literalTokens('C++ "A-B" a-b % _ *')).toEqual(['c++', '"a-b"', 'a-b', '%', '_', '*']);
  });

  it('IF-03 matches case-insensitively with original UTF-16 offsets', () => {
    expect(matchRanges('Cache-Control 缓存穿透', literalTokens('cache 缓存'))).toEqual([
      { start: 0, end: 5 },
      { start: 14, end: 16 },
    ]);
    expect(matchRanges('Été CAFÉ', literalTokens('été café'))).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 8 },
    ]);
  });

  it('IF-03 treats Greek final sigma as the same folded letter', () => {
    expect(matchRanges('ΟΣ ος', literalTokens('ος'))).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 5 },
    ]);
  });

  it('IF-03 prefers the longest match at one position and never overlaps', () => {
    const text = 'Redis 缓存穿透和缓存击穿';
    expect(matchRanges(text, ['缓存', '缓存穿透', '穿透', '缓存击穿'])).toEqual([
      { start: 6, end: 10 },
      { start: 11, end: 15 },
    ]);
    expect(matchRanges('abcd', ['ab', 'cd'])).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });

  it('IF-03 does not split surrogate-pair code points and folds expanding characters safely', () => {
    expect(matchRanges('a😀b😀c', ['😀'])).toEqual([
      { start: 1, end: 3 },
      { start: 4, end: 6 },
    ]);
    expect(matchRanges('𠀀𠀀', ['𠀀'])).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
    expect(matchRanges('İstanbul', ['i'])).toEqual([{ start: 0, end: 1 }]);
    expect(matchRanges('İstanbul', ['stan'])).toEqual([{ start: 1, end: 5 }]);
  });

  it('IF-03 returns no ranges for empty text, empty tokens or misses', () => {
    expect(matchRanges('', ['a'])).toEqual([]);
    expect(matchRanges('abc', [])).toEqual([]);
    expect(matchRanges('abc', ['z'])).toEqual([]);
  });
});

describe('FD6 excerpt window', () => {
  it('FD6 leaves text at or under the 160-code-point budget untouched', () => {
    const text = '😀'.repeat(EXCERPT_BUDGET);
    expect(excerptForMatch(text, [])).toBe(text);
    expect(excerptForMatch('短答案', [])).toBe('短答案');
  });

  it('FD6 centers a later hit on its first position and marks omitted text with ellipses', () => {
    const text = `${'前'.repeat(300)}命中${'后'.repeat(100)}`;
    const excerpt = excerptForMatch(text, [{ start: 300, end: 302 }]);
    expect(excerpt.startsWith('…')).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
    const body = Array.from(excerpt.slice(1, -1));
    expect(body).toHaveLength(EXCERPT_BUDGET);
    expect(body.join('')).toBe(Array.from(text).slice(220, 380).join(''));
    expect(excerpt).toContain('命中');
  });

  it('FD6 keeps a match near the start in the initial window with a trailing ellipsis', () => {
    const text = `${'前'.repeat(10)}命中${'后'.repeat(300)}`;
    const excerpt = excerptForMatch(text, [{ start: 10, end: 12 }]);
    expect(excerpt.startsWith('…')).toBe(false);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(Array.from(excerpt.slice(0, -1))).toHaveLength(EXCERPT_BUDGET);
    expect(excerpt).toContain('命中');
  });

  it('FD6 lets a complete long hit exceed the budget', () => {
    const hit = '命中'.repeat(60);
    const text = `${'前'.repeat(300)}${hit}${'后'.repeat(100)}`;
    const excerpt = excerptForMatch(text, [{ start: 300, end: 300 + hit.length }]);
    expect(excerpt).toContain(hit);
    expect(Array.from(excerpt.replaceAll('…', '')).length).toBeGreaterThan(EXCERPT_BUDGET);
  });

  it('FD6 counts Unicode code points, not UTF-16 units', () => {
    const text = `${'😀'.repeat(200)}命中`;
    const excerpt = excerptForMatch(text, [{ start: 400, end: 402 }]);
    expect(excerpt).toContain('命中');
    expect(excerpt.startsWith('…')).toBe(true);
    expect(Array.from(excerpt.replaceAll('…', '')).length).toBe(EXCERPT_BUDGET);
  });

  it('FD6 truncates long text without a hit from the start', () => {
    const text = '甲'.repeat(200);
    const excerpt = excerptForMatch(text, []);
    expect(excerpt).toBe(`${'甲'.repeat(EXCERPT_BUDGET)}…`);
  });
});

describe('SPEC 5.2 visible answer projection', () => {
  it('SPEC 5.2 removes inline-code delimiter backticks and keeps plain/code nodes', () => {
    const projection = projectDeepText('使用 `useMemo` 和 `useCallback` 缓存');
    expect(projection.text).toBe('使用 useMemo 和 useCallback 缓存');
    expect(projection.nodes.map((node) => [node.kind, node.text])).toEqual([
      ['plain', '使用 '],
      ['code', 'useMemo'],
      ['plain', ' 和 '],
      ['code', 'useCallback'],
      ['plain', ' 缓存'],
    ]);
    expect(projection.nodes.map((node) => projection.text.slice(node.start, node.end))).toEqual(
      projection.nodes.map((node) => node.text),
    );
  });

  it('SPEC 5.2 keeps unmatched literal backticks and empty pairs', () => {
    expect(projectDeepText('只有 ` 一个反引号').text).toBe('只有 ` 一个反引号');
    expect(projectDeepText('a``b').text).toBe('a``b');
    expect(projectDeepText('`a`b`').text).toBe('ab`');
  });

  it('SPEC 5.2 maps a range crossing plain text and inline code into both nodes', () => {
    const projection = projectDeepText('前`代码`后');
    expect(projection.text).toBe('前代码后');
    const ranges = matchRanges(projection.text, ['码后']);
    expect(ranges).toEqual([{ start: 2, end: 4 }]);
    expect(mapRangeToNodes(ranges[0]!, projection)).toEqual([
      { kind: 'code', nodeIndex: 1, start: 1, end: 2 },
      { kind: 'plain', nodeIndex: 2, start: 0, end: 1 },
    ]);
  });

  it('SPEC 5.2 lists answer segments as one-liner, each point, then visible deep text', () => {
    const segments = answerSegments({ one: '一句话', pts: ['要点一', '要点二'], deep: '深`代码`挖' });
    expect(segments.map((segment) => [segment.tab, segment.index, segment.text])).toEqual([
      ['one', 0, '一句话'],
      ['pts', 0, '要点一'],
      ['pts', 1, '要点二'],
      ['deep', 0, '深代码挖'],
    ]);
  });

  it('SPEC 5.2 picks the first matching answer part, otherwise the one-liner', () => {
    const answer = { one: '一句话 Alpha', pts: ['要点 Beta', '要点 Gamma'], deep: '深挖 `Delta`' };
    expect(excerptAnswer(answer, literalTokens('beta'))).toEqual({ text: '要点 Beta', tab: 'pts' });
    expect(excerptAnswer(answer, literalTokens('delta'))).toEqual({ text: '深挖 Delta', tab: 'deep' });
    expect(excerptAnswer(answer, literalTokens('alpha'))).toEqual({ text: '一句话 Alpha', tab: 'one' });
    expect(excerptAnswer(answer, literalTokens('missing'))).toEqual({ text: '一句话 Alpha', tab: 'one' });
  });
});
