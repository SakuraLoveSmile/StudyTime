import { DEFAULT_MODEL } from '@/lib/settings/schema';

export { DEFAULT_MODEL };
export const DEFAULT_BASE_URL = 'http://127.0.0.1:3425/v1';
export const MAX_RETRIES = 3;
export const DISTILL_CONCURRENCY = 4;

export const MAX_TOKENS = {
  classify: 2000,
  lesson: 4000,
  distill: 16000,
  followup: 4000,
} as const;

export function baseUrl(): string {
  return process.env.OPENAI_BASE_URL?.trim() || DEFAULT_BASE_URL;
}

/** Priority: stored settings model ID > SHIXI_MODEL > built-in default. */
export function resolveModelId(settingModelId?: string | null): string {
  const stored = typeof settingModelId === 'string' ? settingModelId.trim() : '';
  if (stored) return stored;
  return process.env.SHIXI_MODEL?.trim() || DEFAULT_MODEL;
}

export function modelId(): string {
  return resolveModelId(null);
}
