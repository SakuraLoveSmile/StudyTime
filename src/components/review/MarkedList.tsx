'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyBlock } from '@/components/ui/EmptyBlock';
import { useDue, useSetDue } from '@/components/shell/DueSlot';
import { CardDeleteDialog } from '@/components/manage/CardDeleteDialog';
import { DraftEditDialog } from '@/components/import/DraftEditDialog';
import { handleCard, saveCardEdit } from '@/app/actions/cards';
import { validateDraftQuote } from '@/app/actions/drafts';
import { t } from '@/copy/zh-CN';
import { SaveRefused } from '@/lib/derive/draft-edit';
import { markedTitle, reviewSource, saidText } from '@/lib/derive/review';
import { formatInt } from '@/lib/format/number';
import type {
  CardView,
  DraftEditValues,
  MarkedListInitial,
  MarkedSaid,
  ReviewCard,
} from '@/lib/view/types';
import { dropClick, markChanged } from './half-second';
import styles from './MarkedList.module.css';

interface Props {
  place: 'part' | 'page';
  cards: ReviewCard[];
  initial?: MarkedListInitial;
  onMoved?: () => void;
  onSay?: (text: string) => void;
  onHandled?: (cardId: string, due: number | null) => void;
}

type DialogState =
  | { kind: 'edit'; cardId: string; values: DraftEditValues; quoteState?: 'ok' | 'missing' }
  | { kind: 'delete'; cardId: string };

function cardValues(card: CardView): DraftEditValues {
  return {
    q: card.q,
    one: card.one,
    ptsText: card.pts.join('\n'),
    deep: card.deep,
    quote: card.quote.text,
  };
}

function initialDialog(cards: ReviewCard[], initial?: MarkedListInitial): DialogState | null {
  const d = initial?.dialog;
  if (!d) return null;
  if (d.kind === 'delete') return { kind: 'delete', cardId: d.cardId };
  const card = cards.find((item) => item.id === d.cardId);
  return {
    kind: 'edit',
    cardId: d.cardId,
    values: d.values ?? (card ? cardValues(card) : { q: '', one: '', ptsText: '', deep: '', quote: '' }),
    quoteState: d.quoteState,
  };
}

export function MarkedList({ place, cards, initial, onMoved, onSay, onHandled }: Props) {
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const ownClock = useRef(-Infinity);
  const goneOnClose = useRef(false);
  const [rows, setRows] = useState<ReviewCard[]>(cards);
  const [seenCards, setSeenCards] = useState(cards);
  const [takenOver, setTakenOver] = useState(false);
  const [said, setSaid] = useState<MarkedListInitial['said'] | null>(initial?.said ?? null);
  const [failed, setFailed] = useState<MarkedListInitial['failed'] | null>(initial?.failed ?? null);
  const [cleared, setCleared] = useState(() => cards.length === 0 && !!initial);
  const [dialog, setDialog] = useState<DialogState | null>(() => initialDialog(cards, initial));
  const [focusTarget, setFocusTarget] = useState<string | 'clear' | null>(null);
  const [announcement, setAnnouncement] = useState<{ text: string; key: number } | null>(null);
  const due = useDue();
  const setDue = useSetDue();
  const displayed = takenOver ? rows : cards;
  const own = !onMoved;
  const noteChange = onMoved ?? (() => markChanged(ownClock));

  function speak(text: string) {
    if (onSay) onSay(text);
    else setAnnouncement((previous) => ({ text, key: (previous?.key ?? 0) + 1 }));
  }

  if (cards !== seenCards) {
    setSeenCards(cards);
    // IF-19: until the first row is handled this list follows the cards handed in.
    if (!takenOver) {
      setRows(cards);
      setTakenOver(false);
      if (cards.length > 0) {
        if (cleared) setSaid(null);
        setCleared(false);
      }
    }
  }

  useEffect(() => {
    noteChange();
    // The list appeared or the page handed in a newer list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards]);

  useEffect(() => {
    if (!focusTarget) return;
    const frame = requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      let target: HTMLElement | null;
      if (focusTarget === 'clear') {
        target = root.querySelector<HTMLElement>('[data-testid="fx-clear-title"]');
      } else {
        target = root.querySelector<HTMLElement>(
          `[data-testid="fx-row"][data-card="${CSS.escape(focusTarget)}"] [data-testid="fx-row-q"]`);
      }
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest' });
      const saidEl = root.querySelector<HTMLElement>('[data-testid="fx-said"]');
      saidEl?.scrollIntoView?.({ block: 'nearest' });
      setFocusTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTarget, displayed, said, cleared]);

  function leaveRow(cardId: string, state: MarkedSaid, nextDue: number | null) {
    const current = displayed;
    const index = current.findIndex((card) => card.id === cardId);
    const next = current.filter((card) => card.id !== cardId);
    setRows(next);
    setTakenOver(true);
    setFailed(null);
    if (next.length === 0) {
      setCleared(true);
      setSaid(null);
    } else {
      setSaid({ state, before: next[index]?.id ?? null });
    }
    setDue(nextDue ?? due);
    onHandled?.(cardId, nextDue);
    speak(saidText(state));
    noteChange();
    const fallback = next[index]?.id ?? next[index - 1]?.id;
    setFocusTarget(fallback ?? 'clear');
  }

  async function act(cardId: string, how: 'back' | 'paused') {
    if (pending.current) return;
    pending.current = true;
    setFailed(null);
    try {
      const result = await handleCard(cardId, how);
      if (!result.ok) {
        setFailed({ cardId, how });
        speak(t(how === 'back' ? 'marked.back.failed' : 'card.pause.failed'));
        return;
      }
      const state: MarkedSaid = result.outcome === 'done'
        ? (how === 'back' ? 'back' : 'paused')
        : 'gone';
      leaveRow(cardId, state, result.due);
    } catch {
      setFailed({ cardId, how });
      speak(t(how === 'back' ? 'marked.back.failed' : 'card.pause.failed'));
    } finally {
      pending.current = false;
    }
  }

  function openEdit(card: ReviewCard) {
    if (pending.current) return;
    setFailed(null);
    setDialog({ kind: 'edit', cardId: card.id, values: cardValues(card), quoteState: card.quote.verified ? 'ok' : 'missing' });
    noteChange();
  }

  function openDelete(cardId: string) {
    if (pending.current) return;
    setFailed(null);
    setDialog({ kind: 'delete', cardId });
    noteChange();
  }

  function closeDialog() {
    const current = dialog;
    setDialog(null);
    noteChange();
    if (current && goneOnClose.current) {
      goneOnClose.current = false;
      leaveRow(current.cardId, 'gone', null);
    }
  }

  const rowError = (cardId: string) => {
    if (!failed || failed.cardId !== cardId) return null;
    return <span className={styles.rowErr} data-testid="fx-row-err">
      {t(failed.how === 'back' ? 'marked.back.failed' : 'card.pause.failed')}
    </span>;
  };

  const saidElement = said ? <p className={`${styles.said} ${said.state === 'gone' ? styles.saidGone : ''}`}
    data-testid="fx-said" data-state={said.state}>{saidText(said.state)}</p> : null;

  const hiddenStatus = !onSay ? <div className={styles.srOnly} role="status">
    {announcement && <span key={announcement.key}>{announcement.text}</span>}
  </div> : null;

  const handleCapture = (event: React.MouseEvent) => {
    if (!own) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select')) return;
    if (dropClick(ownClock, event.detail, false)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  let content;
  if (displayed.length === 0) {
    if (place === 'part') {
      content = cleared
        ? <EmptyBlock data-testid="fx-clear" data-place="part" data-state="handled"
          titleTestId="fx-clear-title" titleTabIndex={-1} title={t('marked.clear.title')} />
        : null;
    } else if (cleared) {
      const left = initial?.left ?? due;
      content = <EmptyBlock data-testid="fx-clear" data-place="page" data-state="handled"
        titleAs="h1" titleTestId="fx-clear-title" titleTabIndex={-1} title={t('marked.clear.title')}
        action={left > 0
          ? <Button href="/review" prefetch={false} data-testid="fx-clear-go">{t('review.more', { count: formatInt(left) })}</Button>
          : <Button href="/" data-testid="fx-clear-home">{t('action.home')}</Button>} />;
    } else {
      content = <EmptyBlock data-testid="fx-clear" data-place="page" data-state="none"
        titleAs="h1" titleTestId="fx-clear-title" titleTabIndex={-1} title={t('marked.none.title')}
        bodyTestId="fx-clear-body" body={t('marked.none.body')}
        action={<Button href="/" data-testid="fx-clear-home">{t('action.home')}</Button>} />;
    }
  } else {
    const RowTag = place === 'page' ? 'h2' : 'h3';
    const beforeExists = said?.before != null && displayed.some((card) => card.id === said.before);
    const saidAfter = said && !beforeExists ? saidElement : null;
    content = <section className={styles.list} data-testid="fx-list" data-place={place}
      data-count={displayed.length} aria-labelledby={titleId}>
      {place === 'part'
        ? <div className={styles.headPart}>
          <h2 id={titleId} className={styles.titlePart} data-testid="fx-title">{markedTitle(displayed.length)}</h2>
          <span className={styles.hint} data-testid="fx-hint">{t('marked.hint')}</span>
        </div>
        : <div className={styles.headPage}>
          <h1 id={titleId} className={styles.titlePage} data-testid="fx-title">{markedTitle(displayed.length)}</h1>
          <p className={styles.hint} data-testid="fx-hint">{t('marked.hint')}</p>
        </div>}
      {displayed.map((card) => {
        const qId = `${titleId}-q-${card.id}`;
        return <div key={card.id} className={styles.rowGroup}>
          {said && said.before === card.id && saidElement}
          <div className={styles.row} data-testid="fx-row" data-card={card.id}>
            <RowTag id={qId} className={styles.q} data-testid="fx-row-q" tabIndex={-1}>{card.q}</RowTag>
            <p className={styles.a} data-testid="fx-row-a">{card.one}</p>
            <p className={styles.src} data-testid="fx-row-src">{reviewSource(card)}</p>
            <div className={styles.acts} data-testid="fx-row-acts">
              <button type="button" className={styles.act} data-testid="fx-row-edit"
                aria-describedby={qId} onClick={() => openEdit(card)}>{t('import.drafts.edit')}</button>
              <button type="button" className={styles.act} data-testid="fx-row-back"
                aria-describedby={qId} onClick={() => void act(card.id, 'back')}>{t('marked.back')}</button>
              <button type="button" className={styles.act} data-testid="fx-row-pause"
                aria-describedby={qId} onClick={() => void act(card.id, 'paused')}>{t('marked.pause')}</button>
              <button type="button" className={`${styles.act} ${styles.delete}`} data-testid="fx-row-delete"
                aria-describedby={qId} onClick={() => openDelete(card.id)}>{t('action.delete')}</button>
              {rowError(card.id)}
            </div>
          </div>
        </div>;
      })}
      {saidAfter}
    </section>;
  }

  const activeCard = dialog && displayed.find((card) => card.id === dialog.cardId);

  return <div ref={rootRef} className={place === 'page' ? styles.page : styles.part} onClickCapture={handleCapture}>
    {content}
    {dialog?.kind === 'delete' && activeCard && <CardDeleteDialog q={activeCard.q}
      onClose={closeDialog}
      onConfirm={async () => {
        if (pending.current) return false;
        pending.current = true;
        setFailed(null);
        try {
          const result = await handleCard(dialog.cardId, 'deleted');
          if (!result.ok) return false;
          leaveRow(dialog.cardId, result.outcome === 'done' ? 'deleted' : 'gone', result.due);
          return true;
        } catch {
          return false;
        } finally {
          pending.current = false;
        }
      }} />}
    {dialog?.kind === 'edit' && activeCard && <DraftEditDialog
      start={dialog.values}
      mode="edit"
      verified={activeCard.quote.verified}
      needsQuote={!activeCard.own}
      initialQuoteState={dialog.quoteState}
      onValidateQuote={(quote) => validateDraftQuote(activeCard.sourceId, quote)}
      onSave={async (values) => {
        if (pending.current) throw new Error('busy');
        pending.current = true;
        try {
          const result = await saveCardEdit(dialog.cardId, values);
          if (!result.ok) {
            if (result.gone === 'card') {
              goneOnClose.current = true;
              throw new SaveRefused(t('card.save.gone'));
            }
            throw new Error('save failed');
          }
          return result;
        } finally {
          pending.current = false;
        }
      }}
      onSaved={(result) => {
        const state: MarkedSaid = result.outcome === 'done' ? 'edited' : 'saved';
        leaveRow(dialog.cardId, state, result.due);
      }}
      onClose={closeDialog} />}
    {hiddenStatus}
  </div>;
}
