import { describe, expect, it } from 'vitest';
import { matchQuote, type TextRun } from './quote-match';

const known = { kind: 'known' as const, page: 3 };
const quote = (text: string, before = '', after = '', verified = true) => ({ text, before, after, verified });

describe('matchQuote (IF-04, ARCHITECTURE §6.1, B-04)', () => {
  it('maps a cross-run needle back to each original run interval', () => {
    const runs: TextRun[] = [
      { text: '原文：' },
      { text: 'AQS 用状态位和' },
      { text: '等待队列实现' },
      { text: '独占与共享同步器。' },
    ];
    expect(matchQuote(runs, quote('AQS 用状态位和等待队列实现独占与共享同步器。', '原文：'), known)).toEqual([
      { runIndex: 1, start: 0, end: 9 },
      { runIndex: 2, start: 0, end: 6 },
      { runIndex: 3, start: 0, end: 9 },
    ]);
  });

  it('maps a grapheme cluster spanning runs (Cafe + combining acute -> Café) to both spans', () => {
    const runs: TextRun[] = [{ text: 'Cafe' }, { text: '\u0301' }];
    expect(matchQuote(runs, quote('Café'), known)).toEqual([
      { runIndex: 0, start: 0, end: 4 },
      { runIndex: 1, start: 0, end: 1 },
    ]);
    // Only the accented cluster maps to both spans.
    const page: TextRun[] = [{ text: 'x Caf' }, { text: 'e\u0301 y' }];
    expect(matchQuote(page, quote('Café'), known)).toEqual([
      { runIndex: 0, start: 2, end: 5 },
      { runIndex: 1, start: 0, end: 2 },
    ]);
  });

  it('joins hasEOL with a newline and never inserts spaces between unmarked runs', () => {
    expect(matchQuote([{ text: 'alpha', hasEOL: true }, { text: 'beta' }], quote('alpha beta'), known)).toEqual([
      { runIndex: 0, start: 0, end: 5 },
      { runIndex: 1, start: 0, end: 4 },
    ]);
    expect(matchQuote([{ text: 'alpha' }, { text: 'beta' }], quote('alphabeta'), known)).toEqual([
      { runIndex: 0, start: 0, end: 5 },
      { runIndex: 1, start: 0, end: 4 },
    ]);
    expect(matchQuote([{ text: 'alpha' }, { text: 'beta' }], quote('alpha beta'), known)).toBeNull();
    // Empty hard-break items still create an EOL boundary.
    expect(matchQuote([{ text: 'alpha' }, { text: '', hasEOL: true }, { text: 'beta' }], quote('alpha beta'), known)).toEqual([
      { runIndex: 0, start: 0, end: 5 },
      { runIndex: 2, start: 0, end: 4 },
    ]);
  });

  it('collapses contiguous Unicode whitespace and maps the collapsed space to all contributing spans', () => {
    const runs: TextRun[] = [{ text: 'a' }, { text: ' \t', hasEOL: true }, { text: '\u3000 b' }];
    expect(matchQuote(runs, quote('a b'), known)).toEqual([
      { runIndex: 0, start: 0, end: 1 },
      { runIndex: 1, start: 0, end: 2 },
      { runIndex: 2, start: 0, end: 3 },
    ]);
    expect(matchQuote(runs, quote('a  b'), known)).toEqual([
      { runIndex: 0, start: 0, end: 1 },
      { runIndex: 1, start: 0, end: 2 },
      { runIndex: 2, start: 0, end: 3 },
    ]);
  });

  it('normalizes NFC and whitespace on needle and context but preserves case and punctuation', () => {
    const runs: TextRun[] = [{ text: '  Cafe\u0301  ' }, { text: 'AQS. ' }];
    expect(matchQuote(runs, quote('Café AQS.', '', '', true), known)).toEqual([
      { runIndex: 0, start: 2, end: 9 },
      { runIndex: 1, start: 0, end: 4 },
    ]);
    expect(matchQuote(runs, quote('café AQS.'), known)).toBeNull();
    expect(matchQuote(runs, quote('Café aqs.'), known)).toBeNull();
    expect(matchQuote(runs, quote('Café AQS'), known)).toEqual([
      { runIndex: 0, start: 2, end: 9 },
      { runIndex: 1, start: 0, end: 3 },
    ]);
  });

  it('requires a unique verified match; rejects unknown/invalid locations, unverified and empty quotes', () => {
    const runs: TextRun[] = [{ text: '目标句。 目标句。' }];
    expect(matchQuote(runs, quote('目标句。'), known)).toBeNull();
    expect(matchQuote(runs, quote('目标句。'), { kind: 'unknown' })).toBeNull();
    expect(matchQuote(runs, quote('目标句。'), { kind: 'invalid' })).toBeNull();
    expect(matchQuote(runs, quote('目标句。', '目标句。', '目标句。'), known)).toBeNull();
    expect(matchQuote(runs, quote('目标句。', '', '', false), known)).toBeNull();
    expect(matchQuote(runs, quote('   '), known)).toBeNull();
    expect(matchQuote(runs, quote('不存在'), known)).toBeNull();
  });

  it('resolves repeated occurrences with left suffix / right prefix and rejects opposing sides', () => {
    const runs: TextRun[] = [{ text: '前文甲。目标句。后文乙。 前文丙。目标句。后文丁。' }];
    expect(matchQuote(runs, quote('目标句。', '前文甲。', '后文乙。'), known)).toEqual([
      { runIndex: 0, start: 4, end: 8 },
    ]);
    expect(matchQuote(runs, quote('目标句。', '前文甲。', ''), known)).toEqual([
      { runIndex: 0, start: 4, end: 8 },
    ]);
    expect(matchQuote(runs, quote('目标句。', '', '后文丁。'), known)).toEqual([
      { runIndex: 0, start: 17, end: 21 },
    ]);
    expect(matchQuote(runs, quote('目标句。', '前文丙。', '后文乙。'), known)).toBeNull();
    // A single normalized whitespace at the join is ignored, but only one.
    const spaced: TextRun[] = [{ text: '左 目标句。 右' }];
    expect(matchQuote(spaced, quote('目标句。', '左', '右'), known)).toEqual([{ runIndex: 0, start: 2, end: 6 }]);
  });
});

describe('matchQuote boundary and ingest-verification counterexamples (B-04)', () => {
  it('never folds case or punctuation from old tolerant ingest rules', () => {
    expect(matchQuote([{ text: 'AQS 用状态位。' }], quote('aqs 用状态位。'), known)).toBeNull();
    expect(matchQuote([{ text: 'AQS 用状态位。' }], quote('AQS 用状态位.'), known)).toBeNull();
    expect(matchQuote([{ text: 'AQS 用状态位。' }], quote('AQS 用状态位！'), known)).toBeNull();
  });

  it('never matches a fragment spanning two separate pages', () => {
    const page3: TextRun[] = [{ text: '对照：同步器只负责协作；具体条件由子类定义。' }];
    const page4: TextRun[] = [{ text: '3.2 线程池的工作流程' }];
    const spanning = quote('子类定义。3.2 线程池');
    expect(matchQuote(page3, spanning, known)).toBeNull();
    expect(matchQuote(page4, spanning, known)).toBeNull();
  });

  it('requires both sides to agree on one occurrence and accepts a single normalized join space', () => {
    const single: TextRun[] = [{ text: '前文甲。目标句。 后文乙。' }, { text: '' }];
    expect(matchQuote(single, quote('目标句。', '前文甲。', '后文乙。'), known)).toEqual([{ runIndex: 0, start: 4, end: 8 }]);
    const text = '前文甲。目标句。 后文乙。 前文甲。目标句。 后文丁。';
    const runs: TextRun[] = [{ text }, { text: '' }];
    expect(matchQuote(runs, quote('目标句。', '前文甲。', '后文丙。'), known)).toBeNull();
    expect(matchQuote(runs, quote('目标句。', '前文甲。', '后文丁。'), known)).toEqual([
      { runIndex: 0, start: text.indexOf('目标句。', 10), end: text.indexOf('目标句。', 10) + 4 },
    ]);
  });
});
