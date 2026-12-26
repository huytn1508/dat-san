"use client";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, bookingCode, type Court, type OwnerBooking, type Venue } from "@/lib/api";
import { nextRange, openTimes, type Range } from "@/lib/range";
import { supabase } from "@/lib/supabase";
import { dayName, localDate, localMinute, minuteToClock, money, shortDate, SLOT, toInstant } from "@/lib/time";
import { useNow } from "@/lib/useNow";
import { useSession } from "@/lib/useSession";
import { Band } from "./Band";
import { CourtGrid, type CellView } from "./CourtGrid";
import { DayStrip } from "./DayStrip";

type Mine = { venue: Venue; courts: Court[] };

export default function OwnerPage() {
  const session = useSession();
  const userId = session?.user.id;
  const [mine, setMine] = useState<Mine | "none" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setMine(await api.owner.venue()); }
    catch (e) { if ((e as ApiError).code === "no_venue") setMine("none"); else setError((e as ApiError).message); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu khi người dùng đổi
  useEffect(() => { if (userId) load(); }, [userId, load]);

  if (session === null) return (
    <><Band title="Dành cho chủ sân" /><div className="empty">
      <p>Xem đơn trong ngày, khoá giờ bảo trì, đổi giá. Đăng nhập để mở sân của bạn.</p>
      <Link className="primary" href="/dang-nhap?next=/chu-san">Đăng nhập</Link>
    </div></>
  );
  if (error) return <div className="empty"><p role="alert">{error}</p><button className="primary" onClick={load}>Tải lại</button></div>;
  if (!mine) return <p className="empty">Đang tải…</p>;
  return mine === "none" ? <OpenVenue onDone={load} /> : <Manage key={mine.venue.id} mine={mine} reloadVenue={load} />;
}

function OpenVenue({ onDone }: { onDone: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try { await api.owner.create(String(f.get("name")), String(f.get("open")), String(f.get("close"))); onDone(); }
    catch (err) { setNote((err as ApiError).message); setBusy(false); }
  };
  const hours = Array.from({ length: 48 }, (_, i) => minuteToClock(i * SLOT));
  return (
    <><Band title="Mở sân của bạn" />
    <div className="narrow">
      <p>Bạn sẽ có 2 sân cầu lông và 1 sân pickleball với giá mẫu, sửa được ngay sau đó.</p>
      <form onSubmit={submit}>
        <label>Tên sân<input name="name" required maxLength={60} placeholder="Sân Hoa Phượng" /></label>
        <div className="row">
          <label>Mở cửa<select name="open" defaultValue="05:00">{hours.map((h) => <option key={h}>{h}</option>)}</select></label>
          <label>Đóng cửa<select name="close" defaultValue="22:00">{hours.map((h) => <option key={h}>{h}</option>)}</select></label>
        </div>
        <div aria-live="polite">{note && <p className="notice">{note}</p>}</div>
        <button className="primary" disabled={busy}>Mở sân</button>
      </form>
    </div></>
  );
}

function Manage({ mine: { venue, courts }, reloadVenue }: { mine: Mine; reloadVenue: () => void }) {
  const tz = venue.timezone;
  const now = useNow(30_000);
  const today = localDate(new Date(now), tz);
  const [date, setDate] = useState(today);
  const [list, setList] = useState<{ date: string; items: OwnerBooking[] } | null>(null);
  const [pick, setPick] = useState<Range | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try { const items = await api.owner.day(date); setList({ date, items }); }
    catch (e) { setMessage((e as ApiError).message); }
  }, [date]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu khi đổi ngày
    reload();
    const channel = supabase.channel(`venue:${venue.id}`).on("broadcast", { event: "changed" }, reload).subscribe();
    const poll = setInterval(reload, 30_000);
    return () => { clearInterval(poll); supabase.removeChannel(channel); };
  }, [reload, venue.id]);

  const items = list?.date === date ? list.items : null;
  const at = (courtId: string, m: number) => {
    const t = Date.parse(toInstant(date, m, tz));
    return items?.find((b) => b.courtId === courtId && Date.parse(b.start) <= t && t < Date.parse(b.end));
  };
  const over = (m: number) => Date.parse(toInstant(date, m, tz)) + SLOT * 60_000 <= now;
  const isFree = (courtId: string) => (m: number) => !at(courtId, m) && !over(m);
  const chosen = pick && openTimes(venue).filter((m) => m >= pick.from && m < pick.to).every(isFree(pick.courtId)) ? pick : null;
  const open = items?.find((b) => b.id === openId);

  const cellOf = (c: Court, m: number): CellView => {
    const b = at(c.id, m);
    if (!b) return over(m) ? { state: "past", label: "đã qua", enabled: false } : { state: "free", label: "trống", enabled: true };
    const first = localMinute(b.start, tz) === m;
    const closed = b.kind === "maintenance";
    return {
      state: closed ? "closed" : b.status === "held" ? "held" : "booked", enabled: true, picked: b.id === openId,
      label: closed ? "đang khoá" : b.status === "held" ? "khách đang giữ" : `đơn ${bookingCode(b.id)}`,
      text: first ? (closed ? b.note || "Khoá" : b.status === "held" ? "Đang giữ" : bookingCode(b.id)) : "",
    };
  };
  const choose = (c: Court, m: number) => {
    setMessage(null);
    const b = at(c.id, m);
    setOpenId(b?.id ?? null);
    setPick(b ? null : nextRange(chosen, c.id, m, isFree(c.id), 24 * 60));
  };
  const act = async (run: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await run(); setMessage(done); setPick(null); setOpenId(null); }
    catch (e) { setMessage((e as ApiError).message); }
    finally { setBusy(false); reload(); }
  };

  const orders = (items ?? []).filter((b) => b.kind === "booking" && b.status === "confirmed");
  const link = `${location.origin}/?san=${venue.id}`;
  const span = (b: OwnerBooking) => `${minuteToClock(localMinute(b.start, tz))} – ${minuteToClock(localMinute(b.end, tz))}`;
  const courtName = (id: string) => courts.find((c) => c.id === id)?.name;

  return (
    <><Band title={venue.name}>
        <p>{dayName(date, today)} {shortDate(date)}: <b>{orders.length} đơn, {money(orders.reduce((sum, b) => sum + b.priceVnd, 0))}</b>. Chạm ô trống để khoá giờ, chạm đơn để xem.</p>
        <p className="share"><a href={link}>Trang đặt sân cho khách</a>
          <button className="link" onClick={() => navigator.clipboard.writeText(link).then(() => setMessage("Đã chép link. Gửi cho khách để họ tự đặt."), () => setMessage(link))}>Chép link</button></p>
      </Band>
    <div className="booker">
      <DayStrip today={today} date={date} onPick={(d) => { setDate(d); setPick(null); setOpenId(null); setMessage(null); }} />

      <div className="court-wrap">
        {items ? <CourtGrid venue={venue} courts={courts} chosen={chosen} cellOf={cellOf} onChoose={choose}
          times={openTimes(venue).filter((m) => !over(m) || courts.some((c) => at(c.id, m)))} />
          : <div className="court skeleton" aria-busy="true"><span className="sr">Đang tải lịch…</span></div>}
        <p className="legend"><i className="k free" />Trống <i className="k held" />Khách đang giữ <i className="k booked" />Đã đặt <i className="k closed" />Đang khoá</p>
      </div>

      <aside className="panel">
        <div aria-live="polite">{message && <p className="notice">{message}</p>}</div>
        {chosen && (
          <form className="chosen" aria-label="Khoá giờ" onSubmit={(e) => {
            e.preventDefault();
            const note = String(new FormData(e.currentTarget).get("note"));
            act(() => api.owner.close(chosen.courtId, toInstant(date, chosen.from, tz), toInstant(date, chosen.to, tz), note), "Đã khoá giờ. Khách không đặt được giờ này nữa.");
          }}>
            <p className="hold-time">{minuteToClock(chosen.from)} – {minuteToClock(chosen.to)}</p>
            <p>{courtName(chosen.courtId)}</p>
            <label className="note">Lý do (chỉ bạn thấy)<input name="note" maxLength={100} placeholder="Sửa đèn" /></label>
            <button className="primary" disabled={busy}>Khoá giờ</button>
          </form>
        )}
        {open && (
          <section className="hold" aria-label="Chi tiết">
            <p className="hold-time">{span(open)}</p>
            <p>{courtName(open.courtId)}. {open.kind === "maintenance" ? `Đang khoá${open.note ? `: ${open.note}` : ""}` : <>{money(open.priceVnd)}. Mã đơn <b>{bookingCode(open.id)}</b></>}</p>
            <div className="row">
              <button className="quiet" disabled={busy} onClick={() => {
                if (open.kind === "maintenance") act(() => api.owner.cancel(open.id), "Đã mở lại giờ này.");
                else if (confirm(`Huỷ đơn ${bookingCode(open.id)}, ${span(open)}? Khách sẽ thấy là sân đã huỷ.`)) act(() => api.owner.cancel(open.id), "Đã huỷ đơn. Khách sẽ thấy trong mục Đơn của tôi.");
              }}>{open.kind === "maintenance" ? "Mở lại giờ" : "Huỷ đơn"}</button>
            </div>
          </section>
        )}
      </aside>

      <section className="prices" aria-label="Giá sân">
        <h2>Giá mỗi giờ</h2>
        {courts.map((c) => (
          <form key={c.id + c.hourlyPriceVnd} onSubmit={(e) => {
            e.preventDefault();
            const price = Number(new FormData(e.currentTarget).get("price"));
            act(() => api.owner.price(c.id, price), `${c.name} giờ là ${money(price)} mỗi giờ. Đơn đã đặt giữ giá cũ.`).then(reloadVenue);
          }}>
            <label>{c.name}<input name="price" type="number" inputMode="numeric" min={0} max={10000000} step={1000} defaultValue={c.hourlyPriceVnd} required /></label>
            <button className="quiet" disabled={busy}>Lưu giá</button>
          </form>
        ))}
      </section>
    </div></>
  );
}
