'use client';

import { Fragment } from 'react';
import { mapRangeToNodes, matchRanges, projectDeepText } from '@/lib/search/match';
import type { MatchRange } from '@/lib/search/types';
import { HighlightedRanges } from './HighlightedText';

/** Render visible deep text, keeping inline-code nodes and mapping highlights across them. */
export function DeepText({ text, tokens }: { text: string; tokens?: readonly string[] }) {
  const projection = projectDeepText(text);
  const ranges = tokens && tokens.length > 0 ? matchRanges(projection.text, tokens) : [];
  const byNode = new Map<number, MatchRange[]>();
  for (const range of ranges) {
    for (const mapped of mapRangeToNodes(range, projection)) {
      const list = byNode.get(mapped.nodeIndex) ?? [];
      list.push({ start: mapped.start, end: mapped.end });
      byNode.set(mapped.nodeIndex, list);
    }
  }
  return <>
    {projection.nodes.map((node, index) => {
      const local = byNode.get(index) ?? [];
      if (node.kind === 'code') {
        return <code key={index}><HighlightedRanges text={node.text} ranges={local} /></code>;
      }
      return <Fragment key={index}><HighlightedRanges text={node.text} ranges={local} /></Fragment>;
    })}
  </>;
}
