'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import {
  DRAFT_LIMITS,
  SaveRefused,
  cardCanSave,
  charCount,
  quoteState,
  type QuoteState,
} from '@/lib/derive/draft-edit';
import type { DraftEditValues } from '@/lib/view/types';
import styles from './DraftEditDialog.module.css';

interface Props<T> {
  start: DraftEditValues;
  mode?: 'draft' | 'edit' | 'write';
  verified?: boolean;
  needsQuote?: boolean;
  where?: { source: string; section: string };
  onChange?: (values: DraftEditValues) => void;
  onValidateQuote?: (quote: string) => Promise<boolean>;
  onSave: (values: DraftEditValues) => Promise<T>;
  onSaved: (result: T) => void;
  onClose: () => void;
  initialQuote?: string;
  initialQuoteState?: QuoteState;
  initialError?: string;
}

function limitOf(limit: number, start: string): number {
  return Math.max(limit, charCount(start));
}

// The limit counts Unicode code points (P1-01 §5.1); a code point can take two UTF-16
// units, which is what the native maxlength counts, so its ceiling is twice the limit and
// the real cap is applied in `capped` on every change.
function nativeMaxLength(limit: number, start: string): number {
  return limitOf(limit, start) * 2;
}

function capped(value: string, limit: number): string {
  const chars = Array.from(value);
  return chars.length > limit ? chars.slice(0, limit).join('') : value;
}

// While an input method is composing (R1-09), the pending preedit must not be cut: capping
// it mid-composition drops the syllable the candidate bar is still working on. So the code
// point cap (and the native UTF-16 maxlength) wait until composition ends, and the
// controlled value matches what the user sees in the meantime.
function useCappedComposition(limit: number, maxLength: number, commit: (value: string) => void) {
  const [composing, setComposing] = useState(false);
  const composingRef = useRef(false);
  return {
    maxLength: composing ? undefined : maxLength,
    onCompositionStart: () => {
      composingRef.current = true;
      setComposing(true);
    },
    onCompositionEnd: (raw: string) => {
      composingRef.current = false;
      setComposing(false);
      commit(capped(raw, limit));
    },
    onInput: (raw: string) => {
      commit(composingRef.current ? raw : capped(raw, limit));
    },
  };
}

export function DraftEditDialog<T>({
  start, mode = 'draft', verified = false, needsQuote = true, where,
  onChange, onValidateQuote, onSave, onSaved, onClose,
  initialQuote, initialQuoteState, initialError,
}: Props<T>) {
  const [q, setQ] = useState(start.q);
  const [one, setOne] = useState(start.one);
  const [ptsText, setPtsText] = useState(start.ptsText);
  const [deep, setDeep] = useState(start.deep);
  const [quote, setQuote] = useState(initialQuote ?? start.quote);
  const [state, setState] = useState<QuoteState>(
    initialQuoteState ?? (verified ? 'ok' : 'missing'));
  const [error, setError] = useState(initialError ?? '');
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const qRef = useRef<HTMLInputElement>(null);
  const checkSeq = useRef(0);
  const closedRef = useRef(false);
  const titleId = useId();
  const storedQuote = start.quote;
  const values: DraftEditValues = { q, one, ptsText, deep, quote };
  const canSave = cardCanSave(values, needsQuote);
  const limits = {
    q: limitOf(DRAFT_LIMITS.q, start.q),
    one: limitOf(DRAFT_LIMITS.one, start.one),
    pts: limitOf(DRAFT_LIMITS.pts, start.ptsText),
    deep: limitOf(DRAFT_LIMITS.deep, start.deep),
    quote: limitOf(DRAFT_LIMITS.quote, start.quote),
  };
  const qCap = useCappedComposition(limits.q, nativeMaxLength(DRAFT_LIMITS.q, start.q),
    (next) => { setQ(next); change({ q: next }); });
  const oneCap = useCappedComposition(limits.one, nativeMaxLength(DRAFT_LIMITS.one, start.one),
    (next) => { setOne(next); change({ one: next }); });
  const ptsCap = useCappedComposition(limits.pts, nativeMaxLength(DRAFT_LIMITS.pts, start.ptsText),
    (next) => { setPtsText(next); change({ ptsText: next }); });
  const deepCap = useCappedComposition(limits.deep, nativeMaxLength(DRAFT_LIMITS.deep, start.deep),
    (next) => { setDeep(next); change({ deep: next }); });
  const quoteCap = useCappedComposition(limits.quote, nativeMaxLength(DRAFT_LIMITS.quote, start.quote),
    (next) => changeQuote(next));

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    qRef.current?.focus();
    return () => {
      closedRef.current = true;
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  function emit(next: DraftEditValues) {
    onChange?.(next);
  }

  function change(next: Partial<DraftEditValues>) {
    const merged = { ...values, ...next };
    emit(merged);
  }

  function changeQuote(value: string) {
    checkSeq.current += 1;
    setQuote(value);
    setState(quoteState(storedQuote, value, verified));
    change({ quote: value });
  }

  async function checkQuote(value: string) {
    if (!needsQuote || !value.trim()) return;
    if (quoteState(storedQuote, value, verified) !== 'changed') return;
    if (!onValidateQuote) return;
    const seq = ++checkSeq.current;
    const ok = await onValidateQuote(value);
    if (seq === checkSeq.current) setState(ok ? 'ok' : 'missing');
  }

  function close() {
    if (saving && mode !== 'draft') return;
    closedRef.current = true;
    onClose();
  }

  async function save() {
    if (!canSave || saving) return;
    setSaving(true);
    setError('');
    try {
      const safeQuote = capped(quote, limits.quote).trim();
      const payload: DraftEditValues = {
        q: capped(q, limits.q),
        one: capped(one, limits.one),
        ptsText: capped(ptsText, limits.pts),
        deep: capped(deep, limits.deep),
        quote: needsQuote ? safeQuote : '',
      };
      if (needsQuote) {
        const changed = safeQuote !== storedQuote.trim();
        if (mode === 'draft') {
          if (onValidateQuote) {
            const ok = await onValidateQuote(payload.quote);
            setState(ok ? 'ok' : 'missing');
          }
        } else if (changed && onValidateQuote) {
          const ok = await onValidateQuote(payload.quote);
          setState(ok ? 'ok' : 'missing');
        } else if (!changed) {
          setState(verified ? 'ok' : 'missing');
        }
      }
      const result = await onSave(payload);
      onSaved(result);
      if (!closedRef.current) {
        closedRef.current = true;
        onClose();
      }
    } catch (caught) {
      if (closedRef.current) return;
      setError(caught instanceof SaveRefused ? caught.text : t('import.drafts.edit.saveFailed'));
      setSaving(false);
    }
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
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

  const title = mode === 'edit' ? t('card.edit') : mode === 'write' ? t('lesson.write') : t('import.drafts.edit.title');
  const quoteMissingText = mode === 'edit'
    ? t('card.edit.quote.missing')
    : t('import.drafts.edit.quote.missing');

  return <div className={styles.overlay} data-testid="ed-modal">
    <div ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}
      data-testid="ed-dialog" data-mode={mode === 'draft' ? undefined : mode} onKeyDown={onKeyDown}>
      <h2 id={titleId} className={styles.title} data-testid="ed-title">{title}</h2>
      <div className={styles.body} data-testid="ed-body">
        {mode === 'write' && where && <p className={styles.where} data-testid="fx-where">
          {t('card.write.where', { source: where.source, section: where.section })}
        </p>}
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-q" data-testid="ed-q-label">{t('import.drafts.edit.q')}</label>
          <input ref={qRef} id="ed-q" data-testid="ed-q" className={styles.input} value={q}
            maxLength={qCap.maxLength} aria-required="true"
            onCompositionStart={qCap.onCompositionStart}
            onCompositionEnd={(event) => qCap.onCompositionEnd(event.currentTarget.value)}
            onChange={(event) => qCap.onInput(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-one" data-testid="ed-one-label">{t('import.drafts.edit.one')}</label>
          <textarea id="ed-one" data-testid="ed-one" className={styles.textarea} style={{ height: 76 }}
            value={one} maxLength={oneCap.maxLength} aria-required="true"
            onCompositionStart={oneCap.onCompositionStart}
            onCompositionEnd={(event) => oneCap.onCompositionEnd(event.currentTarget.value)}
            onChange={(event) => oneCap.onInput(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-pts" data-testid="ed-pts-label">
            {t(mode === 'write' ? 'card.write.pts' : 'import.drafts.edit.pts')}
          </label>
          <textarea id="ed-pts" data-testid="ed-pts" className={styles.textarea} style={{ height: 116 }}
            value={ptsText} maxLength={ptsCap.maxLength}
            onCompositionStart={ptsCap.onCompositionStart}
            onCompositionEnd={(event) => ptsCap.onCompositionEnd(event.currentTarget.value)}
            onChange={(event) => ptsCap.onInput(event.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-deep" data-testid="ed-deep-label">
            {t(mode === 'write' ? 'card.write.deep' : 'import.drafts.edit.deep')}
          </label>
          <textarea id="ed-deep" data-testid="ed-deep" className={styles.textarea} style={{ height: 92 }}
            value={deep} maxLength={deepCap.maxLength}
            onCompositionStart={deepCap.onCompositionStart}
            onCompositionEnd={(event) => deepCap.onCompositionEnd(event.currentTarget.value)}
            onChange={(event) => deepCap.onInput(event.target.value)} />
        </div>
        {needsQuote && <div className={styles.field}>
          <label className={styles.label} htmlFor="ed-quote" data-testid="ed-quote-label">{t('import.drafts.edit.quote')}</label>
          <textarea id="ed-quote" data-testid="ed-quote" className={styles.textarea} style={{ height: 76 }}
            value={quote} maxLength={quoteCap.maxLength} aria-required="true"
            onCompositionStart={quoteCap.onCompositionStart}
            onCompositionEnd={(event) => quoteCap.onCompositionEnd(event.currentTarget.value)}
            onChange={(event) => quoteCap.onInput(event.target.value)}
            onBlur={() => void checkQuote(quote)} />
          <p className={styles.quoteState} data-testid="ed-quote-state" data-state={state} aria-live="polite">
            {state === 'missing' ? quoteMissingText : t(`import.drafts.edit.quote.${state}`)}
          </p>
        </div>}
      </div>
      <div className={styles.foot} data-testid="ed-foot">
        {error
          ? <span className={styles.saveFailed} data-testid="ed-save-state">{error}</span>
          : <small className={styles.keys} data-testid="ed-keys">{t('import.drafts.edit.keys')}</small>}
        <div className={styles.buttons} data-testid="ed-btns">
          <Button variant="ghost" data-testid="ed-cancel" onClick={close}>{t('import.drafts.edit.cancel')}</Button>
          <Button disabled={!canSave} data-testid="ed-save" onClick={() => void save()}>{t('import.drafts.edit.save')}</Button>
        </div>
      </div>
    </div>
  </div>;
}
