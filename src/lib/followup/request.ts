import type { FollowupActionResult } from './types';

/** P1-02: one follow-up chip asks the route handler for one pending draft, off the server-action queue. */
export async function requestFollowupDraft(
  sourceId: string,
  cardId: string,
  question: string,
): Promise<FollowupActionResult> {
  const response = await fetch('/api/followups', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sourceId, cardId, question }),
  });
  if (!response.ok) throw new Error(`follow-up request failed: ${response.status}`);
  return await response.json() as FollowupActionResult;
}
