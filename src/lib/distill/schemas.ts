import { z } from 'zod/v4';

export const classifySchema = z.object({
  material: z.enum(['qa', 'article']),
  deckName: z.string().min(1).max(12),
  questionCount: z.number().int().min(0),
});

const cardFields = {
  q: z.string().min(1),
  one: z.string().min(1).max(120),
  pts: z.array(z.string().min(1).max(40)).min(3).max(6),
  deep: z.string().min(1).max(200),
  followups: z.array(z.string().min(1)).max(3),
  difficulty: z.number().int().min(1).max(3),
  kind: z.enum(['qa', 'fact']),
  quote: z.string().min(1).max(120),
};

export const distillSchema = z.object({
  cards: z.array(z.object({ ...cardFields, sectionIdx: z.number().int().min(1) })),
});

export const followupSchema = z.object({
  card: z.object(cardFields),
});

export const lessonSchema = z.object({
  summary: z.array(z.string().min(1).max(40)).length(3),
  sections: z.array(z.object({
    title: z.string().min(1).max(8),
    cardIds: z.array(z.string().min(1)),
  })).min(3).max(8),
});

export type ClassifyOutput = z.infer<typeof classifySchema>;
export type DistillOutput = z.infer<typeof distillSchema>;
export type DistillCard = DistillOutput['cards'][number];
export type FollowupOutput = z.infer<typeof followupSchema>;
export type FollowupCard = FollowupOutput['card'];
export type LessonOutput = z.infer<typeof lessonSchema>;
