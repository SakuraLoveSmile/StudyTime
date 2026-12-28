import { describe, expect, it } from 'vitest';
import { cardCanSave, normalizeCard, SaveRefused, draftCanSave } from './draft-edit';
import { answerTabs } from './lesson';
import { reviewSource, saidText, markedTitle, stepText } from './review';
import { uuidV4 } from '@/lib/format/uuid';
import type { ReviewCard } from '@/lib/view/types';

const baseCard: ReviewCard = {
  id: 'c', q: 'Q', one: 'A', pts: [], deep: '', followups: [], status: 'adopted', paused: false,
  difficulty: 1, level: 0, where: { kind: 'section', n: 2, title: '原节' },
  quote: { before: '', text: '', after: '', verified: false },
  sourceId: 's', deck: 'D', section: '最后一节', sourceTitle: '资料',
};

describe('P2-09 derive / format rules', () => {
  it('S-FX-03 renders every FX-STEP text exactly', () => {
    expect(stepText({ state: 'rated', rating: 4 }, false)).toBe('上一张评了「秒答」');
    expect(stepText({ state: 'marked' }, false)).toBe('上一张标了「有问题」，复习完再处理');
    expect(stepText({ state: 'marked' }, true)).toBe('上一张标了「有问题」');
    expect(stepText({ state: 'undone', rating: 4 }, false)).toBe('已撤回「秒答」，重新评一次');
    expect(stepText({ state: 'refused' }, false)).toBe('撤不回来了：后来又有别的改动');
    expect(stepText({ state: 'refused-day' }, false)).toBe('撤不回来了：已经过了零点');
    expect(stepText({ state: 'undo-failed' }, false)).toBe('撤回失败，请重试');
    expect(stepText({ state: 'mark-failed' }, false)).toBe('标记失败，请重试');
    expect(stepText({ state: 'mark-stale' }, false)).toBe('刚才那张没标上');
  });

  it('IF-24 formats said states, marked title and own card source line', () => {
    for (const [state, text] of [
      ['edited', '改好了，已放回复习'], ['saved', '改好了'], ['back', '已放回复习'],
      ['paused', '已暂停'], ['deleted', '已删除'], ['gone', '这张卡已经在别处处理过了'],
    ] as const) expect(saidText(state)).toBe(text);
    expect(markedTitle(3)).toBe('3 张卡等你处理');
    expect(reviewSource({ ...baseCard, own: true })).toBe('自己写的 · 资料「原节」');
    expect(reviewSource(baseCard)).toBe('出处：资料 · 第 2 节「原节」');
  });

  it('IF-26 S-FX-23 keeps only tabs that have content', () => {
    expect(answerTabs({ pts: ['a'], deep: 'd' })).toEqual(['one', 'pts', 'deep']);
    expect(answerTabs({ pts: [], deep: 'd' })).toEqual(['one', 'deep']);
    expect(answerTabs({ pts: ['a'], deep: '  ' })).toEqual(['one', 'pts']);
    expect(answerTabs({ pts: [], deep: '' })).toEqual(['one']);
  });

  it('IF-23 S-FX-31 cardCanSave checks required fields per mode', () => {
    const values = { q: 'q', one: 'a', ptsText: '', deep: '', quote: '' };
    expect(cardCanSave(values, false)).toBe(true);
    expect(cardCanSave(values, true)).toBe(false);
    expect(cardCanSave({ ...values, q: '  ' }, false)).toBe(false);
    expect(draftCanSave({ ...values, quote: 'q' })).toBe(true);
    expect(new SaveRefused('保存失败：这张卡已经删掉了').text).toBe('保存失败：这张卡已经删掉了');
  });

  it('IF-23 B-FX-42 normalizeCard keeps stored longer text and rejects growth beyond it', () => {
    const longStored = 'x'.repeat(220);
    const stored = { q: longStored, one: 'a', pts: ['p'], deep: '', quote: 'q' };
    const keep = normalizeCard({ q: longStored, one: 'a', ptsText: 'p', deep: '', quote: 'q' }, stored, true);
    expect(keep?.q).toBe(longStored);
    const grow = normalizeCard({ q: longStored + 'x', one: 'a', ptsText: 'p', deep: '', quote: 'q' }, stored, true);
    expect(grow).toBeNull();
    const missingQuote = normalizeCard({ q: 'q', one: 'a', ptsText: '', deep: '', quote: '' }, null, true);
    expect(missingQuote).toBeNull();
    const own = normalizeCard({ q: 'q', one: 'a', ptsText: 'p1\np2', deep: '', quote: 'ignored' }, null, false);
    expect(own).toEqual({ q: 'q', one: 'a', pts: ['p1', 'p2'], deep: '', quote: '' });
  });

  it('IF-27 uuidV4 returns a random v4 UUID', () => {
    const a = uuidV4();
    const b = uuidV4();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
});
