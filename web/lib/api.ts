import { supabase } from "./supabase";

export type Venue = { id: string; name: string; timezone: string; openTime: string; closeTime: string };
export type Court = { id: string; name: string; hourlyPriceVnd: number };
export type Busy = { courtId: string; start: string; end: string; heldUntil: string | null; closed: boolean };
export type Schedule = { venue: Venue; date: string; courts: Court[]; busy: Busy[] };
export type Booking = {
  id: string; courtId: string; courtName: string; venueName: string; timezone: string;
  start: string; end: string;
  status: "held" | "confirmed" | "cancelled" | "expired";
  holdExpiresAt: string | null; priceVnd: number; cancelledByVenue: boolean;
};
export type OwnerBooking = {
  id: string; courtId: string; start: string; end: string;
  status: "held" | "confirmed"; kind: "booking" | "maintenance"; note: string | null; priceVnd: number;
};

/** Mã ngắn để khách đọc cho chủ sân, thay vì phải để lộ email hay số điện thoại. */
export const bookingCode = (id: string) => id.slice(0, 6).toUpperCase();

const MESSAGES: Record<string, string> = {
  slot_taken: "Vừa có người đặt giờ này trước bạn. Lịch đã cập nhật, bạn chọn giờ khác nhé.",
  too_many_holds: "Bạn đang giữ 2 chỗ chưa xác nhận. Hãy xác nhận hoặc bỏ bớt một chỗ.",
  hold_expired: "Đã quá 5 phút nên chỗ này được nhả ra. Bạn chọn lại giờ nhé.",
  in_the_past: "Giờ này đã qua. Bạn chọn giờ khác nhé.",
  too_far_ahead: "Chỉ đặt được trong 30 ngày tới.",
  outside_opening_hours: "Giờ này nằm ngoài giờ mở cửa.",
  invalid_duration: "Mỗi lần đặt từ 30 phút đến 4 tiếng.",
  already_started: "Buổi chơi đã bắt đầu nên không huỷ được nữa.",
  venue_not_found: "Không tìm thấy sân này. Bạn kiểm tra lại đường dẫn nhé.",
  slot_in_use: "Giờ này đang có đơn hoặc có người đang giữ. Huỷ đơn trước rồi mới khoá được.",
  already_has_venue: "Bạn đã có một sân rồi. Tải lại trang để xem.",
  invalid_name: "Tên sân cần từ 1 đến 60 ký tự.",
  invalid_range: "Giờ kết thúc phải sau giờ bắt đầu, tính tròn 30 phút.",
  invalid_price: "Giá phải tròn nghìn, từ 0đ đến 10.000.000đ.",
  booking_not_found: "Đơn này đã huỷ hoặc đã kết thúc.",
  unauthorized: "Phiên đăng nhập đã hết. Bạn đăng nhập lại nhé.",
  network: "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.",
};

export class ApiError extends Error {
  constructor(public code: string) {
    super(MESSAGES[code] ?? "Máy chủ gặp lỗi. Bạn thử lại sau ít phút.");
  }
}

async function call<T>(path: string, options: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.auth) {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new ApiError("unauthorized");
    headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  let res: Response;
  try {
    res = await fetch(process.env.NEXT_PUBLIC_API_URL + path, {
      method: options.method, headers, cache: "no-store",
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError("network");
  }
  if (res.ok) return res.json();
  if (res.status === 401) throw new ApiError("unauthorized");
  const problem = await res.json().catch(() => ({}));
  throw new ApiError(problem.code ?? "unknown");
}

export const api = {
  venues: () => call<Venue[]>("/venues"),
  venue: (id: string) => call<Venue>(`/venues/${encodeURIComponent(id)}`),
  schedule: (venueId: string, date: string) => call<Schedule>(`/venues/${venueId}/schedule?date=${date}`),
  bookings: () => call<Booking[]>("/bookings", { auth: true }),
  hold: (courtId: string, start: string, end: string) =>
    call<{ id: string }>("/bookings", { method: "POST", auth: true, body: { courtId, start, end } }),
  confirm: (id: string) => call<unknown>(`/bookings/${id}/confirm`, { method: "POST", auth: true }),
  cancel: (id: string) => call<unknown>(`/bookings/${id}/cancel`, { method: "POST", auth: true }),
  owner: {
    venue: () => call<{ venue: Venue; courts: Court[] }>("/owner/venue", { auth: true }),
    create: (name: string, openTime: string, closeTime: string) =>
      call<Venue>("/owner/venue", { method: "POST", auth: true, body: { name, openTime, closeTime } }),
    day: (date: string) => call<OwnerBooking[]>(`/owner/day?date=${date}`, { auth: true }),
    close: (courtId: string, start: string, end: string, note: string) =>
      call<OwnerBooking>("/owner/closures", { method: "POST", auth: true, body: { courtId, start, end, note } }),
    cancel: (id: string) => call<unknown>(`/owner/bookings/${id}/cancel`, { method: "POST", auth: true }),
    price: (courtId: string, hourlyPriceVnd: number) =>
      call<unknown>(`/owner/courts/${courtId}/price`, { method: "PUT", auth: true, body: { hourlyPriceVnd } }),
  },
};
