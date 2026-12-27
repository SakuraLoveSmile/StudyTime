'use server';

import { getDb } from '@/lib/db/client';
import {
  DeckNameConflictError,
  deleteSource as deleteSourceRow,
  moveSource as moveSourceRow,
  renameDeck as renameDeckRow,
  setCardPaused,
  softDeleteCard,
} from '@/lib/db/repo';
import { deckNameValid } from '@/lib/derive/deck-name';

export type ManageResult =
  | { ok: true }
  | { ok: false; reason: 'failed' | 'conflict' | 'invalid' | 'running' };

/** P1-03: pause/resume one adopted card; scheduling views exclude paused cards. */
export async function pauseCard(cardId: string, paused: boolean): Promise<ManageResult> {
  try {
    const card = setCardPaused(cardId.trim(), paused, getDb());
    return card ? { ok: true } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** P1-03: soft-delete one adopted card after the confirmation dialog. */
export async function deleteCard(sourceId: string, cardId: string): Promise<ManageResult> {
  try {
    const card = softDeleteCard(sourceId.trim(), cardId.trim(), getDb());
    return card ? { ok: true } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** P1-03: rename the current theme; name_key conflicts never merge. */
export async function renameDeck(deckId: string, name: string): Promise<ManageResult> {
  if (!deckNameValid(name)) return { ok: false, reason: 'invalid' };
  try {
    renameDeckRow(deckId.trim(), name, getDb());
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof DeckNameConflictError ? 'conflict' : 'failed' };
  }
}

/** P1-03: move one non-running source to another theme. */
export async function moveSource(sourceId: string, deckId: string): Promise<ManageResult> {
  try {
    moveSourceRow(sourceId.trim(), deckId.trim(), getDb());
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error && error.message === 'source is running' ? 'running' : 'failed' };
  }
}

/** P1-03: hard-delete a non-running source and its cards, reviews, runs and source data. */
export async function deleteSource(sourceId: string): Promise<ManageResult> {
  try {
    deleteSourceRow(sourceId.trim(), getDb());
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error && error.message === 'source is running' ? 'running' : 'failed' };
  }
}