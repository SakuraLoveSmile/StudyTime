'use client';

import { useId, useState } from 'react';
import { Chip } from '@/components/ui/Chip';
import { t } from '@/copy/zh-CN';
import type { CardView, LessonOpen } from '@/lib/view/types';
import styles from './AnswerBlock.module.css';

type Tab = LessonOpen['tab'];
const tabs = ['one', 'pts', 'deep'] as const;

export function AnswerBlock({ card, initialTab = 'one' }: { card: CardView; initialTab?: Tab }) {
  const [selected, setSelected] = useState<Tab>(initialTab);
  const id = useId();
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
      {selected === 'one' && <p>{card.one}</p>}
      {selected === 'pts' && <ol>{card.pts.map((point, i) => <li key={i}>{point}</li>)}</ol>}
      {selected === 'deep' && <p>{card.deep.split(/(\x60[^\x60]+\x60)/g).map((part, i) =>
        i % 2 ? <code key={i}>{part.slice(1, -1)}</code> : part)}</p>}
    </div>
    {card.followups.length > 0 && <div className={styles.followups} data-testid="an-fu">
      <span className={styles.label} data-testid="an-fu-label">{t('answer.followups')}</span>
      {card.followups.map((question, i) => <Chip key={i} disabled data-testid="an-fu-chip">{question}</Chip>)}
    </div>}
  </>;
}
