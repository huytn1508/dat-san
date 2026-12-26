"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, type Booking, type Court, type Schedule, type Venue } from "@/lib/api";
import { addDays, clockToMinute, dayName, localDate, localMinute, minuteToClock, money, shortDate, SLOT, toInstant } from "@/lib/time";
import { useNow } from "@/lib/useNow";
import { useSchedule } from "@/lib/useSchedule";
import { useSession } from "@/lib/useSession";
import { nextRange, openTimes, range, type Range } from "@/lib/range";
import { CourtGrid } from "./CourtGrid";
import { CourtSkeleton } from "./CourtSkeleton";
import { DayStrip } from "./DayStrip";
import { HoldCard } from "./HoldCard";

type Pick = Range & { venueId: string; date: string };
type Cell = "free" | "held" | "booked" | "closed" | "mine" | "past";
const LABEL: Record<Cell, string> = { free: "trống", held: "đang có người giữ", booked: "đã đặt", closed: "sân nghỉ", mine: "của bạn", past: "đã qua" };
const REMEMBER = "vao-san:gio-dang-chon"; // giữ lại giờ đã chọn khi khách phải đi đăng nhập

function recall(): Pick | null {
  try {
    const saved = sessionStorage.getItem(REMEMBER);
    sessionStorage.removeItem(REMEMBER);
    return saved ? JSON.parse(saved) : null;
  } catch { return null; }
}

/** Khách chọn giờ ở sân nào thì sau khi đăng nhập phải quay lại đúng sân đó. */
function recallVenue(): string | null {
  try { return JSON.parse(sessionStorage.getItem(REMEMBER) ?? "null")?.venueId ?? null; } catch { return null; }
}

export default function Booker({ initial }: { initial: Venue[] | null }) {
  // Có danh sách từ máy chủ và khách không mở link riêng của sân nào thì khỏi hỏi lại.
  const [venues, setVenues] = useState<Venue[] | null>(() =>
    recallVenue() || new URLSearchParams(location.search).has("san") ? null : initial);
  const [error, setError] = useState<string | null>(null);
  // Chủ sân gửi khách link có ?san=...; không có thì hiện các sân ở trang chủ.
  const load = useCallback(() => {
    const id = recallVenue() ?? new URLSearchParams(location.search).get("san");
    return (id ? api.venue(id).then((v) => [v]) : api.venues()).then(setVenues, (e: ApiError) => setError(e.message));
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ tải một lần khi mở trang
  useEffect(() => { if (!venues) load(); }, []);

  if (venues?.length) return <Board venues={venues} />;
  if (venues) return <p className="empty">Chưa có sân nào mở đặt.</p>;
  if (error) return <div className="empty"><p role="alert">{error}</p><button className="primary" onClick={() => { setError(null); load(); }}>Tải lại</button></div>;
  return <CourtSkeleton />;
}

function Board({ venues }: { venues: Venue[] }) {
  const router = useRouter();
  const session = useSession();
  const now = useNow(30_000);
  const [pick, setPick] = useState<Pick | null>(recall);
  const [venueId, setVenueId] = useState(pick?.venueId ?? venues[0].id);
  const venue = venues.find((v) => v.id === venueId) ?? venues[0];
  const today = localDate(new Date(now), venue.timezone);
  // Tối muộn, khi hôm nay không còn đủ một tiếng để chơi, thì mở sẵn ngày mai.
  const [date, setDate] = useState(pick?.date
    ?? (localMinute(new Date(now), venue.timezone) >= clockToMinute(venue.closeTime) - 2 * SLOT ? addDays(today, 1) : today));
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [mine, setMine] = useState<Booking[]>([]);
  const { schedule, error, live, reload } = useSchedule(venue.id, date);

  const userId = session?.user.id;
  const reloadMine = useCallback(async () => {
    if (!userId) return setMine((old) => (old.length ? [] : old)); // giữ nguyên mảng cũ để khỏi vẽ lại lịch
    try { setMine(await api.bookings()); } catch { /* lịch vẫn dùng được khi phần này lỗi */ }
  }, [userId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu khi người dùng đổi
  useEffect(() => { reloadMine(); }, [reloadMine, schedule]);

  const grid = useMemo(() => (schedule ? cells(schedule, mine, now) : null), [schedule, mine, now]);
  const holds = mine.filter((b) => b.status === "held" && Date.parse(b.holdExpiresAt!) > now - 5000);

  // Giờ trống sớm nhất của từng sân, đủ chơi 1 tiếng: chạm một lần là chọn xong.
  const soonest = (schedule && grid ? schedule.courts : []).flatMap((c) => {
    const day = grid!.get(c.id)!;
    const from = [...day.keys()].find((m) => day.get(m) === "free" && day.get(m + SLOT) === "free");
    return from === undefined ? [] : [{ court: c, from }];
  }).sort((a, b) => a.from - b.from);

  // Giờ đang chọn mà vừa bị người khác lấy thì coi như chưa chọn.
  const chosen = pick && grid && pick.venueId === venue.id && pick.date === date
    && range(pick.from, pick.to).every((m) => grid.get(pick.courtId)?.get(m) === "free") ? pick : null;
  const lost = pick && grid && pick.venueId === venue.id && pick.date === date && !chosen;
  const court = chosen && schedule!.courts.find((c) => c.id === chosen.courtId);

  const choose = (c: Court, m: number) => {
    setMessage(null);
    const next = nextRange(chosen, c.id, m, (x) => grid!.get(c.id)?.get(x) === "free", 240);
    setPick(next && { venueId: venue.id, date, ...next });
  };

  const hold = async () => {
    if (!chosen) return;
    if (!session) {
      sessionStorage.setItem(REMEMBER, JSON.stringify(chosen));
      return router.push(`/dang-nhap?next=${encodeURIComponent(location.pathname + location.search)}`);
    }
    setSending(true);
    setMessage(null);
    try {
      await api.hold(chosen.courtId, toInstant(date, chosen.from, venue.timezone), toInstant(date, chosen.to, venue.timezone));
      setPick(null);
    } catch (e) {
      const err = e as ApiError;
      setMessage(err.message);
      if (err.code === "slot_taken") setPick(null);
    } finally {
      setSending(false);
      reload();
      reloadMine();
    }
  };

  return (
    <div className="booker">
      <div className="intro">
        <h2>{venue.name}</h2>
        <p>Mở cửa {venue.openTime.slice(0, 5)} – {venue.closeTime.slice(0, 5)}. Chạm vào giờ bắt đầu, rồi chạm giờ kết thúc.</p>
        {venues.length > 1 && (
          <label>Chọn sân <select value={venue.id} onChange={(e) => { setVenueId(e.target.value); setPick(null); }}>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select></label>
        )}
      </div>

      <DayStrip today={today} date={date} onPick={(d) => { setDate(d); setPick(null); setMessage(null); }} />

      {soonest.length > 0 && (
        <div className="soonest" role="group" aria-label="Trống sớm nhất">
          <span>Trống sớm nhất</span>
          {soonest.map((s) => (
            <button key={s.court.id} onClick={() => { setMessage(null); setPick({ venueId: venue.id, date, courtId: s.court.id, from: s.from, to: s.from + 60 }); }}>
              <b>{minuteToClock(s.from)}</b> {s.court.name}
            </button>
          ))}
        </div>
      )}

      <div className="court-wrap">
        {error && <p className="notice" role="alert">{error}</p>}
        {schedule && grid ? (
          <CourtGrid venue={schedule.venue} courts={schedule.courts} chosen={chosen}
            times={openTimes(schedule.venue).filter((m) => // ẩn giờ đã qua, trừ giờ có đơn của chính khách
              Date.parse(toInstant(date, m, venue.timezone)) > now || schedule.courts.some((c) => grid.get(c.id)!.get(m) === "mine"))}
            cellOf={(c, m) => { const state = grid.get(c.id)!.get(m)!; return { state, label: LABEL[state], enabled: state === "free" }; }}
            onChoose={choose} />
        ) : !error && <div className="court skeleton" aria-busy="true"><span className="sr">Đang tải lịch…</span></div>}
        <p className="legend">
          <i className="k free" />Trống <i className="k held" />Có người đang giữ <i className="k booked" />Đã đặt <i className="k mine" />Của bạn
          <span className={live ? "live on" : "live"}>{live ? "Đang cập nhật trực tiếp" : "Cập nhật mỗi 30 giây"}</span>
        </p>
      </div>

      <aside className="panel">
        <div aria-live="polite">
          {(message || lost) && <p className="notice">{message ?? "Giờ bạn đang chọn vừa có người lấy. Bạn chọn giờ khác nhé."}</p>}
        </div>
        {holds.map((b) => <HoldCard key={b.id} booking={b} onDone={(m) => { setMessage(m); reload(); reloadMine(); }} />)}
        {chosen && court ? (
          <section className="chosen" aria-label="Giờ đang chọn">
            <p className="hold-time">{minuteToClock(chosen.from)} – {minuteToClock(chosen.to)}</p>
            <p>{court.name}, {dayName(date, today).toLowerCase()} {shortDate(date)}</p>
            <p className="price">{money(Math.round((court.hourlyPriceVnd * (chosen.to - chosen.from)) / 60))}</p>
            <button className="primary" onClick={hold} disabled={sending}>
              {sending ? "Đang giữ chỗ…" : session ? "Giữ chỗ 5 phút" : "Đăng nhập để giữ chỗ"}
            </button>
          </section>
        ) : holds.length === 0 && <p className="hint">Chọn một ô trống trên sân để xem giá.</p>}
      </aside>
    </div>
  );
}

function cells({ venue, date, courts, busy }: Schedule, mine: Booking[], now: number) {
  const tz = venue.timezone;
  const own = new Set(mine.filter((b) => b.status === "held" || b.status === "confirmed").map((b) => b.courtId + Date.parse(b.start)));
  const times = openTimes(venue);
  const grid = new Map(courts.map((c) => [c.id, new Map<number, Cell>(
    times.map((m) => [m, Date.parse(toInstant(date, m, tz)) <= now ? "past" : "free"]))]));
  for (const b of busy) {
    const state: Cell = own.has(b.courtId + Date.parse(b.start)) ? "mine" : b.closed ? "closed" : b.heldUntil ? "held" : "booked";
    for (const m of range(localMinute(b.start, tz), localMinute(b.end, tz))) grid.get(b.courtId)?.set(m, state);
  }
  return grid;
}
