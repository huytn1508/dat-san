"use client";
import { useState } from "react";
import { api, ApiError, type Booking } from "@/lib/api";
import { localDate, localMinute, minuteToClock, money, shortDate } from "@/lib/time";
import { useNow } from "@/lib/useNow";

export function HoldCard({ booking: b, onDone }: { booking: Booking; onDone: (message: string) => void }) {
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const left = Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt!) - now) / 1000));
  const act = async (run: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await run(); onDone(done); }
    catch (e) { onDone((e as ApiError).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="hold" aria-label={`Đang giữ ${b.courtName}`}>
      <p className="hold-time">
        {minuteToClock(localMinute(b.start, b.timezone))} – {minuteToClock(localMinute(b.end, b.timezone))}
      </p>
      <p>{b.courtName}, ngày {shortDate(localDate(b.start, b.timezone))}. {money(b.priceVnd)}, trả tại sân.</p>
      <p className={left < 60 ? "count urgent" : "count"}>
        {left > 0 ? <>Giữ cho bạn thêm <b role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</b></> : "Đã hết thời gian giữ chỗ"}
      </p>
      <progress max={300} value={left} aria-hidden="true" />
      <div className="row">
        <button className="primary" disabled={busy}
          onClick={() => act(() => api.confirm(b.id), `Đã xác nhận ${b.courtName}. Hẹn gặp bạn ở sân.`)}>Xác nhận đặt sân</button>
        <button className="quiet" disabled={busy}
          onClick={() => act(() => api.cancel(b.id), "Đã bỏ giữ chỗ.")}>Bỏ giữ chỗ</button>
      </div>
    </section>
  );
}
