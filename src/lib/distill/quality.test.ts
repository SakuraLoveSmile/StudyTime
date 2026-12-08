import { describe, expect, it } from 'vitest';
import { distillUser, SYSTEM_DISTILL } from './prompts';
import { distillSchema } from './schemas';

function card(one: string) {
  return {
    q: '问题', one, pts: ['甲', '乙', '丙'], deep: '说明', followups: [],
    difficulty: 1, kind: 'fact' as const, quote: '引用', sectionIdx: 1,
  };
}

describe('richer one-sentence answers', () => {
  it('accepts a one-sentence answer up to 120 characters and rejects longer', () => {
    expect(distillSchema.safeParse({ cards: [card('x'.repeat(120))] }).success).toBe(true);
    expect(distillSchema.safeParse({ cards: [card('x'.repeat(121))] }).success).toBe(false);
  });

  it('asks for flexible one lengths and splitting two-question cards', () => {
    expect(SYSTEM_DISTILL).toContain('120');
    expect(SYSTEM_DISTILL).toContain('两问');
    expect(SYSTEM_DISTILL).toContain('拆成两张');
    expect(SYSTEM_DISTILL).toContain('不得名词堆砌');
    const user = distillUser(1, '基础', '正文', 2);
    expect(user).toContain('120');
    expect(user).toContain('两问');
  });

  it('forbids titles, links and jump sentences in quotes', () => {
    expect(SYSTEM_DISTILL).toContain('完整正文句子');
    expect(SYSTEM_DISTILL).toContain('标题');
    expect(SYSTEM_DISTILL).toContain('跳转');
    expect(SYSTEM_DISTILL).toContain('链接');
    expect(SYSTEM_DISTILL).toContain('先确认 quote 能直接支撑 one');
    expect(SYSTEM_DISTILL).toContain('干净句首');
    expect(SYSTEM_DISTILL).toContain('png）');
    expect(SYSTEM_DISTILL).toContain('句末结束');
    const user = distillUser(1, '基础', '正文', 2);
    expect(user).toContain('完整正文句子');
    expect(user).toContain('跳转');
    expect(user).toContain('干净句首');
  });
});
describe('knowledge-only card rule', () => {
  it('forbids material metadata cards and non-knowledge filler', () => {
    expect(SYSTEM_DISTILL).toContain('元信息');
    expect(SYSTEM_DISTILL).toContain('篇幅');
    expect(SYSTEM_DISTILL).toContain('题量');
    expect(SYSTEM_DISTILL).toContain('免责声明');
    expect(SYSTEM_DISTILL).toContain('领域知识');
    expect(SYSTEM_DISTILL).toContain('不得为了凑');
    const user = distillUser(1, '基础', '正文', 2);
    expect(user).toContain('元信息');
  });
});
