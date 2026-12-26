"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, type Booking, type Court, type Schedule, type Venue } from "@/lib/api";
import { addDays, clockToMinute, dayName, localDate, localMinute, minuteToClock, money, shortDate, SLOT, toInstant } from "@/lib/time";
import { useNow } from "@/lib/useNow";
import { useSchedule } from "@/lib/useSchedule";
import { useSession } from "@/lib/useSession";
import { HoldCard } from "./HoldCard";

type Pick = { venueId: string; date: string; courtId: string; from: number; to: number };
type Cell = "free" | "held" | "booked" | "mine" | "past";
const LABEL: Record<Cell, string> = { free: "trống", held: "đang có người giữ", booked: "đã đặt", mine: "của bạn", past: "đã qua" };
const REMEMBER = "vao-san:gio-dang-chon"; // giữ lại giờ đã chọn khi khách phải đi đăng nhập

function recall(): Pick | null {
  try {
    const saved = sessionStorage.getItem(REMEMBER);
    sessionStorage.removeItem(REMEMBER);
    return saved ? JSON.parse(saved) : null;
  } catch { return null; }
}

export default function Booker() {
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.venues().then(setVenues, (e: ApiError) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  if (venues?.length) return <Board venues={venues} />;
  if (venues) return <p className="empty">Chưa có sân nào mở đặt.</p>;
  if (error) return <div className="empty"><p role="alert">{error}</p><button className="primary" onClick={() => { setError(null); load(); }}>Tải lại</button></div>;
  return <p className="empty">Đang tải lịch sân…</p>;
}

function Board({ venues }: { venues: Venue[] }) {
  const router = useRouter();
  const session = useSession();
  const now = useNow(30_000);
  const [pick, setPick] = useState<Pick | null>(recall);
  const [venueId, setVenueId] = useState(pick?.venueId ?? venues[0].id);
  const venue = venues.find((v) => v.id === venueId) ?? venues[0];
  const today = localDate(new Date(now), venue.timezone);
  // Tối muộn, khi hôm nay không còn giờ nào, thì mở sẵn ngày mai.
  const [date, setDate] = useState(pick?.date
    ?? (localMinute(new Date(now), venue.timezone) >= clockToMinute(venue.closeTime) - SLOT ? addDays(today, 1) : today));
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [mine, setMine] = useState<Booking[]>([]);
  const { schedule, error, live, reload } = useSchedule(venue.id, date);

  const userId = session?.user.id;
  const reloadMine = useCallback(async () => {
    if (!userId) return setMine([]);
    try { setMine(await api.bookings()); } catch { /* lịch vẫn dùng được khi phần này lỗi */ }
  }, [userId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- tải dữ liệu khi người dùng đổi
  useEffect(() => { reloadMine(); }, [reloadMine, schedule]);

  const grid = useMemo(() => (schedule ? cells(schedule, mine, now) : null), [schedule, mine, now]);
  const holds = mine.filter((b) => b.status === "held" && Date.parse(b.holdExpiresAt!) > now - 5000);

  // Giờ đang chọn mà vừa bị người khác lấy thì coi như chưa chọn.
  const chosen = pick && grid && pick.venueId === venue.id && pick.date === date
    && range(pick.from, pick.to).every((m) => grid.get(pick.courtId)?.get(m) === "free") ? pick : null;
  const lost = pick && grid && pick.venueId === venue.id && pick.date === date && !chosen;
  const court = chosen && schedule!.courts.find((c) => c.id === chosen.courtId);

  const choose = (c: Court, m: number) => {
    setMessage(null);
    const free = (from: number, to: number) => range(from, to).every((x) => grid!.get(c.id)!.get(x) === "free");
    const base = { venueId: venue.id, date, courtId: c.id };
    if (chosen?.courtId === c.id) {
      if (m === chosen.from) return setPick(null);
      if (m > chosen.from && m + SLOT - chosen.from <= 240 && free(chosen.from, m + SLOT))
        return setPick({ ...chosen, to: m + SLOT });
    }
    setPick({ ...base, from: m, to: free(m, m + 2 * SLOT) ? m + 2 * SLOT : m + SLOT }); // mặc định 1 tiếng
  };

  const hold = async () => {
    if (!chosen) return;
    if (!session) {
      sessionStorage.setItem(REMEMBER, JSON.stringify(chosen));
      return router.push("/dang-nhap");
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
        <h1>{venue.name}</h1>
        <p>Mở cửa {venue.openTime.slice(0, 5)} – {venue.closeTime.slice(0, 5)}. Chạm vào giờ bắt đầu, rồi chạm giờ kết thúc.</p>
        {venues.length > 1 && (
          <label>Chọn sân <select value={venue.id} onChange={(e) => { setVenueId(e.target.value); setPick(null); }}>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select></label>
        )}
      </div>

      <div className="days" role="group" aria-label="Chọn ngày">
        {Array.from({ length: 14 }, (_, i) => addDays(today, i)).map((d) => (
          <button key={d} aria-pressed={d === date} onClick={() => { setDate(d); setPick(null); setMessage(null); }}>
            <span>{dayName(d, today)}</span><b>{shortDate(d)}</b>
          </button>
        ))}
      </div>

      <div className="court-wrap">
        {error && <p className="notice" role="alert">{error}</p>}
        {schedule && grid ? (
          <Grid schedule={schedule} grid={grid} now={now} chosen={chosen} onChoose={choose} />
        ) : !error && <div className="court skeleton" aria-busy="true">Đang tải lịch…</div>}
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

function Grid({ schedule, grid, now, chosen, onChoose }: {
  now: number; schedule: Schedule; grid: Map<string, Map<number, Cell>>; chosen: Pick | null; onChoose: (c: Court, m: number) => void;
}) {
  // Giờ đã qua chỉ làm khách phải kéo xuống; giữ lại những giờ đang có đơn của chính họ.
  const times = range(clockToMinute(schedule.venue.openTime), clockToMinute(schedule.venue.closeTime))
    .filter((m) => Date.parse(toInstant(schedule.date, m, schedule.venue.timezone)) > now
      || schedule.courts.some((c) => grid.get(c.id)!.get(m) === "mine"));
  return (
    <div className="court" style={{ "--courts": schedule.courts.length } as React.CSSProperties}>
      <div className="corner" />
      {schedule.courts.map((c) => (
        <div key={c.id} className="court-name"><b>{c.name}</b><span>{money(c.hourlyPriceVnd)}/giờ</span></div>
      ))}
      {times.map((m) => (
        <div key={m} className={m % 60 ? "line half" : "line"}>
          <span className="time">{m % 60 ? "" : minuteToClock(m)}</span>
          {schedule.courts.map((c) => {
            const state = grid.get(c.id)!.get(m)!;
            const on = chosen?.courtId === c.id && m >= chosen.from && m < chosen.to;
            const edge = on ? (m === chosen.from ? " first" : "") + (m + SLOT === chosen.to ? " last" : "") : "";
            return (
              <button key={c.id} className={`cell ${state}${on ? " on" : ""}${edge}`} disabled={state !== "free"}
                aria-pressed={on} onClick={() => onChoose(c, m)}
                aria-label={`${c.name}, ${minuteToClock(m)} đến ${minuteToClock(m + SLOT)}, ${LABEL[state]}`}>
                {on && m === chosen.from ? minuteToClock(m) : ""}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const range = (from: number, to: number) => Array.from({ length: Math.max(0, (to - from) / SLOT) }, (_, i) => from + i * SLOT);

function cells({ venue, date, courts, busy }: Schedule, mine: Booking[], now: number) {
  const tz = venue.timezone;
  const own = new Set(mine.filter((b) => b.status === "held" || b.status === "confirmed").map((b) => b.courtId + Date.parse(b.start)));
  const times = range(clockToMinute(venue.openTime), clockToMinute(venue.closeTime));
  const grid = new Map(courts.map((c) => [c.id, new Map<number, Cell>(
    times.map((m) => [m, Date.parse(toInstant(date, m, tz)) <= now ? "past" : "free"]))]));
  for (const b of busy) {
    const state: Cell = own.has(b.courtId + Date.parse(b.start)) ? "mine" : b.heldUntil ? "held" : "booked";
    for (const m of range(localMinute(b.start, tz), localMinute(b.end, tz))) grid.get(b.courtId)?.set(m, state);
  }
  return grid;
}
