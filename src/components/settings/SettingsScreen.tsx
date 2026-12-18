'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  resetSettingsAction,
  saveSettingsAction,
  type SettingsActionResult,
  type SettingsResetResult,
} from '@/app/actions/settings';
import { t } from '@/copy/zh-CN';
import {
  DAILY_NEW_LIMIT_MAX,
  DAILY_NEW_LIMIT_MIN,
  DEFAULT_DAILY_NEW_LIMIT,
  DEFAULT_MAX_INTERVAL_DAYS,
  parseDailyNewLimit,
  parseFontScale,
  parseMaxIntervalDays,
  parseModelId,
  parseTheme,
  type FontScale,
  type MaxIntervalDays,
  type SettingsPatchInput,
  type Theme,
} from '@/lib/settings/schema';
import type { SettingsView } from '@/lib/view/types';
import { DailyNewStepper } from './DailyNewStepper';
import { ExportSection, type ExportRequester } from './ExportSection';
import { ThemePreview } from './ThemePreview';
import styles from './SettingsScreen.module.css';

export type ModelListResponse = { ok: boolean; models?: string[] };

export type ResetActionResult = SettingsResetResult | { ok: false };

export interface SettingsScreenProps {
  view: SettingsView;
  saveAction?: (patch: SettingsPatchInput) => Promise<SettingsActionResult>;
  resetAction?: () => Promise<ResetActionResult>;
  fetchModels?: () => Promise<ModelListResponse>;
  requestExport?: ExportRequester;
}

type HintKind = 'idle' | 'fetching' | 'loaded' | 'fetchError';

interface SettingsSnapshot {
  theme: Theme;
  fontScale: FontScale;
  dailyNewLimit: number;
  dailyDraft: string;
  dailyError: string;
  maxIntervalDays: MaxIntervalDays;
  modelId: string;
  modelDraft: string;
  modelError: string;
  modelFetch: SettingsView['modelFetch'];
  choices: string[];
  hintKind: HintKind;
  hintError: string;
}

const themeMeta: readonly { value: Theme; testId: string; labelKey: Parameters<typeof t>[0] }[] = [
  { value: 'system', testId: 'st-theme-system', labelKey: 'settings.theme.system' },
  { value: 'light', testId: 'st-theme-light', labelKey: 'settings.theme.light' },
  { value: 'dark', testId: 'st-theme-dark', labelKey: 'settings.theme.dark' },
];

const scaleMeta: readonly { value: FontScale; testId: string; labelKey: Parameters<typeof t>[0] }[] = [
  { value: 1, testId: 'st-scale-standard', labelKey: 'settings.scale.standard' },
  { value: 1.15, testId: 'st-scale-medium', labelKey: 'settings.scale.medium' },
  { value: 1.25, testId: 'st-scale-large', labelKey: 'settings.scale.large' },
];

const intervalMeta: readonly { value: MaxIntervalDays; testId: string; labelKey: Parameters<typeof t>[0] }[] = [
  { value: 60, testId: 'st-interval-60', labelKey: 'settings.maxInterval.days60' },
  { value: 120, testId: 'st-interval-120', labelKey: 'settings.maxInterval.days120' },
  { value: 240, testId: 'st-interval-240', labelKey: 'settings.maxInterval.days240' },
  { value: 365, testId: 'st-interval-365', labelKey: 'settings.maxInterval.days365' },
];

function applyRootTheme(theme: Theme): void {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

function applyRootFontScale(scale: FontScale): void {
  if (scale === 1) document.documentElement.style.removeProperty('--font-scale');
  else document.documentElement.style.setProperty('--font-scale', String(scale));
}

function nextWriteSeq(counter: { current: number }): number {
  const base = Date.now() * 1000;
  counter.current = base > counter.current ? base : counter.current + 1;
  return counter.current;
}

async function defaultFetchModels(): Promise<ModelListResponse> {
  try {
    const response = await fetch('/api/settings/models', { cache: 'no-store' });
    if (!response.ok) return { ok: false };
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return { ok: false };
    const record = body as { ok?: unknown; models?: unknown };
    if (record.ok !== true || !Array.isArray(record.models)) return { ok: false };
    return { ok: true, models: record.models.filter((item): item is string => typeof item === 'string') };
  } catch {
    return { ok: false };
  }
}

export function SettingsScreen({
  view,
  saveAction,
  resetAction,
  fetchModels = defaultFetchModels,
  requestExport,
}: SettingsScreenProps) {
  const [theme, setTheme] = useState<Theme>(view.theme);
  const [fontScale, setFontScale] = useState<FontScale>(view.fontScale);
  const [dailyNewLimit, setDailyNewLimit] = useState(view.dailyNewLimit);
  const [dailyDraft, setDailyDraft] = useState(view.dailyNewDraft);
  const [dailyError, setDailyError] = useState(view.dailyNewError);
  const [maxIntervalDays, setMaxIntervalDays] = useState<MaxIntervalDays>(view.maxIntervalDays);
  const [modelId, setModelId] = useState(view.modelId);
  const [modelDraft, setModelDraft] = useState(view.modelDraft);
  const [modelError, setModelError] = useState(
    view.modelHintKind === 'error' ? (view.modelHintError || t('settings.model.error')) : '',
  );
  const [modelFetch, setModelFetch] = useState(view.modelFetch);
  const [choices, setChoices] = useState<string[]>(view.modelOptions);
  const [hintKind, setHintKind] = useState<HintKind>(
    view.modelHintKind === 'error' ? 'idle' : view.modelHintKind,
  );
  const [hintError, setHintError] = useState(
    view.modelHintKind === 'fetchError' ? (view.modelHintError || t('settings.model.fetchError')) : '',
  );
  const [statusText, setStatusText] = useState(view.statusText || t('settings.status.idle'));
  const [feedbackText, setFeedbackText] = useState(view.feedbackText);
  const today = view.today;
  const presets = view.presets;

  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchSeq = useRef(0);
  const saveSeq = useRef(0);
  const writeSeq = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    applyRootTheme(theme);
    applyRootFontScale(fontScale);
  }, [theme, fontScale]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      saveSeq.current += 1;
      fetchSeq.current += 1;
      if (feedbackTimer.current) {
        clearTimeout(feedbackTimer.current);
        feedbackTimer.current = null;
      }
    };
  }, []);

  function isCurrent(generation: number): boolean {
    return mounted.current && generation === saveSeq.current;
  }

  function callSave(patch: SettingsPatchInput, seq: number): Promise<SettingsActionResult> {
    return saveAction ? saveAction(patch) : saveSettingsAction(patch, { seq });
  }

  function callReset(seq: number): Promise<ResetActionResult> {
    return resetAction ? resetAction() : resetSettingsAction({ seq });
  }

  function clearFeedback() {
    if (feedbackTimer.current) {
      clearTimeout(feedbackTimer.current);
      feedbackTimer.current = null;
    }
    if (mounted.current) setFeedbackText('');
  }

  function showFeedback(text: string) {
    if (!mounted.current) return;
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    setFeedbackText(text);
    feedbackTimer.current = setTimeout(() => {
      feedbackTimer.current = null;
      if (mounted.current) setFeedbackText('');
    }, 3000);
  }

  function markSaved() {
    if (!mounted.current) return;
    setStatusText(t('settings.status.saved'));
    showFeedback(t('settings.status.saved'));
  }

  function markInvalid() {
    if (!mounted.current) return;
    setStatusText(t('settings.status.unsaved'));
    clearFeedback();
  }

  async function changeTheme(value: Theme) {
    const generation = ++saveSeq.current;
    const seq = nextWriteSeq(writeSeq);
    const previous = theme;
    setTheme(value);
    applyRootTheme(value);
    try {
      const result = await callSave({ theme: value }, seq);
      if (!isCurrent(generation)) return;
      if (!result.ok) {
        setTheme(previous);
        applyRootTheme(previous);
        markInvalid();
        return;
      }
      setTheme(result.settings.theme);
      applyRootTheme(result.settings.theme);
      markSaved();
    } catch {
      if (!isCurrent(generation)) return;
      setTheme(previous);
      applyRootTheme(previous);
      markInvalid();
    }
  }

  async function changeFontScale(value: FontScale) {
    const generation = ++saveSeq.current;
    const seq = nextWriteSeq(writeSeq);
    const previous = fontScale;
    setFontScale(value);
    applyRootFontScale(value);
    try {
      const result = await callSave({ fontScale: value }, seq);
      if (!isCurrent(generation)) return;
      if (!result.ok) {
        setFontScale(previous);
        applyRootFontScale(previous);
        markInvalid();
        return;
      }
      setFontScale(result.settings.fontScale);
      applyRootFontScale(result.settings.fontScale);
      markSaved();
    } catch {
      if (!isCurrent(generation)) return;
      setFontScale(previous);
      applyRootFontScale(previous);
      markInvalid();
    }
  }

  async function changeMaxInterval(value: MaxIntervalDays) {
    const generation = ++saveSeq.current;
    const seq = nextWriteSeq(writeSeq);
    const previous = maxIntervalDays;
    setMaxIntervalDays(value);
    try {
      const result = await callSave({ maxIntervalDays: value }, seq);
      if (!isCurrent(generation)) return;
      if (!result.ok) {
        setMaxIntervalDays(previous);
        markInvalid();
        return;
      }
      setMaxIntervalDays(result.settings.maxIntervalDays);
      markSaved();
    } catch {
      if (!isCurrent(generation)) return;
      setMaxIntervalDays(previous);
      markInvalid();
    }
  }

  async function commitDaily(raw: string) {
    const generation = ++saveSeq.current;
    const value = parseDailyNewLimit(raw);
    if (value === null) {
      setDailyError(t('settings.dailyNew.error'));
      markInvalid();
      return;
    }
    setDailyError('');
    setDailyDraft(String(value));
    if (value === dailyNewLimit) {
      if (!modelError) setStatusText(t('settings.status.idle'));
      return;
    }
    const seq = nextWriteSeq(writeSeq);
    const previous = dailyNewLimit;
    setDailyNewLimit(value);
    try {
      const result = await callSave({ dailyNewLimit: value }, seq);
      if (!isCurrent(generation)) return;
      if (!result.ok) {
        setDailyNewLimit(previous);
        setDailyDraft(String(previous));
        setDailyError(result.error || t('settings.dailyNew.error'));
        markInvalid();
        return;
      }
      setDailyNewLimit(result.settings.dailyNewLimit);
      setDailyDraft(String(result.settings.dailyNewLimit));
      markSaved();
    } catch {
      if (!isCurrent(generation)) return;
      setDailyNewLimit(previous);
      setDailyDraft(String(previous));
      setDailyError(t('settings.dailyNew.error'));
      markInvalid();
    }
  }

  function escapeDaily() {
    setDailyDraft(String(dailyNewLimit));
    setDailyError('');
    if (!modelError) setStatusText(t('settings.status.idle'));
  }

  function stepDaily(delta: 1 | -1) {
    const next = Math.max(DAILY_NEW_LIMIT_MIN, Math.min(DAILY_NEW_LIMIT_MAX, dailyNewLimit + delta));
    void commitDaily(String(next));
  }

  async function commitModel(raw: string) {
    const generation = ++saveSeq.current;
    const value = parseModelId(raw);
    if (value === null) {
      setModelError(t('settings.model.error'));
      markInvalid();
      return;
    }
    setModelError('');
    setModelDraft(value);
    if (value === modelId) {
      if (!dailyError) setStatusText(t('settings.status.idle'));
      return;
    }
    const seq = nextWriteSeq(writeSeq);
    const previous = modelId;
    setModelId(value);
    try {
      const result = await callSave({ modelId: value }, seq);
      if (!isCurrent(generation)) return;
      if (!result.ok) {
        setModelId(previous);
        setModelDraft(previous);
        setModelError(result.error || t('settings.model.error'));
        markInvalid();
        return;
      }
      setModelId(result.settings.effectiveModelId);
      setModelDraft(result.settings.effectiveModelId);
      markSaved();
    } catch {
      if (!isCurrent(generation)) return;
      setModelId(previous);
      setModelDraft(previous);
      setModelError(t('settings.model.error'));
      markInvalid();
    }
  }

  function escapeModel() {
    setModelDraft(modelId);
    setModelError('');
    if (!dailyError) setStatusText(t('settings.status.idle'));
  }

  async function fetchModelList() {
    if (modelFetch === 'fetching') return;
    const token = ++fetchSeq.current;
    setModelFetch('fetching');
    setHintKind('fetching');
    setHintError('');
    try {
      const result = await fetchModels();
      if (token !== fetchSeq.current || !mounted.current) return;
      if (result.ok && Array.isArray(result.models)) {
        const unique = Array.from(new Set(result.models.map(item => item.trim()).filter(Boolean)));
        setChoices(unique);
        setModelFetch('loaded');
        setHintKind('loaded');
        setHintError('');
      } else {
        setModelFetch('error');
        setHintKind('fetchError');
        setHintError(t('settings.model.fetchError'));
      }
    } catch {
      if (token !== fetchSeq.current || !mounted.current) return;
      setModelFetch('error');
      setHintKind('fetchError');
      setHintError(t('settings.model.fetchError'));
    }
  }

  function snapshotSettings(): SettingsSnapshot {
    return {
      theme,
      fontScale,
      dailyNewLimit,
      dailyDraft,
      dailyError,
      maxIntervalDays,
      modelId,
      modelDraft,
      modelError,
      modelFetch,
      choices: [...choices],
      hintKind,
      hintError,
    };
  }

  function restoreSettings(snapshot: SettingsSnapshot) {
    setTheme(snapshot.theme);
    applyRootTheme(snapshot.theme);
    setFontScale(snapshot.fontScale);
    applyRootFontScale(snapshot.fontScale);
    setDailyNewLimit(snapshot.dailyNewLimit);
    setDailyDraft(snapshot.dailyDraft);
    setDailyError(snapshot.dailyError);
    setMaxIntervalDays(snapshot.maxIntervalDays);
    setModelId(snapshot.modelId);
    setModelDraft(snapshot.modelDraft);
    setModelError(snapshot.modelError);
    const wasFetching = snapshot.modelFetch === 'fetching';
    setModelFetch(wasFetching ? 'idle' : snapshot.modelFetch);
    setChoices([...snapshot.choices]);
    setHintKind(wasFetching ? 'idle' : snapshot.hintKind);
    setHintError(wasFetching ? '' : snapshot.hintError);
  }

  async function resetAll() {
    const generation = ++saveSeq.current;
    const seq = nextWriteSeq(writeSeq);
    const snapshot = snapshotSettings();
    fetchSeq.current += 1;
    clearFeedback();
    setModelFetch('idle');
    setHintKind('idle');
    setHintError('');
    setChoices([...presets]);
    setDailyError('');
    setModelError('');
    setTheme('system');
    applyRootTheme('system');
    setFontScale(1);
    applyRootFontScale(1);
    setDailyNewLimit(DEFAULT_DAILY_NEW_LIMIT);
    setDailyDraft(String(DEFAULT_DAILY_NEW_LIMIT));
    setMaxIntervalDays(DEFAULT_MAX_INTERVAL_DAYS);
    try {
      const result = await callReset(seq);
      if (!isCurrent(generation)) return;
      if (!result.ok) {
        restoreSettings(snapshot);
        markInvalid();
        return;
      }
      const next = result.settings;
      setTheme(next.theme);
      applyRootTheme(next.theme);
      setFontScale(next.fontScale);
      applyRootFontScale(next.fontScale);
      setDailyNewLimit(next.dailyNewLimit);
      setDailyDraft(String(next.dailyNewLimit));
      setMaxIntervalDays(next.maxIntervalDays);
      setModelId(next.effectiveModelId);
      setModelDraft(next.effectiveModelId);
      setStatusText(t('settings.status.reset'));
      showFeedback(t('settings.status.reset'));
    } catch {
      if (!isCurrent(generation)) return;
      restoreSettings(snapshot);
      markInvalid();
    }
  }

  function handleGroupKeyDown(event: KeyboardEvent<HTMLDivElement>, onSelect: (value: string) => void) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    if (!buttons.length) return;
    const current = buttons.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    const next = buttons[(current + step + buttons.length) % buttons.length]!;
    next.focus();
    if (next.dataset.value !== undefined) onSelect(next.dataset.value);
  }

  const remaining = Math.min(today.eligibleNew, Math.max(0, dailyNewLimit - today.learnedNewToday));
  const summaryText = t('settings.dailyNew.summary', { remaining, reviewDue: today.reviewDue });
  const busy = modelFetch === 'fetching';
  const statusBad = statusText === t('settings.status.unsaved');
  const selectOptions = modelId && !choices.includes(modelId)
    ? [modelId, ...choices.filter(item => item !== modelId)]
    : choices;
  let hintState: 'idle' | 'fetching' | 'loaded' | 'error' = 'idle';
  let hintText = '';
  let hintTone = '';
  if (modelFetch === 'fetching' || hintKind === 'fetching') {
    hintState = 'fetching';
    hintText = t('settings.model.fetchingHint');
  } else if (modelFetch === 'loaded' && hintKind === 'loaded') {
    hintState = 'loaded';
    hintText = t('settings.model.fetchedHint', { count: choices.length });
    hintTone = styles.good!;
  } else if (modelFetch === 'error' && hintKind === 'fetchError') {
    hintState = 'error';
    hintText = hintError || t('settings.model.fetchError');
    hintTone = styles.err!;
  }

  return <div className={styles.page} data-testid="st-page">
    <header className={styles.head} data-testid="st-head">
      <h1 className={styles.title} data-testid="st-title">{t('settings.title')}</h1>
      <span className={statusBad ? `${styles.status} ${styles.statusBad}` : styles.status}
        role="status" data-testid="st-status">{statusText}</span>
    </header>

    <section className={styles.section} data-testid="st-sec-appearance">
      <h2 className={styles.sectionTitle} data-testid="st-sec-title">{t('settings.appearance.title')}</h2>
      <div className={styles.sectionBody}>
        <div data-testid="st-row-theme">
          <div className={styles.label} data-testid="st-theme-label">{t('settings.theme.label')}</div>
          <div className={styles.themes} role="group" aria-label={t('settings.theme.label')}
            data-testid="st-theme" onKeyDown={event => handleGroupKeyDown(event, value => {
              const parsed = parseTheme(value);
              if (parsed) void changeTheme(parsed);
            })}>
            {themeMeta.map(option => <ThemePreview key={option.value} value={option.value}
              label={t(option.labelKey)} testId={option.testId} selected={theme === option.value}
              onSelect={value => void changeTheme(value)} />)}
          </div>
        </div>
        <div className={styles.row} data-testid="st-row-scale">
          <span className={styles.label} data-testid="st-scale-label">{t('settings.scale.label')}</span>
          <div className={styles.seg} role="group" aria-label={t('settings.scale.label')}
            data-testid="st-font-scale" onKeyDown={event => handleGroupKeyDown(event, value => {
              const parsed = parseFontScale(value);
              if (parsed !== null) void changeFontScale(parsed);
            })}>
            {scaleMeta.map(option => <button key={option.value} type="button"
              data-testid={option.testId} data-value={String(option.value)}
              aria-pressed={fontScale === option.value}
              onClick={() => void changeFontScale(option.value)}>{t(option.labelKey)}</button>)}
          </div>
        </div>
      </div>
    </section>

    <section className={styles.section} data-testid="st-sec-review">
      <h2 className={styles.sectionTitle} data-testid="st-sec-title">{t('settings.review.title')}</h2>
      <div className={styles.sectionBody}>
        <div className={styles.row} data-testid="st-row-daily">
          <div>
            <label htmlFor="daily" className={styles.label} data-testid="st-daily-label">
              {t('settings.dailyNew.label')}
            </label>
            <p id="summary" className={`${styles.note} ${styles.summary}`} data-testid="st-daily-hint">{summaryText}</p>
            <p id="dailyError" role="alert" className={`${styles.note} ${styles.err}`}
              data-testid="st-daily-err" hidden={!dailyError}>{t('settings.dailyNew.error')}</p>
          </div>
          <DailyNewStepper value={dailyNewLimit} draft={dailyDraft} invalid={!!dailyError}
            onDraftChange={setDailyDraft} onCommit={() => void commitDaily(dailyDraft)}
            onEscape={escapeDaily} onStep={stepDaily} />
        </div>
        <div className={styles.row} data-testid="st-row-interval">
          <div>
            <div className={styles.label} data-testid="st-interval-label">{t('settings.maxInterval.label')}</div>
            <p className={styles.note} data-testid="st-interval-hint">{t('settings.maxInterval.hint')}</p>
          </div>
          <div className={`${styles.seg} ${styles.interval}`} role="group"
            aria-label={t('settings.maxInterval.label')} data-testid="st-max-interval"
            onKeyDown={event => handleGroupKeyDown(event, value => {
              const parsed = parseMaxIntervalDays(value);
              if (parsed !== null) void changeMaxInterval(parsed);
            })}>
            {intervalMeta.map(option => <button key={option.value} type="button"
              data-testid={option.testId} data-value={String(option.value)}
              aria-pressed={maxIntervalDays === option.value}
              onClick={() => void changeMaxInterval(option.value)}>{t(option.labelKey)}</button>)}
          </div>
        </div>
      </div>
    </section>

    <section className={styles.section} data-testid="st-sec-model">
      <h2 className={styles.sectionTitle} data-testid="st-sec-title">{t('settings.model.title')}</h2>
      <div className={`${styles.sectionBody} ${styles.modelPanel}`}>
        <div id="modelRow" data-testid="st-model-row">
          <label htmlFor="model" className={styles.label} data-testid="st-model-label">
            {t('settings.model.label')}
          </label>
          <p className={styles.note} data-testid="st-model-desc">{t('settings.model.description')}</p>
          <div className={`${styles.flex} ${styles.model}`} data-testid="st-model-ctrl">
            <input
              id="model"
              className={styles.field}
              data-testid="st-model-id"
              aria-label={t('settings.model.inputLabel')}
              aria-describedby="modelError"
              aria-invalid={modelError ? 'true' : 'false'}
              placeholder={t('settings.model.placeholder')}
              spellCheck={false}
              value={modelDraft}
              onChange={event => setModelDraft(event.target.value)}
              onBlur={() => void commitModel(modelDraft)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  escapeModel();
                } else if (event.key === 'Enter') {
                  void commitModel(modelDraft);
                }
              }}
            />
            <button
              type="button"
              className={`${styles.ghost} ${styles.fetchBtn}`}
              data-testid="st-model-fetch"
              disabled={busy}
              aria-disabled={busy}
              aria-busy={busy}
              onClick={() => void fetchModelList()}
            >{t(busy ? 'settings.model.fetching' : 'settings.model.fetch')}</button>
          </div>
          <p id="modelError" role="alert" className={`${styles.note} ${styles.err}`}
            data-testid="st-model-err" hidden={!modelError}>{t('settings.model.error')}</p>
        </div>
        <div id="listRow" data-testid="st-model-list-row">
          <div className={styles.choose} data-testid="st-model-select-wrap">
            <select
              id="options"
              data-testid="st-model-select"
              aria-label={t('settings.model.selectLabel')}
              disabled={busy}
              value={modelId}
              onChange={event => void commitModel(event.target.value)}
            >
              {selectOptions.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>
          <p id="hint" role="status" data-testid="st-model-hint" data-state={hintState}
            className={`${styles.note} ${styles.hint} ${hintTone}`}
            hidden={hintState === 'idle'}>{hintText}</p>
        </div>
      </div>
    </section>

    <ExportSection requestExport={requestExport} />

    <footer className={styles.footer} data-testid="st-footer">
      <button type="button" className={styles.ghost} data-testid="st-reset"
        onClick={() => void resetAll()}>{t('settings.reset')}</button>
      <small className={styles.small} role="status" data-testid="st-feedback">{feedbackText}</small>
    </footer>
  </div>;
}
