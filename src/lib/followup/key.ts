/** P1-02 stable chip identity: card id + NFKC/whitespace/case-folded question. */
export function normalizeFollowupQuestion(question: string): string {
  return question.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function followupKey(cardId: string, question: string): string {
  return `${cardId}\u0000${normalizeFollowupQuestion(question)}`;
}

export function fullFollowupKey(sourceId: string, cardId: string, question: string): string {
  return `${sourceId}\u0000${followupKey(cardId, question)}`;
}
