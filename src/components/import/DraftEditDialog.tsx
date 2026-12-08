'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import {
  DRAFT_LIMITS,
  draftCanSave,
  draftValues,
  quoteState,
  type QuoteState,
} from '@/lib/derive/draft-edit';
import type { DraftEditValues, DraftRow } from '@/lib/view/types';
import styles from './DraftEditDialog.module.css';

interface Props {
  draft: DraftRow;
  initialQuote?: string;
  initialQuoteState?: QuoteState;
  onValidateQuote: (quote: string) => Promise<boolean>;
  onSave: (values: DraftEditValues) => Promise<DraftRow>;
  onSaved: (row: DraftRow) => void;
  onClose: () => void;
}

export function DraftEditDialog({
  draft, initialQuote, initialQuoteState, onValidateQuote, onSave, onSaved, onClose,
}: Props) {
  const initial = draftValues(draft);
  const [q, setQ] = useState(initial.q);
  const [one, setOne] = useState(initial.one);
  const [ptsText, setPtsText] = useState(initial.ptsText);
  const [deep, setDeep] = useState(initial.deep);
  const [quote, setQuote] = useState(initialQuote ?? initial.quote);
  const [state, setState] = useState<QuoteState>(initialQuoteState ?? (draft.verified ? 'ok' : 'missing'));
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const qRef = useRef<HTMLInputElement>(null);
  const checkSeq = useRef(0);
  const titleId = useId();
  const values: DraftEditValues = { q, one, ptsText, deep, quote };
  const canSave = draftCanSave(values);
  const initialQuoteRef = useRef(initialQuote ?? initial.quote);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    qRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  function changeQuote(value: string) {
    setQuote(value);
    setState(quoteState(initialQuoteRef.current, value, draft.verified));
  }

  async function checkQuote(value: string) {
    if (!value.trim() || quoteState(initialQuoteRef.current, value, draft.verified) !== 'changed') return;
    const seq = ++checkSeq.current;
    const ok = await onValidateQuote(value);
    if (seq === checkSeq.current) setState(ok ? 'ok' : 'missing');
  }

  async function save() {
    if (!canSave || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const verified = await onValidateQuote(quote.trim());
      setState(verified ? 'ok' : 'missing');
      const updated = await onSave({ ...values, quote: quote.trim() });
      onSaved(updated);
      onClose();
    } catch {
      setSaveFailed(true);
      setSaving(false);
    }
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('input, textarea, button');
    if (!focusable || focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return <div className={styles.overlay} data-testid="ed-modal">
    <div ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}
      data-testid="ed-dialog" onKeyDown={onKeyDown}>
      <h2 id={titleId} className={styles.title} data-testid="ed-title">{t('import.drafts.edit.title')}</h2>
      <div className={styles.body} data-testid="ed-body">
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-q" data-testid="ed-q-label">{t('import.drafts.edit.q')}</label>
          <input ref={qRef} id="ed-q" data-testid="ed-q" className={styles.input} value={q}
            maxLength={DRAFT_LIMITS.q} aria-required="true" onChange={(event) => setQ(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-one" data-testid="ed-one-label">{t('import.drafts.edit.one')}</label>
          <textarea id="ed-one" data-testid="ed-one" className={styles.textarea} style={{ height: 76 }}
            value={one} maxLength={DRAFT_LIMITS.one} aria-required="true" onChange={(event) => setOne(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-pts" data-testid="ed-pts-label">{t('import.drafts.edit.pts')}</label>
          <textarea id="ed-pts" data-testid="ed-pts" className={styles.textarea} style={{ height: 116 }}
            value={ptsText} maxLength={DRAFT_LIMITS.pts} onChange={(event) => setPtsText(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-deep" data-testid="ed-deep-label">{t('import.drafts.edit.deep')}</label>
          <textarea id="ed-deep" data-testid="ed-deep" className={styles.textarea} style={{ height: 92 }}
            value={deep} maxLength={DRAFT_LIMITS.deep} onChange={(event) => setDeep(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-quote" data-testid="ed-quote-label">{t('import.drafts.edit.quote')}</label>
          <textarea id="ed-quote" data-testid="ed-quote" className={styles.textarea} style={{ height: 76 }}
            value={quote} maxLength={DRAFT_LIMITS.quote} aria-required="true"
            onChange={(event) => changeQuote(event.target.value)} onBlur={() => void checkQuote(quote)} />
          <p className={styles.quoteState} data-testid="ed-quote-state" data-state={state} aria-live="polite">
            {t(`import.drafts.edit.quote.${state}`)}
          </p>
        </div>
      </div>
      <div className={styles.foot} data-testid="ed-foot">
        {saveFailed
          ? <span className={styles.saveFailed} data-testid="ed-save-state">{t('import.drafts.edit.saveFailed')}</span>
          : <small className={styles.keys} data-testid="ed-keys">{t('import.drafts.edit.keys')}</small>}
        <div className={styles.buttons}>
          <Button variant="ghost" data-testid="ed-cancel" onClick={onClose}>{t('import.drafts.edit.cancel')}</Button>
          <Button disabled={!canSave} data-testid="ed-save" onClick={() => void save()}>{t('import.drafts.edit.save')}</Button>
        </div>
      </div>
    </div>
  </div>;
}