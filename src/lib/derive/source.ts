import { t, type CopyKey } from '@/copy/zh-CN';
import { monthDay } from '@/lib/format/date';
import { joinMeta } from '@/lib/format/join';
import { formatInt } from '@/lib/format/number';
import type { FailReason, SourceSummary } from '@/lib/view/types';

export function shortReasonKey(reason: FailReason): CopyKey {
  return `source.reason.${reason}`;
}

export function statusText(source: SourceSummary): string {
  return t(`source.status.${source.status}`, {
    progress: Math.round(source.progress ?? 0),
    pending: formatInt(source.pending ?? 0),
  });
}

export function sourceHref(source: Pick<SourceSummary, 'id' | 'status'>): string {
  const id = encodeURIComponent(source.id);
  return source.status === 'ready' ? `/lesson/${id}` : `/import?source=${id}`;
}

export function recentMeta(source: SourceSummary): string {
  const kind = t(`source.kind.${source.kind}`);
  if (source.kind === 'pdf' && source.status === 'running') {
    return joinMeta([kind, t('source.pages', { page: formatInt(source.page ?? 0), pages: formatInt(source.pages ?? 0) })]);
  }
  if (source.status === 'failed') return joinMeta([kind, t(shortReasonKey(source.reason ?? 'unexpected'))]);
  return joinMeta([kind, t('source.cards', { count: formatInt(source.cards ?? 0) })]);
}

export function libraryMeta(source: SourceSummary, now = new Date()): string {
  const parts = [t(`source.kind.${source.kind}`)];
  if (source.status === 'ready' || source.status === 'review') {
    parts.push(t('source.cards', { count: formatInt(source.cards ?? 0) }));
  }
  parts.push(monthDay(source.importedOn, now));
  return joinMeta(parts);
}
