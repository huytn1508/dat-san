import type { Court, Venue } from "@/lib/api";
import type { Range } from "@/lib/range";
import { minuteToClock, money, SLOT } from "@/lib/time";

export type CellView = { state: string; label: string; enabled: boolean; text?: string; picked?: boolean };

/** Mỗi môn một màu thảm, để liếc qua là biết cột nào là sân gì. */
const mat = (c: Court) => (/pickle/i.test(c.name) ? "pickle" : "badminton");

/** Mặt sân: mỗi cột một sân, mỗi hàng 30 phút. Trang đặt sân và trang chủ sân dùng chung. */
export function CourtGrid({ venue, courts, times, chosen, cellOf, onChoose }: {
  venue: Venue; courts: Court[]; times: number[]; chosen: Range | null;
  cellOf: (c: Court, m: number) => CellView; onChoose: (c: Court, m: number) => void;
}) {
  return (
    <div className="court" role="group" aria-label={`Lịch ${venue.name}`} style={{ "--courts": courts.length } as React.CSSProperties}>
      <div className="corner" />
      {courts.map((c) => (
        <div key={c.id} className={`court-name ${mat(c)}`}><b>{c.name}</b><span>{money(c.hourlyPriceVnd)}/giờ</span></div>
      ))}
      {times.map((m) => (
        <div key={m} className={m % 60 ? "line half" : "line"}>
          <span className="time">{m % 60 && m !== times[0] ? "" : minuteToClock(m)}</span>
          {courts.map((c) => {
            const { state, label, enabled, text, picked } = cellOf(c, m);
            const on = picked || (chosen?.courtId === c.id && m >= chosen.from && m < chosen.to);
            return (
              <button key={c.id} className={`cell ${mat(c)} ${state}${on ? " on" : ""}`} disabled={!enabled}
                aria-pressed={on} onClick={() => onChoose(c, m)}
                aria-label={`${c.name}, ${minuteToClock(m)} đến ${minuteToClock(m + SLOT)}, ${label}`}>
                {text ?? (on && m === chosen?.from ? minuteToClock(m) : "")}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
