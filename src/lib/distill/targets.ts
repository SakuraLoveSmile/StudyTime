import type { Material } from '@/lib/view/types';

export type CardSize = 'small' | 'standard' | 'large';
export const MAX_CARDS_PER_IMPORT = 80;

export interface TargetInput {
  material: Material;
  size: CardSize;
  chars: number;
  questionCount: number;
  sectionCount: number;
}

/** SPEC §5.8 的卡片数量目标；样例 6,214 字 / 30 题 / 标准 = 34 张。 */
export function totalTarget(input: TargetInput): number {
  const { material, size, chars, questionCount, sectionCount } = input;
  let target: number;
  if (material === 'qa') {
    const questions = size === 'small' ? Math.round(questionCount / 2) : questionCount;
    const facts = size === 'large'
      ? Math.round(chars / 800)
      : size === 'small' ? Math.round(chars / 1500) : Math.round(chars / 1500);
    target = questions + facts;
  } else {
    const per = size === 'small' ? 1000 : size === 'standard' ? 500 : 300;
    target = Math.round(chars / per);
    if (size === 'standard') target = Math.max(target, sectionCount);
  }
  return Math.min(MAX_CARDS_PER_IMPORT, Math.max(0, target));
}

/** 按块长度分配目标；每块至少 1 张，总上限已由 totalTarget 压低。 */
export function chunkTarget(overall: number, chunkChars: number, totalChars: number): number {
  if (overall <= 0 || chunkChars <= 0 || totalChars <= 0) return 0;
  return Math.max(1, Math.round(overall * chunkChars / totalChars));
}