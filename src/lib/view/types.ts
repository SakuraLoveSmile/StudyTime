import type { FollowupChipView } from '@/lib/followup/types';
import type { SearchHit, SearchAnswerTab } from '@/lib/search/types';
import type { FontScale, MaxIntervalDays, Theme } from '@/lib/settings/schema';

export type ISODate = string;            // 本地日期 YYYY-MM-DD
export type ISODateTime = string;        // 本地时间 ISO 8601
export type Screen = 'today' | 'import' | 'library' | 'lesson' | 'review' | 'settings';
export type SourceKind = 'web' | 'pdf' | 'text';
export type SourceStatus = 'ready' | 'running' | 'failed' | 'review';
export type FailReason = 'noKey' | 'login' | 'unreachable' | 'tooLarge' | 'scanned' | 'thin' | 'api' | 'empty' | 'unexpected';
export type Material = 'qa' | 'article';
export type MasteryLevel = 0 | 1 | 2;
export type ImportMode = 'link' | 'pdf' | 'text';
export type Step = 'fetch' | 'read' | 'extract' | 'classify' | 'distill' | 'followup' | 'verify' | 'lesson';

export interface ShellView { screen: Screen; due: number }

export interface DeckSummary { id: string; name: string; cards: number; mastery: number }

export interface SourceSummary {
  id: string; title: string; kind: SourceKind; status: SourceStatus; importedOn: ISODate;
  cards?: number; progress?: number; pending?: number; page?: number; pages?: number; reason?: FailReason;
  own?: number;
}

export interface TodayView {
  now: ISODateTime; hasSources: boolean;
  due: number; reviewDue: number; newToday: number; dueTomorrow: number;
  streak: number; heat: (0 | 1 | 2 | 3)[];   // 112 项，最后一项是今天
  forecast: number[];                        // 7 项，第一项是今天
  decks: DeckSummary[]; recent: SourceSummary[];
  marked?: number;
}

export interface LogLine {
  step: Step; status: 'ok' | 'run' | 'warn' | 'err'; detail: string; seconds?: number;
  /** P1-06: a browser attempt after a thin/login failure still could not extract text. */
  browserFailed?: boolean;
}
export interface DraftRow {
  id: string; q: string; a: string; quote: string; verified: boolean;
  one?: string; pts?: string[]; deep?: string; followup?: boolean;
}
/** Raw edit-dialog values; quotas are enforced by the server action. */
export interface DraftEditValues { q: string; one: string; ptsText: string; deep: string; quote: string }
export interface InitialDraftEdit { row: DraftRow; quote: string; quoteState: 'ok' | 'changed' | 'missing' }
export interface ImportView {
  mode: ImportMode;
  input: { url: string; text: string; fileName?: string };
  options: { decks: { id: string; name: string }[]; deck: string | 'auto'; kind: 'auto' | Material; size: 'small' | 'standard' | 'large' };
  phase: 'idle' | 'running' | 'review' | 'error';
  sourceId?: string;
  log: LogLine[];
  summary?: { kind: 'done'; seconds: number; cost: number } | { kind: 'stopped' };
  drafts?: { total: number; rows: DraftRow[] };
  edit?: InitialDraftEdit;
  error?: { reason: FailReason };
  /** P1-06: the current failed link import may offer one browser render attempt. */
  browserAction?: boolean;
}

export interface LibraryView {
  sourceCount: number;
  /** Every deck in creation order, empty ones included (SPEC §5.6, §5.7, §5.9). */
  decks: DeckSummary[];
  groups: { deck: DeckSummary; sources: SourceSummary[] }[];
}

export type Where = { kind: 'section'; n: number; title: string } | { kind: 'page'; page: number };
export type PdfPageLocation =
  | { kind: 'known'; page: number }
  | { kind: 'unknown' }
  | { kind: 'invalid' };
export interface CardView {
  id: string; q: string; one: string; pts: string[]; deep: string; followups: string[];
  followupStates?: FollowupChipView[];
  status: 'pending' | 'adopted';
  paused: boolean;
  marked?: true; own?: true;
  difficulty: 1 | 2 | 3; level: MasteryLevel; where: Where;
  pdfPageLocation?: PdfPageLocation;
  quote: { before: string; text: string; after: string; verified: boolean };
}
export interface LessonView {
  sourceId: string; deck: string; title: string; origin: string; kind: SourceKind; url?: string;
  material: Material; importedOn: ISODate; view: 'read' | 'cheat';
  summary: [string, string, string];
  mastery: { mastered: number; learning: number; new: number; total: number };
  sections: { id: string; title: string; count: number; cards: CardView[] }[];
}

export interface ReviewCard extends CardView { sourceId: string; deck: string; section: string; sourceTitle: string }
export interface ReviewStepView {
  state: 'rated' | 'marked' | 'undone' | 'refused' | 'refused-day' | 'undo-failed' | 'mark-failed' | 'mark-stale';
  rating?: 1 | 2 | 3 | 4;     // with rated and undone
  /** FX-STEP-LAST: the step 撤回 takes back, behind an error text (SPEC §5.3.4). */
  last?: { state: 'rated'; rating: 1 | 2 | 3 | 4 } | { state: 'marked' };
}
export type MarkedSaid = 'edited' | 'saved' | 'back' | 'paused' | 'deleted' | 'gone';

/** Only the capture route passes these two. Without cards, a MarkedListInitial means that the last row left here: FX-CLEAR `handled`. */
export interface MarkedListInitial {
  /** before: the card below FX-SAID; null: FX-SAID stands after the last row. */
  said?: { state: MarkedSaid; before: string | null };
  left?: number;              // N for FX-CLEAR-GO: the capture route has no DueProvider

  failed?: { cardId: string; how: 'back' | 'paused' };
  dialog?: { cardId: string; kind: 'edit' | 'delete'; values?: DraftEditValues; quoteState?: 'ok' | 'missing' };
}
export interface LessonWriteInitial { section: { id: string; title: string }; values?: DraftEditValues; failed?: 'request' | 'section' }

export interface ReviewView {
  phase: 'question' | 'answer' | 'done' | 'empty';
  index?: number; total?: number; card?: ReviewCard; typed?: string;
  intervals?: [number, number, number, number];   // 毫秒，对应评分 1–4
  done?: { count: number; good: number; tomorrow: number };
  nextDue?: number;
  step?: ReviewStepView; marked?: ReviewCard[]; markedInitial?: MarkedListInitial; left?: number; moreFailed?: true;
}

export interface LessonOpen { cardId: string; tab: 'one' | 'pts' | 'deep'; source: boolean }

export type ManageFrame =
  | { kind: 'card-menu'; cardId: string }
  | { kind: 'card-delete'; cardId: string }
  | { kind: 'source-menu'; sourceId: string }
  | { kind: 'rename-deck'; deckId: string; name?: string }
  | { kind: 'delete-source'; sourceId: string }
  | { kind: 'move-source'; sourceId: string };

export interface SearchFrameView {
  draft: string;
  query: string | null;
  hits: SearchHit[];
  resultState: 'results' | 'empty' | 'error';
  filterSourceId: string | null;
  pending: boolean;
}

export interface LessonSearchLocationView {
  cardId: string;
  token: string;
  query: string;
  answerTab: SearchAnswerTab;
}

export interface FrameView {
  shell: ShellView;
  today?: TodayView; import?: ImportView; library?: LibraryView; lesson?: LessonView; review?: ReviewView;
  settings?: SettingsView;
  lessonOpen?: LessonOpen;   // 只给截帧路由用：还原 lesson-open / lesson-deep / lesson-source 的展开态
  manage?: ManageFrame;      // 只给截帧路由用：还原管理菜单/对话框
  searchFrame?: SearchFrameView;          // 只给截帧路由用：还原 P1-05 搜索状态
  searchLocation?: LessonSearchLocationView; // 只给截帧路由用：还原搜索定位课程页
  waiting?: { cards: ReviewCard[]; initial?: MarkedListInitial }; lessonWrite?: LessonWriteInitial;
}

export interface SettingsToday {
  due: number;
  reviewDue: number;
  learnedNewToday: number;
  eligibleNew: number;
}

export interface SettingsView {
  theme: Theme;
  fontScale: FontScale;
  dailyNewLimit: number;
  dailyNewDraft: string;
  dailyNewError: string;
  maxIntervalDays: MaxIntervalDays;
  modelId: string;
  modelDraft: string;
  modelFetch: 'idle' | 'fetching' | 'loaded' | 'error';
  modelOptions: string[];
  modelHintKind: 'idle' | 'fetching' | 'loaded' | 'error' | 'fetchError';
  modelHintError: string;
  status: string;
  statusText: string;
  feedbackText: string;
  today: SettingsToday;
  presets: string[];
  models: string[];
}
