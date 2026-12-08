'use server';

import { executeFollowup } from '@/lib/distill/followup';
import type { FollowupActionResult } from '@/lib/followup/types';

/** P1-02: one follow-up chip asks the server for one pending draft. */
export async function generateFollowupDraft(
  sourceId: string,
  cardId: string,
  question: string,
): Promise<FollowupActionResult> {
  try {
    return await executeFollowup(sourceId.trim(), cardId.trim(), question);
  } catch {
    return { state: 'failed', reason: 'unexpected' };
  }
}
