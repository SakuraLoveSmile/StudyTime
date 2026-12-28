export const HALF_SECOND_MS = 500;

export interface ChangedAt {
  current: number;
}

export function markChanged(ref: ChangedAt): void {
  ref.current = performance.now();
}

export function resetChanged(ref: ChangedAt): void {
  ref.current = -Infinity;
}

/** True when a click with this `detail` must be dropped (SPEC §5.16). */
export function dropClick(ref: ChangedAt, detail: number, reveal: boolean): boolean {
  if (detail <= 0) return false;
  if (performance.now() - ref.current >= HALF_SECOND_MS) return false;
  if (reveal && detail <= 1) return false;
  return true;
}
