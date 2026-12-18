import { t } from '@/copy/zh-CN';
import { buildSourceOptions } from '@/lib/search/facets';
import type { SearchHit, SearchSourceOption } from '@/lib/search/types';

const KIND_LABEL_KEYS = {
  web: 'source.kind.web',
  pdf: 'source.kind.pdf',
  text: 'source.kind.text',
} as const;

/** Local import minute label used only when duplicate source titles collide. */
export function formatImportedMinute(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month} 月 ${day} 日 ${hour}:${minute}`;
}

/** SPEC §5.4 / FD10: facet options derived from committed results by stable source ID. */
export function searchSourceOptions(hits: readonly SearchHit[]): SearchSourceOption[] {
  return buildSourceOptions(hits, {
    kindLabel: (kind) => t(KIND_LABEL_KEYS[kind]),
    importedLabel: formatImportedMinute,
    duplicateLabel: (title, kind, imported) => t('search.sourceDuplicate', { title, kind, imported }),
    suffixLabel: (label, index) => t('search.sourceDuplicateSuffix', { label, index }),
  });
}
