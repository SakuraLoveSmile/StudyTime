'use server';

import { GoneError, editAdoptedCard, handleMarkedCard, writeOwnCard } from '@/lib/srs/card-changes';
import type { HandleHow, HandleResult, OwnCardInput, OwnCardResult } from '@/lib/srs/review-session-types';
import type { DraftEditValues } from '@/lib/view/types';

export async function handleCard(cardId: string, how: HandleHow): Promise<HandleResult> {
  try {
    const result = handleMarkedCard(cardId, how);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, ...(error instanceof GoneError ? { gone: error.what } : {}) };
  }
}

export async function saveCardEdit(cardId: string, values: DraftEditValues): Promise<HandleResult> {
  try {
    const result = editAdoptedCard(cardId, values);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, ...(error instanceof GoneError ? { gone: error.what } : {}) };
  }
}

export async function createOwnCard(input: OwnCardInput): Promise<OwnCardResult> {
  try {
    writeOwnCard(input);
    return { ok: true };
  } catch (error) {
    return { ok: false, ...(error instanceof GoneError ? { gone: error.what } : {}) };
  }
}
