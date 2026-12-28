'use server';

import { GoneError, editAdoptedCard, handleMarkedCard, writeOwnCard } from '@/lib/srs/card-changes';
import type { HandleHow, HandleResult, OwnCardInput, OwnCardResult } from '@/lib/srs/review-session-types';
import type { DraftEditValues } from '@/lib/view/types';

const HANDLE_HOWS: readonly HandleHow[] = ['back', 'paused', 'deleted'];

function isHandleHow(value: unknown): value is HandleHow {
  return typeof value === 'string' && (HANDLE_HOWS as readonly string[]).includes(value);
}

function isDraftValues(value: unknown): value is DraftEditValues {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.q === 'string' && typeof v.one === 'string' && typeof v.ptsText === 'string' &&
    typeof v.deep === 'string' && typeof v.quote === 'string';
}

export async function handleCard(cardId: string, how: HandleHow): Promise<HandleResult> {
  if (typeof cardId !== 'string' || cardId.trim().length === 0 || !isHandleHow(how)) {
    return { ok: false };
  }
  try {
    const result = handleMarkedCard(cardId.trim(), how);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, ...(error instanceof GoneError ? { gone: error.what } : {}) };
  }
}

export async function saveCardEdit(cardId: string, values: DraftEditValues): Promise<HandleResult> {
  if (typeof cardId !== 'string' || cardId.trim().length === 0 || !isDraftValues(values)) {
    return { ok: false };
  }
  try {
    const result = editAdoptedCard(cardId.trim(), values);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, ...(error instanceof GoneError ? { gone: error.what } : {}) };
  }
}

export async function createOwnCard(input: OwnCardInput): Promise<OwnCardResult> {
  if (!input || typeof input !== 'object' || typeof input.id !== 'string' ||
      typeof input.sourceId !== 'string' || input.sourceId.trim().length === 0 ||
      typeof input.sectionId !== 'string' || input.sectionId.trim().length === 0 ||
      !isDraftValues(input.values)) {
    return { ok: false };
  }
  try {
    writeOwnCard(input);
    return { ok: true };
  } catch (error) {
    return { ok: false, ...(error instanceof GoneError ? { gone: error.what } : {}) };
  }
}
