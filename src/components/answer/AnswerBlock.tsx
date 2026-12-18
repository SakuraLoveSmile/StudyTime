'use client';

import { useId, useState } from 'react';
import { generateFollowupDraft } from '@/app/actions/followups';
import chipStyles from '@/components/ui/Chip.module.css';
import { t, type CopyKey } from '@/copy/zh-CN';
import { DeepText } from '@/components/search/DeepText';
import { HighlightedText } from '@/components/search/HighlightedText';
import type { CardView, LessonOpen } from '@/lib/view/types';
import type {
  FollowupActionResult,
  FollowupChipState,
  FollowupChipView,
  FollowupFailReason,
} from '@/lib/followup/types';
import styles from './AnswerBlock.module.css';

type Tab = LessonOpen['tab'];
const tabs = ['one', 'pts', 'deep'] as const;
const reasonKeys: Record<FollowupFailReason, CopyKey> = {
  noKey: 'source.reason.noKey',
  network: 'followup.reason.network',
  api: 'source.reason.api',
  unexpected: 'source.reason.unexpected',
};

function chipText(chip: FollowupChipView): string {
  if (chip.state === 'generating') return t('followup.generating');
  if (chip.state === 'added') return t('followup.added');
  if (chip.state === 'generated') return t('followup.generated');
  if (chip.state === 'failed') {
    return t('followup.failed', { reason: t(reasonKeys[chip.reason ?? 'unexpected']) });
  }
  return '';
}

export function AnswerBlock({
  card,
  sourceId,
  initialTab = 'one',
  highlightTokens,
  onGenerate = generateFollowupDraft,
  onStateChange,
}: {
  card: CardView;
  sourceId: string;
  initialTab?: Tab;
  highlightTokens?: readonly string[];
  onGenerate?: (sourceId: string, cardId: string, question: string) => Promise<FollowupActionResult>;
  onStateChange?: (cardId: string, index: number, chip: FollowupChipView) => void;
}) {
  const [selected, setSelected] = useState<Tab>(initialTab);
  const [chips, setChips] = useState<FollowupChipView[]>(() => card.followups.map((_, index) =>
    card.followupStates?.[index] ?? { state: 'idle' }));
  const id = useId();

  async function generate(index: number) {
    const current = chips[index];
    if (!current || current.state === 'generating' || current.state === 'added' || current.state === 'generated') return;
    const question = card.followups[index]!;
    setChips(previous => previous.map((chip, at) => at === index ? { state: 'generating' } : chip));
    let result: FollowupActionResult;
    try {
      result = await onGenerate(sourceId, card.id, question);
    } catch {
      result = { state: 'failed', reason: 'network' };
    }
    const chip: FollowupChipView = result.state === 'failed'
      ? { state: 'failed', reason: result.reason }
      : { state: result.state };
    setChips(previous => previous.map((current, at) => at === index ? chip : current));
    if (result.state !== 'failed') onStateChange?.(card.id, index, chip);
  }

  return <>
    <div className={styles.tabs} role="tablist" aria-label={card.q} data-testid="an-tabs">
      {tabs.map((tab, index) => <button key={tab} type="button" role="tab" id={id + tab}
        aria-controls={id + 'panel'} aria-selected={tab === selected} tabIndex={tab === selected ? 0 : -1}
        data-testid="an-tab" data-tab={tab} onClick={() => setSelected(tab)}
        onKeyDown={event => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
          event.preventDefault();
          const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
          setSelected(next);
          document.getElementById(id + next)?.focus();
        }}>{t(`answer.tab.${tab}`)}</button>)}
    </div>
    <div className={styles.pane} role="tabpanel" tabIndex={0} id={id + 'panel'} aria-labelledby={id + selected} data-testid="an-pane" data-pane={selected}>
      {selected === 'one' && <p><HighlightedText text={card.one} tokens={highlightTokens} /></p>}
      {selected === 'pts' && <ol>{card.pts.map((point, i) => <li key={i}><HighlightedText text={point} tokens={highlightTokens} /></li>)}</ol>}
      {selected === 'deep' && <p><DeepText text={card.deep} tokens={highlightTokens} /></p>}
    </div>
    {card.followups.length > 0 && <div className={styles.followups} data-testid="an-fu">
      <span className={styles.label} data-testid="an-fu-label">{t('answer.followups')}</span>
      {card.followups.map((question, index) => {
        const chip = chips[index] ?? { state: 'idle' as FollowupChipState };
        const busy = chip.state === 'generating';
        const disabled = busy || chip.state === 'added' || chip.state === 'generated';
        return <button key={index} type="button" className={chipStyles.chip} data-testid="an-fu-chip"
          data-state={chip.state} aria-busy={busy ? 'true' : undefined}
          aria-disabled={disabled ? 'true' : undefined} onClick={() => void generate(index)}>
          <span>{question}</span>
          {chip.state !== 'idle' && <span className={styles.state} data-state={chip.state}
            aria-live="polite" data-testid="fu-state">{chipText(chip)}</span>}
        </button>;
      })}
    </div>}
  </>;
}
