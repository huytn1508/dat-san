"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Band } from "@/components/Band";
import { HoldCard } from "@/components/HoldCard";
import { api, ApiError, bookingCode, type Booking } from "@/lib/api";
import { localDate, localMinute, minuteToClock, money, shortDate } from "@/lib/time";
import { useNow } from "@/lib/useNow";
import { useSession } from "@/lib/useSession";

export default function MyBookings() {
  const session = useSession();
  const now = useNow(1000);
  const [list, setList] = useState<Booking[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const signedIn = Boolean(session);

  const reload = useCallback(async () => {
    try { setList(await api.bookings()); } catch (e) { setNote((e as ApiError).message); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu sau khi đăng nhập
  useEffect(() => { if (signedIn) reload(); }, [signedIn, reload]);

  const cancel = async (b: Booking) => {
    if (!confirm(`Huỷ ${b.courtName}, ${when(b)}? Giờ này sẽ mở cho người khác đặt.`)) return;
    try { await api.cancel(b.id); setNote("Đã huỷ đơn."); } catch (e) { setNote((e as ApiError).message); }
    reload();
  };

  if (session === undefined) return <><Band title="Đơn của tôi" /><p className="empty">Đang tải…</p></>;
  if (session === null) return <><Band title="Đơn của tôi" /><div className="empty"><p>Đăng nhập để xem các giờ bạn đã đặt.</p><Link className="primary" href="/dang-nhap?next=/don-cua-toi">Đăng nhập</Link></div></>;

  const active = (b: Booking) => b.status === "held" && Date.parse(b.holdExpiresAt!) > now;
  const upcoming = (list ?? []).filter((b) => b.status === "confirmed" && Date.parse(b.end) > now)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const dropped = (list ?? []).filter((b) => b.status === "cancelled" && b.cancelledByVenue && Date.parse(b.end) > now);
  const past = (list ?? []).filter((b) => b.status === "confirmed" && Date.parse(b.end) <= now);

  return (
    <><Band title="Đơn của tôi" />
    <div className="narrow wide">
      <div aria-live="polite">{note && <p className="notice">{note}</p>}</div>
      {(list ?? []).filter(active).map((b) => <HoldCard key={b.id} booking={b} onDone={(m) => { setNote(m); reload(); }} />)}
      {dropped.length > 0 && <><h2>Sân đã huỷ</h2><ul className="bookings">
        {dropped.map((b) => <li key={b.id}><div><b>{when(b)}</b><span>{b.courtName}, {b.venueName} không phục vụ được giờ này. Bạn đặt giờ khác nhé.</span></div></li>)}
      </ul></>}
      <h2>Sắp chơi</h2>
      {list && upcoming.length === 0 && <p>Bạn chưa có giờ nào sắp tới. <Link href="/">Xem giờ trống</Link></p>}
      <ul className="bookings tickets">
        {upcoming.map((b) => (
          <li key={b.id}>
            <div><b>{when(b)}</b><span>{b.courtName}, {b.venueName}. {money(b.priceVnd)}, trả tại sân.</span></div>
            <p className="code"><span>Mã đơn</span><b>{bookingCode(b.id)}</b></p>
            {Date.parse(b.start) > now && <button className="quiet" onClick={() => cancel(b)}>Huỷ</button>}
          </li>
        ))}
      </ul>
      {past.length > 0 && <><h2>Đã chơi</h2><ul className="bookings">
        {past.map((b) => <li key={b.id}><div><b>{when(b)}</b><span>{b.courtName}, {b.venueName}</span></div></li>)}
      </ul></>}
    </div></>
  );
}

const when = (b: Booking) =>
  `${minuteToClock(localMinute(b.start, b.timezone))} – ${minuteToClock(localMinute(b.end, b.timezone))}, ngày ${shortDate(localDate(b.start, b.timezone))}`;
