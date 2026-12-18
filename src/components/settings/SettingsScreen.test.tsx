import { createHash } from 'node:crypto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from '@/components/shell/Shell';
import { t } from '@/copy/zh-CN';
import { DEFAULT_SETTINGS, type SettingsPatchInput } from '@/lib/settings/schema';
import { fixtureView } from '@/lib/view/fixture';
import type { SettingsView } from '@/lib/view/types';

vi.mock('@/app/actions/settings', () => ({
  saveSettingsAction: vi.fn(),
  resetSettingsAction: vi.fn(),
}));

import type { SettingsActionResult, SettingsResetResult } from '@/app/actions/settings';
import { SettingsScreen, type ModelListResponse, type ResetActionResult } from './SettingsScreen';

function defaultView(): SettingsView {
  return fixtureView('settings-default').settings!;
}

function renderSettings(
  view: SettingsView = defaultView(),
  options: {
    saveAction?: (patch: SettingsPatchInput) => Promise<SettingsActionResult>;
    resetAction?: () => Promise<ResetActionResult>;
    fetchModels?: () => Promise<ModelListResponse>;
    requestExport?: (kind: 'backup' | 'csv', signal: AbortSignal) => Promise<Response>;
  } = {},
) {
  const state = {
    theme: view.theme, fontScale: view.fontScale, dailyNewLimit: view.dailyNewLimit,
    maxIntervalDays: view.maxIntervalDays, modelId: null as string | null,
    effectiveModelId: view.modelId,
  };
  const saveAction = vi.fn(async (patch: SettingsPatchInput): Promise<SettingsActionResult> => {
    if (patch.theme !== undefined) state.theme = patch.theme as typeof state.theme;
    if (patch.fontScale !== undefined) state.fontScale = patch.fontScale as typeof state.fontScale;
    if (patch.dailyNewLimit !== undefined) state.dailyNewLimit = patch.dailyNewLimit as number;
    if (patch.maxIntervalDays !== undefined) state.maxIntervalDays = patch.maxIntervalDays as typeof state.maxIntervalDays;
    if (patch.modelId !== undefined) {
      state.modelId = patch.modelId as string;
      state.effectiveModelId = patch.modelId as string;
    }
    return { ok: true, settings: { ...state } };
  });
  const resetAction = vi.fn(async (): Promise<SettingsResetResult> => ({
    ok: true, settings: { ...DEFAULT_SETTINGS, effectiveModelId: DEFAULT_SETTINGS.modelId ?? 'group/token-plan' },
  }));
  const fetchModels = vi.fn(async (): Promise<ModelListResponse> => ({ ok: false }));
  const utils = render(<SettingsScreen view={view}
    saveAction={options.saveAction ?? saveAction} resetAction={options.resetAction ?? resetAction}
    fetchModels={options.fetchModels ?? fetchModels} requestExport={options.requestExport} />);
  return { ...utils, saveAction, resetAction, fetchModels };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const modelList = fixtureView('settings-models-loaded').settings!.modelOptions;

const BASE_SETTINGS_STOPS = [
  'st-theme-system', 'st-theme-light', 'st-theme-dark',
  'st-scale-standard', 'st-scale-medium', 'st-scale-large',
  'st-daily-minus', 'st-daily-new', 'st-daily-plus',
  'st-interval-60', 'st-interval-120', 'st-interval-240', 'st-interval-365',
  'st-model-id', 'st-model-fetch', 'st-model-select',
];

function tabStops(root: ParentNode = document.body): string[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button, input, select'))
    .filter(element => element.tabIndex >= 0
      && !element.hasAttribute('disabled')
      && !element.closest('[hidden]'))
    .map(element => element.dataset.testid ?? '');
}

function exportResponse(kind: 'backup' | 'csv', bytes = new Uint8Array([80, 75, 3, 4])) {
  const backup = kind === 'backup';
  const digest = createHash('sha256').update(Buffer.from(bytes)).digest('hex');
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': backup ? 'application/zip' : 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${backup ? 'shixi-backup-20261217T000000Z.zip' : 'shixi-anki-20261217T000000Z.csv'}"`,
      'X-Shixi-Bytes': String(bytes.byteLength),
      'X-Shixi-SHA256': digest,
    },
  });
}

function stubExportDownload() {
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:stub');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return () => {
    create.mockRestore();
    revoke.mockRestore();
    click.mockRestore();
  };
}

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.removeProperty('--font-scale');
  vi.useRealTimers();
});

describe('P1-04 settings screen structure (S-ST-01–04)', () => {
  it('S-ST-01 renders the settings screen inside the shell with settings nav current', () => {
    const view = defaultView();
    render(<Shell view={{ screen: 'settings', due: view.today.due }}>
      <SettingsScreen view={view} saveAction={vi.fn()} resetAction={vi.fn()} fetchModels={vi.fn()} />
    </Shell>);
    const nav = screen.getByTestId('sh-side');
    const settingsLink = within(nav).getByRole('link', { name: t('nav.settings') });
    expect(settingsLink).toHaveAttribute('href', '/settings');
    expect(settingsLink).toHaveAttribute('data-target', 'settings');
    expect(settingsLink).toHaveAttribute('aria-current', 'page');
    expect(settingsLink.querySelector('[data-testid="sh-nav-badge"]')).toBeNull();
    expect(within(nav).getAllByRole('link').slice(0, 4).every(link => !link.hasAttribute('aria-current'))).toBe(true);
    expect(screen.getByTestId('st-page')).toBeVisible();
    expect(screen.getAllByTestId('st-sec-title').map(el => el.textContent)).toEqual([
      t('settings.appearance.title'), t('settings.review.title'), t('settings.model.title'),
    ]);
    expect(screen.getByTestId('st-title')).toHaveTextContent(t('settings.title'));
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.idle'));
  });

  it('S-ST-02 renders the three theme cards and three font scale options', () => {
    renderSettings();
    const theme = screen.getByTestId('st-theme');
    expect(theme).toHaveAttribute('role', 'group');
    expect(theme).toHaveAttribute('aria-label', t('settings.theme.label'));
    const themes = within(theme).getAllByRole('button');
    expect(themes.map(button => button.dataset.value)).toEqual(['system', 'light', 'dark']);
    expect(themes.map(button => button.textContent)).toEqual([
      t('settings.theme.system'), t('settings.theme.light'), t('settings.theme.dark'),
    ]);
    expect(themes.map(button => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    for (const button of themes) {
      const land = button.querySelector('[aria-hidden="true"]');
      expect(land).toBeTruthy();
      expect(button.querySelector('img, svg')).toBeNull();
    }
    const font = screen.getByTestId('st-font-scale');
    expect(font).toHaveAttribute('role', 'group');
    expect(font).toHaveAttribute('aria-label', t('settings.scale.label'));
    const scales = within(font).getAllByRole('button');
    expect(scales.map(button => button.dataset.value)).toEqual(['1', '1.15', '1.25']);
    expect(scales.map(button => button.textContent)).toEqual([
      t('settings.scale.standard'), t('settings.scale.medium'), t('settings.scale.large'),
    ]);
    expect(scales.map(button => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  });

  it('S-ST-03 renders the daily stepper, summary and four interval options', () => {
    renderSettings();
    const input = screen.getByTestId('st-daily-new') as HTMLInputElement;
    expect(input).toHaveValue('20');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('maxlength', '5');
    expect(input).toHaveAttribute('aria-describedby', 'dailyError');
    expect(screen.getByTestId('st-daily-minus')).toHaveAttribute('aria-label', t('settings.dailyNew.decrease'));
    expect(screen.getByTestId('st-daily-plus')).toHaveAttribute('aria-label', t('settings.dailyNew.increase'));
    expect(screen.getByTestId('st-daily-minus')).toHaveTextContent(t('settings.dailyNew.minus'));
    expect(screen.getByTestId('st-daily-plus')).toHaveTextContent(t('settings.dailyNew.plus'));
    expect(screen.getByTestId('st-daily-hint')).toHaveTextContent(t('settings.dailyNew.summary', { remaining: 20, reviewDue: 3 }));
    expect(screen.getByTestId('st-daily-err')).not.toBeVisible();
    expect(screen.getByTestId('st-daily-err')).toHaveAttribute('role', 'alert');
    const interval = screen.getByTestId('st-max-interval');
    expect(interval).toHaveAttribute('role', 'group');
    expect(interval).toHaveAttribute('aria-label', t('settings.maxInterval.label'));
    const buttons = within(interval).getAllByRole('button');
    expect(buttons.map(button => button.dataset.value)).toEqual(['60', '120', '240', '365']);
    expect(buttons.map(button => button.textContent)).toEqual([
      t('settings.maxInterval.days60'), t('settings.maxInterval.days120'),
      t('settings.maxInterval.days240'), t('settings.maxInterval.days365'),
    ]);
    expect(buttons.map(button => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'true']);
    expect(screen.getByTestId('st-interval-hint')).toHaveTextContent(t('settings.maxInterval.hint'));
  });

  it('S-ST-04 renders the model controls and reset footer', () => {
    renderSettings();
    const input = screen.getByTestId('st-model-id') as HTMLInputElement;
    expect(input).toHaveValue('group/token-plan');
    expect(input).toHaveAttribute('aria-label', t('settings.model.inputLabel'));
    expect(input).toHaveAttribute('placeholder', t('settings.model.placeholder'));
    expect(input).toHaveAttribute('aria-describedby', 'modelError');
    expect(input).toHaveAttribute('spellcheck', 'false');
    expect(screen.getByTestId('st-model-label')).toHaveTextContent(t('settings.model.label'));
    expect(screen.getByTestId('st-model-desc')).toHaveTextContent(t('settings.model.description'));
    expect(screen.getByTestId('st-model-fetch')).toHaveTextContent(t('settings.model.fetch'));
    const select = screen.getByTestId('st-model-select') as HTMLSelectElement;
    expect(Array.from(select.options).map(option => option.value)).toEqual(['group/token-plan', 'auto/qwen4-max']);
    expect(select).toHaveValue('group/token-plan');
    expect(select).toHaveAttribute('aria-label', t('settings.model.selectLabel'));
    const hint = screen.getByTestId('st-model-hint');
    expect(hint).toHaveAttribute('data-state', 'idle');
    expect(hint).not.toBeVisible();
    expect(screen.getByTestId('st-footer')).toContainElement(screen.getByTestId('st-reset'));
    expect(screen.getByTestId('st-reset')).toHaveTextContent(t('settings.reset'));
    expect(screen.getByTestId('st-feedback')).toHaveTextContent('');
  });
});

describe('P1-04 settings behaviour (B-ST-02–09)', () => {
  it('B-ST-02 applies theme immediately and saves it', async () => {
    const user = userEvent.setup();
    const pending = deferred<SettingsActionResult>();
    let calls = 0;
    const saveAction = vi.fn(async (patch: SettingsPatchInput): Promise<SettingsActionResult> => {
      if (calls++ === 0) return pending.promise;
      return {
        ok: true,
        settings: {
          ...DEFAULT_SETTINGS,
          theme: (patch.theme ?? 'system') as typeof DEFAULT_SETTINGS.theme,
          effectiveModelId: 'group/token-plan',
        },
      };
    });
    renderSettings(defaultView(), { saveAction });
    await user.click(screen.getByTestId('st-theme-light'));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(saveAction).toHaveBeenCalledWith({ theme: 'light' });
    expect(screen.getByTestId('st-theme-light')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-theme-system')).toHaveAttribute('aria-pressed', 'false');
    await act(async () => pending.resolve({
      ok: true, settings: { ...DEFAULT_SETTINGS, theme: 'light', effectiveModelId: 'group/token-plan' },
    }));
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved')));
    expect(screen.getByTestId('st-feedback')).toHaveTextContent(t('settings.status.saved'));

    await user.click(screen.getByTestId('st-theme-dark'));
    expect(document.documentElement.dataset.theme).toBe('dark');
    await user.click(screen.getByTestId('st-theme-system'));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('B-ST-03 applies font scale immediately and saves it', async () => {
    const user = userEvent.setup();
    const { saveAction } = renderSettings();
    await user.click(screen.getByTestId('st-scale-medium'));
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.15');
    expect(saveAction).toHaveBeenCalledWith({ fontScale: 1.15 });
    expect(screen.getByTestId('st-scale-medium')).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByTestId('st-scale-large'));
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.25');
    await user.click(screen.getByTestId('st-scale-standard'));
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('');
    expect(saveAction).toHaveBeenLastCalledWith({ fontScale: 1 });
  });

  it('B-ST-04 saves a valid daily limit and updates the summary and stepper bounds', async () => {
    const user = userEvent.setup();
    const first = renderSettings();
    const { saveAction } = first;
    const input = screen.getByTestId('st-daily-new');
    await user.click(screen.getByTestId('st-daily-plus'));
    await waitFor(() => expect(input).toHaveValue('21'));
    expect(saveAction).toHaveBeenCalledWith({ dailyNewLimit: 21 });
    await waitFor(() => expect(screen.getByTestId('st-daily-hint'))
      .toHaveTextContent(t('settings.dailyNew.summary', { remaining: 21, reviewDue: 3 })));
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved'));
    await user.click(screen.getByTestId('st-daily-minus'));
    await waitFor(() => expect(input).toHaveValue('20'));
    first.unmount();

    const low = renderSettings({ ...defaultView(), dailyNewLimit: 5, dailyNewDraft: '5' });
    expect(screen.getByTestId('st-daily-minus')).toBeDisabled();
    expect(screen.getByTestId('st-daily-plus')).not.toBeDisabled();
    low.unmount();

    const high = renderSettings({ ...defaultView(), dailyNewLimit: 100, dailyNewDraft: '100' });
    expect(screen.getByTestId('st-daily-plus')).toBeDisabled();
    expect(screen.getByTestId('st-daily-minus')).not.toBeDisabled();
    high.unmount();
  });

  it('B-ST-04 rejects invalid limits without writing and supports Escape', async () => {
    const { saveAction } = renderSettings();
    const input = screen.getByTestId('st-daily-new');
    const error = screen.getByTestId('st-daily-err');
    for (const value of ['0', '4', '101', '20.5', '', 'abc']) {
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      expect(error).toBeVisible();
      expect(error).toHaveTextContent(t('settings.dailyNew.error'));
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveValue(value);
      expect(saveAction).not.toHaveBeenCalled();
      expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.unsaved'));
      expect(screen.getByTestId('st-feedback')).toHaveTextContent('');
      expect(screen.getByTestId('st-daily-hint')).toHaveTextContent(t('settings.dailyNew.summary', { remaining: 20, reviewDue: 3 }));
    }
    fireEvent.change(input, { target: { value: ' 30 ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(saveAction).toHaveBeenCalledWith({ dailyNewLimit: 30 }));
    await waitFor(() => expect(input).toHaveValue('30'));
    expect(error).not.toBeVisible();
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByTestId('st-daily-hint')).toHaveTextContent(t('settings.dailyNew.summary', { remaining: 30, reviewDue: 3 }));
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved')));

    fireEvent.change(input, { target: { value: '150' } });
    fireEvent.blur(input);
    expect(error).toBeVisible();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('30');
    expect(error).not.toBeVisible();
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.idle'));
  });

  it('B-ST-04 clamps remaining new cards to zero when today already exceeded the limit', () => {
    const view: SettingsView = {
      ...defaultView(), dailyNewLimit: 5, dailyNewDraft: '5',
      today: { ...defaultView().today, learnedNewToday: 10 },
    };
    renderSettings(view);
    expect(screen.getByTestId('st-daily-hint')).toHaveTextContent(t('settings.dailyNew.summary', { remaining: 0, reviewDue: 3 }));
  });

  it('B-ST-05 saves the max interval choice and updates its pressed state', async () => {
    const user = userEvent.setup();
    const { saveAction } = renderSettings();
    await user.click(screen.getByTestId('st-interval-120'));
    expect(screen.getByTestId('st-interval-120')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-interval-365')).toHaveAttribute('aria-pressed', 'false');
    expect(saveAction).toHaveBeenCalledWith({ maxIntervalDays: 120 });
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved')));
  });

  it('B-ST-06 trims and saves a model ID, adds a custom option and rejects blanks', async () => {
    const user = userEvent.setup();
    const { saveAction } = renderSettings();
    const input = screen.getByTestId('st-model-id');
    const select = screen.getByTestId('st-model-select');
    const error = screen.getByTestId('st-model-err');

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    expect(error).toBeVisible();
    expect(error).toHaveTextContent(t('settings.model.error'));
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(saveAction).not.toHaveBeenCalled();
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.unsaved'));
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('group/token-plan');
    expect(error).not.toBeVisible();

    fireEvent.change(input, { target: { value: '  auto/qwen4-max  ' } });
    fireEvent.blur(input);
    await waitFor(() => expect(saveAction).toHaveBeenCalledWith({ modelId: 'auto/qwen4-max' }));
    await waitFor(() => expect(input).toHaveValue('auto/qwen4-max'));
    expect(select).toHaveValue('auto/qwen4-max');
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved')));

    await user.clear(input);
    await user.type(input, 'custom/model{Enter}');
    await waitFor(() => expect(saveAction).toHaveBeenCalledWith({ modelId: 'custom/model' }));
    await waitFor(() => expect(select).toHaveValue('custom/model'));
    expect(Array.from((select as HTMLSelectElement).options).map(option => option.value))
      .toEqual(['custom/model', 'group/token-plan', 'auto/qwen4-max']);
  });

  it('B-ST-07 fetches model options with busy lock, success count, select sync and error retention', async () => {
    const user = userEvent.setup();
    const pending = deferred<ModelListResponse>();
    const fetchModels = vi.fn(() => pending.promise);
    const customView: SettingsView = {
      ...defaultView(), modelId: 'custom/model', modelDraft: 'custom/model',
      modelOptions: [...defaultView().presets],
    };
    const { saveAction } = renderSettings(customView, { fetchModels });
    const button = screen.getByTestId('st-model-fetch');
    const select = screen.getByTestId('st-model-select') as HTMLSelectElement;
    const hint = screen.getByTestId('st-model-hint');

    await user.click(button);
    expect(fetchModels).toHaveBeenCalledTimes(1);
    expect(button).toHaveTextContent(t('settings.model.fetching'));
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(select).toBeDisabled();
    expect(hint).toBeVisible();
    expect(hint).toHaveAttribute('data-state', 'fetching');
    expect(hint).toHaveTextContent(t('settings.model.fetchingHint'));
    fireEvent.click(button);
    expect(fetchModels).toHaveBeenCalledTimes(1);

    await act(async () => pending.resolve({ ok: true, models: modelList }));
    await waitFor(() => expect(hint).toHaveAttribute('data-state', 'loaded'));
    expect(hint).toHaveTextContent(t('settings.model.fetchedHint', { count: 17 }));
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'false');
    expect(select).not.toBeDisabled();
    expect(Array.from(select.options).map(option => option.value)).toEqual(['custom/model', ...modelList]);
    expect(select).toHaveValue('custom/model');
    expect(select.options).toHaveLength(18);
    expect(saveAction).not.toHaveBeenCalled();

    await user.selectOptions(select, 'gemini-2.5-pro');
    await waitFor(() => expect(saveAction).toHaveBeenCalledWith({ modelId: 'gemini-2.5-pro' }));
    await waitFor(() => expect(screen.getByTestId('st-model-id')).toHaveValue('gemini-2.5-pro'));
    await waitFor(() => expect(select).toHaveValue('gemini-2.5-pro'));

  });

  it('B-ST-07 failure keeps the current ID and options and allows retry', async () => {
    const user = userEvent.setup();
    const fetchModels = vi.fn(async (): Promise<ModelListResponse> => ({ ok: false }));
    renderSettings(defaultView(), { fetchModels });
    const hint = screen.getByTestId('st-model-hint');
    await user.click(screen.getByTestId('st-model-fetch'));
    await waitFor(() => expect(hint).toHaveAttribute('data-state', 'error'));
    expect(hint).toHaveTextContent(t('settings.model.fetchError'));
    expect(hint).toBeVisible();
    expect(screen.getByTestId('st-model-id')).toHaveValue('group/token-plan');
    expect(screen.getByTestId('st-model-select')).toHaveValue('group/token-plan');
    expect(Array.from((screen.getByTestId('st-model-select') as HTMLSelectElement).options).map(o => o.value))
      .toEqual(['group/token-plan', 'auto/qwen4-max']);
    expect(screen.getByTestId('st-model-fetch')).not.toBeDisabled();
    await user.click(screen.getByTestId('st-model-fetch'));
    expect(fetchModels).toHaveBeenCalledTimes(2);
  });

  it('B-ST-08 resets all five settings, clears drafts/errors and ignores the in-flight fetch', async () => {
    const user = userEvent.setup();
    const pending = deferred<ModelListResponse>();
    const fetchModels = vi.fn(() => pending.promise);
    const resetAction = vi.fn(async (): Promise<SettingsResetResult> => ({
      ok: true, settings: { ...DEFAULT_SETTINGS, effectiveModelId: 'group/token-plan' },
    }));
    const errorView: SettingsView = { ...fixtureView('settings-error').settings! };
    renderSettings(errorView, { resetAction, fetchModels });
    expect(screen.getByTestId('st-daily-err')).toBeVisible();
    expect(screen.getByTestId('st-model-err')).toBeVisible();
    expect(screen.getByTestId('st-daily-new')).toHaveValue('150');

    await user.click(screen.getByTestId('st-model-fetch'));
    expect(screen.getByTestId('st-model-fetch')).toBeDisabled();
    await user.click(screen.getByTestId('st-reset'));
    expect(resetAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.reset')));
    expect(screen.getByTestId('st-feedback')).toHaveTextContent(t('settings.status.reset'));
    expect(screen.getByTestId('st-daily-new')).toHaveValue('20');
    expect(screen.getByTestId('st-daily-err')).not.toBeVisible();
    expect(screen.getByTestId('st-model-err')).not.toBeVisible();
    expect(screen.getByTestId('st-model-id')).toHaveValue('group/token-plan');
    expect(screen.getByTestId('st-model-select')).toHaveValue('group/token-plan');
    expect(Array.from((screen.getByTestId('st-model-select') as HTMLSelectElement).options).map(o => o.value))
      .toEqual(['group/token-plan', 'auto/qwen4-max']);
    expect(screen.getByTestId('st-daily-hint')).toHaveTextContent(t('settings.dailyNew.summary', { remaining: 20, reviewDue: 3 }));
    expect(screen.getByTestId('st-interval-365')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-scale-standard')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-theme-system')).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('');

    await act(async () => pending.resolve({ ok: true, models: modelList }));
    expect(screen.getByTestId('st-model-hint')).toHaveAttribute('data-state', 'idle');
    expect(screen.getByTestId('st-model-hint')).not.toBeVisible();
    expect(Array.from((screen.getByTestId('st-model-select') as HTMLSelectElement).options).map(o => o.value))
      .toEqual(['group/token-plan', 'auto/qwen4-max']);
  });

  it('B-ST-08 reset uses the environment fallback model when no override remains', async () => {
    const user = userEvent.setup();
    const resetAction = vi.fn(async (): Promise<SettingsResetResult> => ({
      ok: true, settings: { ...DEFAULT_SETTINGS, effectiveModelId: 'auto/env-model' },
    }));
    const saved = fixtureView('settings-saved').settings!;
    renderSettings(saved, { resetAction });
    await user.click(screen.getByTestId('st-reset'));
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.reset')));
    expect(screen.getByTestId('st-model-id')).toHaveValue('auto/env-model');
    const select = screen.getByTestId('st-model-select') as HTMLSelectElement;
    expect(select).toHaveValue('auto/env-model');
    expect(Array.from(select.options).map(option => option.value))
      .toEqual(['auto/env-model', 'group/token-plan', 'auto/qwen4-max']);
    expect(screen.getByTestId('st-model-hint')).toHaveAttribute('data-state', 'idle');
  });

  it('B-ST-08 clears the footer feedback after three seconds and clears timers on unmount', async () => {
    vi.useFakeTimers();
    const { unmount, saveAction } = renderSettings();
    await act(async () => {
      fireEvent.click(screen.getByTestId('st-scale-medium'));
      await Promise.resolve();
    });
    expect(saveAction).toHaveBeenCalledWith({ fontScale: 1.15 });
    expect(screen.getByTestId('st-feedback')).toHaveTextContent(t('settings.status.saved'));
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved'));
    act(() => { vi.advanceTimersByTime(2999); });
    expect(screen.getByTestId('st-feedback')).toHaveTextContent(t('settings.status.saved'));
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByTestId('st-feedback')).toHaveTextContent('');
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('st-interval-120'));
      await Promise.resolve();
    });
    expect(screen.getByTestId('st-feedback')).toHaveTextContent(t('settings.status.saved'));
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    unmount();
    expect(clear).toHaveBeenCalled();
    clear.mockRestore();
  });

  it('B-ST-09 supports arrow-key radio groups, keyboard activation and a complete tab order', async () => {
    const user = userEvent.setup();
    const { saveAction } = renderSettings();
    const themeSystem = screen.getByTestId('st-theme-system');
    themeSystem.focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByTestId('st-theme-light'));
    expect(screen.getByTestId('st-theme-light')).toHaveAttribute('aria-pressed', 'true');
    expect(saveAction).toHaveBeenCalledWith({ theme: 'light' });
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(themeSystem);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(screen.getByTestId('st-theme-dark'));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(saveAction).toHaveBeenCalledWith({ theme: 'dark' }));

    screen.getByTestId('st-scale-standard').focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId('st-scale-medium')).toHaveAttribute('aria-pressed', 'true');
    expect(document.activeElement).toBe(screen.getByTestId('st-scale-medium'));

    screen.getByTestId('st-interval-365').focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId('st-interval-60')).toHaveAttribute('aria-pressed', 'true');
    expect(document.activeElement).toBe(screen.getByTestId('st-interval-60'));

    // Every control is keyboard focusable in the fixed document order (HANDOFF §4.3).
    const expected = [...BASE_SETTINGS_STOPS, 'ex-backup', 'ex-anki', 'st-reset'];
    expect(tabStops()).toEqual(expected);
    const seen: string[] = [];
    (document.activeElement as HTMLElement | null)?.blur();
    for (let index = 0; index < expected.length; index += 1) {
      await user.tab();
      const active = document.activeElement as HTMLElement | null;
      if (active?.dataset.testid) seen.push(active.dataset.testid);
    }
    expect(seen).toEqual(expected);
  });

  it('R1 invalidates an in-flight save when reset completes', async () => {
    const user = userEvent.setup();
    const pending = deferred<SettingsActionResult>();
    const saveAction = vi.fn(async (patch: SettingsPatchInput): Promise<SettingsActionResult> => {
      void patch;
      return pending.promise;
    });
    const resetAction = vi.fn(async (): Promise<SettingsResetResult> => ({
      ok: true, settings: { ...DEFAULT_SETTINGS, effectiveModelId: 'group/token-plan' },
    }));
    renderSettings(defaultView(), { saveAction, resetAction });
    await user.click(screen.getByTestId('st-theme-dark'));
    expect(document.documentElement.dataset.theme).toBe('dark');
    await user.click(screen.getByTestId('st-reset'));
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.reset')));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    await act(async () => {
      pending.resolve({
        ok: true,
        settings: { ...DEFAULT_SETTINGS, theme: 'dark', effectiveModelId: 'group/token-plan' },
      });
    });
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(screen.getByTestId('st-theme-system')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-theme-dark')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.reset'));
    expect(screen.getByTestId('st-feedback')).toHaveTextContent(t('settings.status.reset'));
  });

  it('R1 keeps the last clicked theme when an earlier pending save resolves late', async () => {
    const user = userEvent.setup();
    const light = deferred<SettingsActionResult>();
    const dark = deferred<SettingsActionResult>();
    const saveAction = vi.fn(async (patch: SettingsPatchInput): Promise<SettingsActionResult> =>
      patch.theme === 'light' ? light.promise : dark.promise);
    renderSettings(defaultView(), { saveAction });
    await user.click(screen.getByTestId('st-theme-light'));
    expect(document.documentElement.dataset.theme).toBe('light');
    await user.click(screen.getByTestId('st-theme-dark'));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(saveAction).toHaveBeenCalledTimes(2);
    await act(async () => {
      dark.resolve({
        ok: true,
        settings: { ...DEFAULT_SETTINGS, theme: 'dark', effectiveModelId: 'group/token-plan' },
      });
    });
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved')));
    await act(async () => {
      light.resolve({
        ok: true,
        settings: { ...DEFAULT_SETTINGS, theme: 'light', effectiveModelId: 'group/token-plan' },
      });
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByTestId('st-theme-dark')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-theme-light')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved'));
  });

  it('R1 ignores an in-flight save resolving after unmount without scheduling feedback', async () => {
    const pending = deferred<SettingsActionResult>();
    const saveAction = vi.fn(async (patch: SettingsPatchInput): Promise<SettingsActionResult> => {
      void patch;
      return pending.promise;
    });
    const { unmount } = renderSettings(defaultView(), { saveAction });
    await act(async () => {
      fireEvent.click(screen.getByTestId('st-scale-large'));
      await Promise.resolve();
    });
    expect(saveAction).toHaveBeenCalledWith({ fontScale: 1.25 });
    unmount();
    const timer = vi.spyOn(globalThis, 'setTimeout');
    await act(async () => {
      pending.resolve({
        ok: true,
        settings: { ...DEFAULT_SETTINGS, fontScale: 1.25, effectiveModelId: 'group/token-plan' },
      });
      await Promise.resolve();
    });
    expect(timer.mock.calls.filter(([, delay]) => delay === 3000)).toHaveLength(0);
    timer.mockRestore();
  });

  it.each(['ok:false', 'throw'] as const)('S2 reverts every setting change on %s failures', async (mode) => {
    const user = userEvent.setup();
    const fallback = { ...DEFAULT_SETTINGS, effectiveModelId: 'group/token-plan' };
    const saveAction = vi.fn(async (patch: SettingsPatchInput): Promise<SettingsActionResult> => {
      if (mode === 'throw') throw new Error('network');
      if ('dailyNewLimit' in patch) {
        return { ok: false, field: 'dailyNewLimit', error: t('settings.dailyNew.error'), settings: fallback };
      }
      if ('modelId' in patch) {
        return { ok: false, field: 'modelId', error: t('settings.model.error'), settings: fallback };
      }
      return { ok: false, field: 'theme', error: 'invalid setting', settings: fallback };
    });
    renderSettings(defaultView(), { saveAction });

    await user.click(screen.getByTestId('st-theme-light'));
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.unsaved')));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(screen.getByTestId('st-theme-system')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-feedback')).toHaveTextContent('');

    await user.click(screen.getByTestId('st-scale-medium'));
    await waitFor(() => expect(screen.getByTestId('st-scale-standard')).toHaveAttribute('aria-pressed', 'true'));
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('');

    await user.click(screen.getByTestId('st-interval-120'));
    await waitFor(() => expect(screen.getByTestId('st-interval-365')).toHaveAttribute('aria-pressed', 'true'));

    const input = screen.getByTestId('st-daily-new');
    fireEvent.change(input, { target: { value: '30' } });
    fireEvent.blur(input);
    await waitFor(() => expect(screen.getByTestId('st-daily-err')).toBeVisible());
    expect(input).toHaveValue('20');
    expect(screen.getByTestId('st-daily-err')).toHaveTextContent(t('settings.dailyNew.error'));
    expect(screen.getByTestId('st-daily-hint'))
      .toHaveTextContent(t('settings.dailyNew.summary', { remaining: 20, reviewDue: 3 }));
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.unsaved'));

    const modelInput = screen.getByTestId('st-model-id');
    fireEvent.change(modelInput, { target: { value: 'auto/qwen4-max' } });
    fireEvent.blur(modelInput);
    await waitFor(() => expect(screen.getByTestId('st-model-err')).toBeVisible());
    expect(modelInput).toHaveValue('group/token-plan');
    expect(screen.getByTestId('st-model-select')).toHaveValue('group/token-plan');
    expect(screen.getByTestId('st-model-err')).toHaveTextContent(t('settings.model.error'));
    expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.unsaved'));
  });

  it.each(['ok:false', 'throw'] as const)('S1 rolls back the optimistic reset on %s failures', async (mode) => {
    const user = userEvent.setup();
    const view: SettingsView = {
      ...defaultView(),
      theme: 'dark',
      fontScale: 1.15,
      dailyNewLimit: 30,
      dailyNewDraft: '30',
      maxIntervalDays: 120,
      modelId: 'auto/qwen4-max',
      modelDraft: 'auto/qwen4-max',
      statusText: t('settings.status.saved'),
      feedbackText: t('settings.status.saved'),
    };
    const resetAction = vi.fn(async (): Promise<ResetActionResult> => {
      if (mode === 'throw') throw new Error('network');
      return { ok: false };
    });
    renderSettings(view, { resetAction });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.15');
    await user.click(screen.getByTestId('st-reset'));
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.unsaved')));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.15');
    expect(screen.getByTestId('st-theme-dark')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-scale-medium')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-daily-new')).toHaveValue('30');
    expect(screen.getByTestId('st-daily-hint'))
      .toHaveTextContent(t('settings.dailyNew.summary', { remaining: 30, reviewDue: 3 }));
    expect(screen.getByTestId('st-interval-120')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('st-model-id')).toHaveValue('auto/qwen4-max');
    expect(screen.getByTestId('st-model-select')).toHaveValue('auto/qwen4-max');
    expect(Array.from((screen.getByTestId('st-model-select') as HTMLSelectElement).options).map(option => option.value))
      .toEqual(['group/token-plan', 'auto/qwen4-max']);
    expect(screen.getByTestId('st-feedback')).toHaveTextContent('');
  });

  it('R1-b keeps cross-field updates consistent when responses arrive out of order', async () => {
    const user = userEvent.setup();
    const server = {
      theme: 'system' as SettingsView['theme'],
      fontScale: 1 as SettingsView['fontScale'],
      dailyNewLimit: 20,
      maxIntervalDays: 365 as SettingsView['maxIntervalDays'],
      modelId: null as string | null,
      effectiveModelId: 'group/token-plan',
    };
    const themeSave = deferred<SettingsActionResult>();
    const dailySave = deferred<SettingsActionResult>();
    const saveAction = vi.fn((patch: SettingsPatchInput) =>
      patch.theme !== undefined ? themeSave.promise : dailySave.promise);
    renderSettings(defaultView(), { saveAction });

    await user.click(screen.getByTestId('st-theme-dark'));
    const input = screen.getByTestId('st-daily-new');
    fireEvent.change(input, { target: { value: '30' } });
    fireEvent.blur(input);
    await waitFor(() => expect(saveAction).toHaveBeenCalledTimes(2));
    expect(saveAction).toHaveBeenCalledWith({ theme: 'dark' });
    expect(saveAction).toHaveBeenCalledWith({ dailyNewLimit: 30 });

    server.dailyNewLimit = 30;
    await act(async () => {
      dailySave.resolve({ ok: true, settings: { ...server } });
    });
    await waitFor(() => expect(screen.getByTestId('st-status')).toHaveTextContent(t('settings.status.saved')));
    expect(screen.getByTestId('st-theme-dark')).toHaveAttribute('aria-pressed', 'true');
    expect(input).toHaveValue('30');

    server.theme = 'dark';
    await act(async () => {
      themeSave.resolve({ ok: true, settings: { ...server } });
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(input).toHaveValue('30');
    expect(screen.getByTestId('st-daily-hint'))
      .toHaveTextContent(t('settings.dailyNew.summary', { remaining: 30, reviewDue: 3 }));
  });
});

describe('P1-07 Settings tab order integration (HANDOFF §4.2/§4.3)', () => {
  it('normal and success keep the fixed 19 stops while retry stays in the DOM hidden', async () => {
    const user = userEvent.setup();
    const restore = stubExportDownload();
    try {
      const requestExport = vi.fn(async (kind: 'backup' | 'csv') => exportResponse(kind));
      renderSettings(defaultView(), { requestExport });
      const normal = [...BASE_SETTINGS_STOPS, 'ex-backup', 'ex-anki', 'st-reset'];
      expect(tabStops()).toEqual(normal);
      expect(screen.getByTestId('ex-retry')).toBeInTheDocument();
      expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');

      await user.click(screen.getByTestId('ex-backup'));
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(requestExport).toHaveBeenCalledTimes(1);
      expect(tabStops()).toEqual(normal);
      expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
      const seen: string[] = [];
      (document.activeElement as HTMLElement | null)?.blur();
      for (let index = 0; index < normal.length; index += 1) {
        await user.tab();
        const active = document.activeElement as HTMLElement | null;
        if (active?.dataset.testid) seen.push(active.dataset.testid);
      }
      expect(seen).toEqual(normal);
    } finally {
      restore();
    }
  });

  it('failure adds visible retry between ex-anki and st-reset for 20 tab stops and reaches it by Tab', async () => {
    const user = userEvent.setup();
    const requestExport = vi.fn(async () => new Response('{"code":"EXPORT_FAILED"}', { status: 500 }));
    renderSettings(defaultView(), { requestExport });
    await user.click(screen.getByTestId('ex-backup'));
    await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
    const failed = [...BASE_SETTINGS_STOPS, 'ex-backup', 'ex-anki', 'ex-retry', 'st-reset'];
    expect(tabStops()).toEqual(failed);
    expect(screen.getByTestId('ex-retry')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('ex-retry')).toBeVisible();
    const seen: string[] = [];
    (document.activeElement as HTMLElement | null)?.blur();
    for (let index = 0; index < failed.length; index += 1) {
      await user.tab();
      const active = document.activeElement as HTMLElement | null;
      if (active?.dataset.testid) seen.push(active.dataset.testid);
    }
    expect(seen).toEqual(failed);
    expect(seen.indexOf('ex-retry')).toBe(seen.indexOf('ex-anki') + 1);
    expect(seen.indexOf('st-reset')).toBe(seen.indexOf('ex-retry') + 1);
  });

  it('busy state removes both disabled export actions and hidden retry leaving 17 stops', async () => {
    const user = userEvent.setup();
    const pending = deferred<Response>();
    const requestExport = vi.fn(() => pending.promise);
    renderSettings(defaultView(), { requestExport });
    await user.click(screen.getByTestId('ex-backup'));
    expect(requestExport).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('ex-backup')).toBeDisabled();
    expect(screen.getByTestId('ex-anki')).toBeDisabled();
    expect(screen.getByTestId('ex-retry')).toBeInTheDocument();
    expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
    expect(tabStops()).toEqual([...BASE_SETTINGS_STOPS, 'st-reset']);
    const seen: string[] = [];
    (document.activeElement as HTMLElement | null)?.blur();
    for (let index = 0; index < BASE_SETTINGS_STOPS.length + 1; index += 1) {
      await user.tab();
      const active = document.activeElement as HTMLElement | null;
      if (active?.dataset.testid) seen.push(active.dataset.testid);
    }
    expect(seen).toEqual([...BASE_SETTINGS_STOPS, 'st-reset']);
    expect(seen).not.toContain('ex-backup');
    expect(seen).not.toContain('ex-anki');
    expect(seen).not.toContain('ex-retry');
    await act(async () => {
      pending.resolve(new Response('{"code":"EXPORT_FAILED"}', { status: 500 }));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
  });

  type ExportPhase = 'entry' | 'busy' | 'done' | 'fail';

  function expectedOrder(
    phase: ExportPhase,
    options: { limit?: 5 | 100; fetching?: boolean } = {},
  ): string[] {
    const base = BASE_SETTINGS_STOPS.filter((id) => {
      if (options.limit === 5 && id === 'st-daily-minus') return false;
      if (options.limit === 100 && id === 'st-daily-plus') return false;
      if (options.fetching && (id === 'st-model-fetch' || id === 'st-model-select')) return false;
      return true;
    });
    if (phase === 'busy') return [...base, 'st-reset'];
    const stops = [...base, 'ex-backup', 'ex-anki'];
    if (phase === 'fail') stops.push('ex-retry');
    stops.push('st-reset');
    return stops;
  }

  async function tabSequence(
    user: ReturnType<typeof userEvent.setup>,
    expected: string[],
  ): Promise<string[]> {
    const seen: string[] = [];
    (document.activeElement as HTMLElement | null)?.blur();
    for (let index = 0; index < expected.length; index += 1) {
      await user.tab();
      const active = document.activeElement as HTMLElement | null;
      if (active?.dataset.testid) seen.push(active.dataset.testid);
    }
    return seen;
  }

  it.each(['backup', 'csv'] as const)(
    'checks the fixed tab order for %s export across entry, busy, done and failure (19/17/19/20)',
    async (kind) => {
      const user = userEvent.setup();
      const restore = stubExportDownload();
      try {
        const pending = deferred<Response>();
        let calls = 0;
        const requestExport = vi.fn(async (requested: 'backup' | 'csv') => {
          calls += 1;
          if (calls === 1) {
            expect(requested).toBe(kind);
            return pending.promise;
          }
          return new Response('{"code":"EXPORT_FAILED"}', { status: 500 });
        });
        renderSettings(defaultView(), { requestExport });
        const initial = expectedOrder('entry');
        expect(initial).toHaveLength(19);
        expect(tabStops()).toEqual(initial);
        expect(await tabSequence(user, initial)).toEqual(initial);
        const initiator = screen.getByTestId(kind === 'backup' ? 'ex-backup' : 'ex-anki');
        const other = screen.getByTestId(kind === 'backup' ? 'ex-anki' : 'ex-backup');

        await user.click(initiator);
        expect(requestExport).toHaveBeenCalledTimes(1);
        expect(initiator).toBeDisabled();
        expect(other).toBeDisabled();
        expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
        const busy = expectedOrder('busy');
        expect(busy).toHaveLength(17);
        expect(tabStops()).toEqual(busy);
        expect(await tabSequence(user, busy)).toEqual(busy);

        await act(async () => {
          pending.resolve(exportResponse(kind));
          await Promise.resolve();
        });
        await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
        expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
        const done = expectedOrder('done');
        expect(done).toHaveLength(19);
        expect(tabStops()).toEqual(done);
        expect(await tabSequence(user, done)).toEqual(done);

        await user.click(initiator);
        await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
        expect(screen.getByTestId('ex-retry')).toBeVisible();
        const failed = expectedOrder('fail');
        expect(failed).toHaveLength(20);
        expect(tabStops()).toEqual(failed);
        expect(await tabSequence(user, failed)).toEqual(failed);
        expect(failed.indexOf('ex-retry')).toBe(failed.indexOf('ex-anki') + 1);
        expect(failed.indexOf('st-reset')).toBe(failed.indexOf('ex-retry') + 1);
      } finally {
        restore();
      }
    },
  );

  it.each([
    [5, 'backup'],
    [5, 'csv'],
    [100, 'backup'],
    [100, 'csv'],
  ] as const)(
    'composes daily limit %i and model fetching with %s export stops (16/14/17/16)',
    async (limit, kind) => {
      const user = userEvent.setup();
      const restore = stubExportDownload();
      const fetchPending = deferred<ModelListResponse>();
      try {
        const pending = deferred<Response>();
        let calls = 0;
        const requestExport = vi.fn(async () => {
          calls += 1;
          if (calls === 1) return pending.promise;
          return new Response('{"code":"EXPORT_FAILED"}', { status: 500 });
        });
        const fetchModels = vi.fn(() => fetchPending.promise);
        const view: SettingsView = {
          ...defaultView(),
          dailyNewLimit: limit,
          dailyNewDraft: String(limit),
        };
        renderSettings(view, { requestExport, fetchModels });
        await user.click(screen.getByTestId('st-model-fetch'));
        expect(fetchModels).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('st-model-fetch')).toBeDisabled();
        expect(screen.getByTestId('st-model-select')).toBeDisabled();
        expect(screen.getByTestId(`st-daily-${limit === 5 ? 'minus' : 'plus'}`)).toBeDisabled();
        expect(screen.getByTestId(`st-daily-${limit === 5 ? 'plus' : 'minus'}`)).not.toBeDisabled();

        const entry = expectedOrder('entry', { limit, fetching: true });
        expect(entry).toHaveLength(16);
        expect(tabStops()).toEqual(entry);
        expect(await tabSequence(user, entry)).toEqual(entry);
        const initiator = screen.getByTestId(kind === 'backup' ? 'ex-backup' : 'ex-anki');
        const other = screen.getByTestId(kind === 'backup' ? 'ex-anki' : 'ex-backup');

        await user.click(initiator);
        expect(initiator).toBeDisabled();
        expect(other).toBeDisabled();
        const busy = expectedOrder('busy', { limit, fetching: true });
        expect(busy).toHaveLength(14);
        expect(tabStops()).toEqual(busy);
        expect(await tabSequence(user, busy)).toEqual(busy);

        await act(async () => {
          pending.resolve(exportResponse(kind));
          await Promise.resolve();
        });
        await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
        const done = expectedOrder('done', { limit, fetching: true });
        expect(done).toHaveLength(16);
        expect(tabStops()).toEqual(done);
        expect(await tabSequence(user, done)).toEqual(done);

        await user.click(initiator);
        await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
        const failed = expectedOrder('fail', { limit, fetching: true });
        expect(failed).toHaveLength(17);
        expect(tabStops()).toEqual(failed);
        expect(await tabSequence(user, failed)).toEqual(failed);
        expect(failed.indexOf('ex-retry')).toBe(failed.indexOf('ex-anki') + 1);
        expect(failed.indexOf('st-reset')).toBe(failed.indexOf('ex-retry') + 1);
      } finally {
        restore();
      }
    },
  );
});
