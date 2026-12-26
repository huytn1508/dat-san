import type { Venue } from "./api";
import { clockToMinute, SLOT } from "./time";

export type Range = { courtId: string; from: number; to: number }; // phút trong ngày

export const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, (to - from) / SLOT) }, (_, i) => from + i * SLOT);
export const openTimes = (v: Venue) => range(clockToMinute(v.openTime), clockToMinute(v.closeTime));

/** Chạm ô đầu: chọn 1 tiếng. Chạm ô sau trong cùng sân: kéo tới đó. Chạm lại ô đầu: bỏ chọn. */
export function nextRange(now: Range | null, courtId: string, m: number, isFree: (m: number) => boolean, maxMinutes: number): Range | null {
  const free = (from: number, to: number) => range(from, to).every(isFree);
  if (now?.courtId === courtId) {
    if (m === now.from) return null;
    if (m > now.from && m + SLOT - now.from <= maxMinutes && free(now.from, m + SLOT)) return { ...now, to: m + SLOT };
  }
  return { courtId, from: m, to: free(m, m + 2 * SLOT) ? m + 2 * SLOT : m + SLOT };
}
