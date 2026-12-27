export type SearchAnswerTab = 'one' | 'pts' | 'deep';

export type SearchSourceKind = 'web' | 'pdf' | 'text';

export interface SearchHit {
  cardId: string;
  sourceId: string;
  sourceTitle: string;
  sourceKind: SearchSourceKind;
  sourceImportedAt: string;
  title: string;
  excerpt: string;
  answerTab: SearchAnswerTab;
}

export interface SearchSourceOption {
  sourceId: string;
  label: string;
  count: number;
}

export interface MatchRange {
  start: number;
  end: number;
}
