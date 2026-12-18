import type { SearchAnswerTab } from '@/lib/search/types';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const CONTEXT_PREFIX = 'shixi.search.context.';
const INDEX_KEY = 'shixi.search.index';
const ACTIVE_KEY = 'shixi.search.active';
const HISTORY_KEY = '__shixiSearchToken';
const MAX_CONTEXTS = 24;
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface SearchReturnContext {
  query: string;
  targetSourceId: string;
  targetCardId: string;
  filterSourceId: string | null;
  answerTab: SearchAnswerTab;
  scrollY: number;
  savedAt: number;
}

function getStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function getHistoryState(): Record<string, unknown> | null {
  try {
    if (typeof window === 'undefined') return null;
    const state: unknown = window.history.state;
    return state && typeof state === 'object' && !Array.isArray(state) ? state as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function setHistoryToken(token: string): void {
  try {
    if (typeof window === 'undefined') return;
    const state = { ...(getHistoryState() ?? {}) };
    state[HISTORY_KEY] = token;
    window.history.replaceState(state, '', window.location.href);
  } catch {
    /* history unavailable */
  }
}

function clearHistoryToken(): void {
  try {
    if (typeof window === 'undefined') return;
    const state = getHistoryState();
    if (!state || !Object.hasOwn(state, HISTORY_KEY)) return;
    const next = { ...state };
    delete next[HISTORY_KEY];
    window.history.replaceState(next, '', window.location.href);
  } catch {
    /* history unavailable */
  }
}

export function isValidSearchToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

export function newSearchToken(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  let token = '';
  while (token.length < 32) token += Math.floor(Math.random() * 36).toString(36);
  return token;
}

function readIndex(storage: Storage): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(INDEX_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function pruneIndex(storage: Storage, keep: string): void {
  const previous = readIndex(storage).filter((token) => token !== keep);
  const next = [keep, ...previous];
  while (next.length > MAX_CONTEXTS) {
    const removed = next.pop();
    if (removed) storage.removeItem(CONTEXT_PREFIX + removed);
  }
  try {
    storage.setItem(INDEX_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

function isAnswerTab(value: unknown): value is SearchAnswerTab {
  return value === 'one' || value === 'pts' || value === 'deep';
}

export function readReturnContext(token: string): SearchReturnContext | null {
  if (!isValidSearchToken(token)) return null;
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONTEXT_PREFIX + token);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SearchReturnContext> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.query !== 'string' || parsed.query.trim().length === 0) return null;
    if (typeof parsed.targetSourceId !== 'string' || typeof parsed.targetCardId !== 'string') return null;
    if (parsed.filterSourceId !== null && parsed.filterSourceId !== undefined && typeof parsed.filterSourceId !== 'string') return null;
    if (!isAnswerTab(parsed.answerTab)) return null;
    if (typeof parsed.scrollY !== 'number' || !Number.isFinite(parsed.scrollY) || parsed.scrollY < 0) return null;
    if (typeof parsed.savedAt !== 'number' || !Number.isFinite(parsed.savedAt)) return null;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) return null;
    return {
      query: parsed.query,
      targetSourceId: parsed.targetSourceId,
      targetCardId: parsed.targetCardId,
      filterSourceId: typeof parsed.filterSourceId === 'string' ? parsed.filterSourceId : null,
      answerTab: parsed.answerTab,
      scrollY: parsed.scrollY,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function storeReturnContext(token: string, context: Omit<SearchReturnContext, 'savedAt'>): void {
  if (!isValidSearchToken(token)) return;
  const storage = getStorage();
  if (!storage) return;
  const record: SearchReturnContext = { ...context, savedAt: Date.now() };
  try {
    storage.setItem(CONTEXT_PREFIX + token, JSON.stringify(record));
    pruneIndex(storage, token);
    storage.setItem(ACTIVE_KEY, token);
  } catch {
    /* storage unavailable */
  }
  setHistoryToken(token);
}

export function setActiveReturnToken(token: string): void {
  if (!isValidSearchToken(token)) return;
  try {
    getStorage()?.setItem(ACTIVE_KEY, token);
  } catch {
    /* storage unavailable */
  }
}

/** Return the pending tab return token once, preferring the current history entry. */
export function takePendingReturnToken(): string | null {
  const state = getHistoryState();
  const historyToken = state && isValidSearchToken(state[HISTORY_KEY]) ? state[HISTORY_KEY] : null;
  clearHistoryToken();
  const storage = getStorage();
  let activeToken: string | null = null;
  try {
    const active = storage?.getItem(ACTIVE_KEY) ?? null;
    activeToken = isValidSearchToken(active) ? active : null;
    storage?.removeItem(ACTIVE_KEY);
  } catch {
    /* storage unavailable */
  }
  return historyToken ?? activeToken;
}
