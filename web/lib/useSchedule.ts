"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type Schedule } from "./api";
import { supabase } from "./supabase";

/**
 * Lịch của một sân trong một ngày, tự cập nhật khi có người đặt.
 * Tín hiệu realtime chỉ nói "có thay đổi"; dữ liệu luôn lấy lại từ API, nên tín hiệu giả cũng vô hại.
 */
export function useSchedule(venueId: string, date: string) {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await api.schedule(venueId, date);
      if (turn !== latest.current) return; // đã có lần tải mới hơn
      setSchedule(next);
      setError(null);
    } catch (e) {
      if (turn === latest.current) setError((e as ApiError).message);
    }
  }, [venueId, date]);

  useEffect(() => {
    const turns = latest;
    let soon: ReturnType<typeof setTimeout> | undefined;
    // Gộp nhiều tín hiệu sát nhau thành một lần tải.
    const refresh = () => { clearTimeout(soon); soon = setTimeout(reload, 150); };
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };

    refresh();
    const channel = supabase.channel(`venue:${venueId}`)
      .on("broadcast", { event: "changed" }, refresh)
      .subscribe((status) => {
        setLive(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") refresh(); // bù những gì lỡ mất lúc rớt mạng
      });
    const poll = setInterval(onVisible, 30_000); // dự phòng khi realtime bị chặn
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(soon);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
      turns.current++; // bỏ qua kết quả còn đang tải dở
    };
  }, [venueId, reload]);

  // Chỗ giữ hết hạn không tạo ra thay đổi nào trong database, nên phải tự hẹn giờ tải lại.
  useEffect(() => {
    const next = Math.min(...(schedule?.busy ?? []).flatMap((b) => (b.heldUntil ? [Date.parse(b.heldUntil)] : [])));
    if (!Number.isFinite(next)) return;
    const t = setTimeout(reload, Math.max(next - Date.now(), 0) + 1000);
    return () => clearTimeout(t);
  }, [schedule, reload]);

  return { schedule: schedule?.date === date && schedule.venue.id === venueId ? schedule : null, error, live, reload };
}
