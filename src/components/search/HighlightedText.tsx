'use client';

import type { ReactNode } from 'react';
import { matchRanges } from '@/lib/search/match';
import type { MatchRange } from '@/lib/search/types';
import styles from './HighlightedText.module.css';

export function HighlightedRanges({ text, ranges }: { text: string; ranges: readonly MatchRange[] }) {
  if (ranges.length === 0) return <>{text}</>;
  const out: ReactNode[] = [];
  let cursor = 0;
  ranges.forEach((range, index) => {
    if (range.start > cursor) out.push(text.slice(cursor, range.start));
    out.push(<mark key={index} className={styles.mark} data-testid="ps-highlight">{text.slice(range.start, range.end)}</mark>);
    cursor = range.end;
  });
  if (cursor < text.length) out.push(text.slice(cursor));
  return <>{out}</>;
}

export function HighlightedText({ text, tokens }: { text: string; tokens?: readonly string[] }) {
  if (!tokens || tokens.length === 0) return <>{text}</>;
  return <HighlightedRanges text={text} ranges={matchRanges(text, tokens)} />;
}
