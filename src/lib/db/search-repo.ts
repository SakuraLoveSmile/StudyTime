import {
  excerptAnswer,
  literalTokens,
  projectDeepText,
  segmentsContainAllTokens,
} from '@/lib/search/match';
import type {
  SearchHit,
  SearchSourceKind,
} from '@/lib/search/types';
import { getDb, type Db } from './client';

interface CandidateRow {
  cardId: string;
  sourceId: string;
  q: string;
  one: string;
  pts: string;
  deep: string;
  createdAt: string;
  sourceTitle: string;
  sourceKind: string;
  sourceImportedAt: string;
}

interface InternalHit {
  hit: SearchHit;
  createdAt: string;
}

const ELIGIBLE_SELECT = `
SELECT
  c.id AS cardId,
  c.source_id AS sourceId,
  c.q AS q,
  c.one AS one,
  c.pts AS pts,
  c.deep AS deep,
  c.created_at AS createdAt,
  s.title AS sourceTitle,
  s.kind AS sourceKind,
  s.created_at AS sourceImportedAt
FROM cards AS c
JOIN sources AS s ON s.id = c.source_id
JOIN lesson_sections AS ls ON ls.id = c.lesson_section_id AND ls.source_id = c.source_id
WHERE c.status = 'adopted' AND c.deleted_at IS NULL`;

// Conservative trigram acceleration: tokens whose case folding and characters are identical
// between the literal matcher and SQLite's ASCII-trigram folding. Anything else scans literally.
const FTS_SAFE_TOKEN = /^[a-z0-9\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3]+$/u;
const FTS_FIELD_HAZARDS = ['\u0130', '\u212A'] as const;

function isAccelerableToken(token: string): boolean {
  return Array.from(token).length >= 3 && FTS_SAFE_TOKEN.test(token);
}

function ftsPhrase(token: string): string {
  return `"${token.replaceAll('"', '""')}"`;
}

function acceleratedWhere(): string {
  const hazards = FTS_FIELD_HAZARDS.map(() =>
    `(instr(c.q, ?) > 0 OR instr(c.one, ?) > 0 OR instr(c.pts, ?) > 0 OR instr(c.deep, ?) > 0 OR instr(s.title, ?) > 0)`,
  ).join(' OR ');
  return `${ELIGIBLE_SELECT}
  AND (
    c.id IN (SELECT card_id FROM card_search_fts WHERE card_search_fts MATCH ?)
    OR instr(c.deep, ?) > 0
    OR ${hazards}
  )`;
}

function findCandidates(db: Db, tokens: readonly string[]): CandidateRow[] {
  const prepared = db.$client;
  if (!tokens.every(isAccelerableToken)) {
    return prepared.prepare(ELIGIBLE_SELECT).all() as unknown as CandidateRow[];
  }
  const params: string[] = [tokens.map(ftsPhrase).join(' '), '`'];
  for (const hazard of FTS_FIELD_HAZARDS) params.push(hazard, hazard, hazard, hazard, hazard);
  return prepared.prepare(acceleratedWhere()).all(...params) as unknown as CandidateRow[];
}

function parsePoints(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function compareHits(a: InternalHit, b: InternalHit): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  if (a.hit.cardId !== b.hit.cardId) return a.hit.cardId < b.hit.cardId ? -1 : 1;
  return 0;
}

/** IF-02: search adopted, undeleted cards located in a real section of their own source. */
export function searchCards(query: string, db: Db = getDb()): SearchHit[] {
  const tokens = literalTokens(query);
  if (tokens.length === 0) return [];
  const rows = findCandidates(db, tokens);
  const hits = new Map<string, InternalHit>();
  for (const row of rows) {
    if (hits.has(row.cardId)) continue;
    const pts = parsePoints(row.pts);
    const deepVisible = projectDeepText(row.deep).text;
    const segments = [row.q, row.one, ...pts, deepVisible, row.sourceTitle];
    if (!segmentsContainAllTokens(segments, tokens)) continue;
    const excerpt = excerptAnswer({ one: row.one, pts, deep: row.deep }, tokens);
    hits.set(row.cardId, {
      createdAt: row.createdAt,
      hit: {
        cardId: row.cardId,
        sourceId: row.sourceId,
        sourceTitle: row.sourceTitle,
        sourceKind: row.sourceKind as SearchSourceKind,
        sourceImportedAt: row.sourceImportedAt,
        title: row.q,
        excerpt: excerpt.text,
        answerTab: excerpt.tab,
      },
    });
  }
  return [...hits.values()].sort(compareHits).map((entry) => entry.hit);
}

/** IF-04: canonical eligibility for one exact search target (adopted, undeleted, real same-source section). */
export function isSearchTargetEligible(sourceId: string, cardId: string, db: Db = getDb()): boolean {
  const row = db.$client
    .prepare(
      `SELECT 1 AS ok
       FROM cards AS c
       JOIN lesson_sections AS ls ON ls.id = c.lesson_section_id AND ls.source_id = c.source_id
       WHERE c.id = ? AND c.source_id = ? AND c.status = 'adopted' AND c.deleted_at IS NULL
       LIMIT 1`,
    )
    .get(cardId, sourceId) as { ok: number } | undefined;
  return row !== undefined;
}

export { searchSourceOptions } from '@/lib/derive/search';
