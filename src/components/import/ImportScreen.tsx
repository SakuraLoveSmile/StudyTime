'use client';

import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { Segment } from '@/components/ui/Segment';
import { t } from '@/copy/zh-CN';
import { runButton, type ImportInput, type ImportOptions } from '@/lib/derive/import';
import type { DraftEditValues, DraftRow, ImportMode, ImportView } from '@/lib/view/types';
import { SourceField } from './SourceField';
import { OptionsRow } from './OptionsRow';
import { LogPanel } from './LogPanel';
import { DraftsReview, type InitialDraftEdit } from './DraftsReview';
import { ErrorHelp } from './ErrorHelp';
import styles from './ImportScreen.module.css';

export interface ImportScreenProps {
  view: ImportView;
  onStart?: (input: ImportInput, options: ImportOptions) => Promise<void>;
  onRerun?: () => Promise<void>;
  onAdopt?: (checkedIds: string[], listedIds: string[]) => Promise<void>;
  onOpenLesson?: () => void;
  initialEdit?: InitialDraftEdit;
  onValidateQuote?: (quote: string) => Promise<boolean>;
  onSaveDraft?: (cardId: string, values: DraftEditValues) => Promise<DraftRow>;
  onDraftSaved?: (row: DraftRow) => void;
  onBrowserRetry?: () => Promise<void>;
}

const modes = (['link', 'pdf', 'text'] as const).map(mode => ({
  value: mode, mode, label: t(`import.mode.${mode}`), testId: 'im-mode-' + mode,
}));

function usePendingAction() {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  async function invoke(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await action();
    } catch {
      // The owner supplies failure details through ImportView.error and log.
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { pending, invoke };
}

function matchesSource(view: ImportView, input: ImportInput, submittedFile?: File) {
  if (input.mode !== view.mode) return false;
  if (input.mode === 'link') return input.url.trim() === view.input.url.trim();
  if (input.mode === 'text') return input.text === view.input.text;
  return !!input.file && input.file === submittedFile && input.file.name === view.input.fileName;
}

export function ImportScreen({
  view, onStart, onRerun, onAdopt, onOpenLesson, initialEdit, onValidateQuote, onSaveDraft, onDraftSaved, onBrowserRetry,
}: ImportScreenProps) {
  const [input, setInput] = useState<ImportInput>(() => ({ mode: view.mode, url: view.input.url, text: view.input.text }));
  const [options, setOptions] = useState<ImportOptions>(() => ({
    deck: view.options.deck, kind: view.options.kind, size: view.options.size,
  }));
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [submittedFile, setSubmittedFile] = useState<File>();
  const start = usePendingAction();
  const adopt = usePendingAction();
  const browser = usePendingAction();
  const run = runButton(view, matchesSource(view, input, submittedFile), input);
  const busy = run.busy || start.pending;
  const showBrowserAction = !!view.browserAction && view.phase === 'error' && !busy &&
    input.mode === 'link' && input.url.trim() === view.input.url.trim();
  const frameValidate = onValidateQuote ?? (view.edit ? async () => true : undefined);
  const frameSave = onSaveDraft ?? (view.edit
    ? async (cardId, values) => ({
      id: cardId, q: values.q, a: values.one, one: values.one,
      pts: values.ptsText.split('\n').map(line => line.trim()).filter(Boolean),
      deep: values.deep, quote: values.quote, verified: true,
    })
    : undefined);

  function changeInput(patch: Partial<ImportInput>) {
    setInput(previous => ({ ...previous, ...patch }));
  }
  function changeMode(mode: ImportMode) {
    changeInput({ mode });
  }
  function switchToText() {
    flushSync(() => changeMode('text'));
    textRef.current?.focus();
  }

  return <>
    <h1 className={styles.title} data-testid="im-title">{t('import.title')}</h1>
    <form className={styles.form} data-testid="im-form" noValidate onSubmit={event => {
      event.preventDefault();
      const again = run.key === 'import.run.again' && !!onRerun;
      if (!run.disabled && (again || onStart)) void start.invoke(async () => {
        if (again) {
          await onRerun!();
          return;
        }
        await onStart!(input, options);
        setSubmittedFile(input.mode === 'pdf' ? input.file : undefined);
      });
    }}>
      <Segment data-testid="im-mode" options={modes} value={input.mode} onChange={changeMode} />
      <SourceField input={input} onChange={changeInput} initialFileName={view.input.fileName} textRef={textRef} />
      <OptionsRow options={options} decks={view.options.decks} onChange={setOptions} />
      <div><Button type="submit" disabled={run.disabled || busy} data-testid="im-run" data-busy={busy || undefined}>
        {t(busy ? 'import.run.busy' : run.key)}
      </Button></div>
    </form>
    <LogPanel view={view} mode={input.mode} showBrowserAction={showBrowserAction}
      onBrowserRetry={onBrowserRetry ? () => { void browser.invoke(onBrowserRetry); } : undefined} />
    {view.phase === 'review' && view.drafts && view.drafts.total > 0 && (
      <DraftsReview key={view.sourceId} view={view} total={view.drafts.total} pending={adopt.pending}
        onAdopt={(ids, listed) => { if (onAdopt) void adopt.invoke(() => onAdopt(ids, listed)); }} onOpenLesson={onOpenLesson}
        initialEdit={initialEdit ?? view.edit} onValidateQuote={frameValidate} onSaveDraft={frameSave} onDraftSaved={onDraftSaved} />
    )}
    {view.phase === 'error' && view.error && <ErrorHelp reason={view.error.reason} mode={input.mode} onSwitch={switchToText} />}
  </>;
}
