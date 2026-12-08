export type FollowupStoredState = 'idle' | 'added' | 'generated';
export type FollowupChipState = FollowupStoredState | 'generating' | 'failed';
export type FollowupFailReason = 'noKey' | 'network' | 'api' | 'unexpected';

export interface FollowupChipView {
  state: FollowupChipState;
  reason?: FollowupFailReason;
}

export type FollowupActionResult =
  | { state: 'added' | 'generated' }
  | { state: 'failed'; reason: FollowupFailReason };
