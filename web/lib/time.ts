// Mọi giờ hiển thị là giờ của SÂN, kể cả khi khách mở trang ở múi giờ khác.
export const SLOT = 30; // phút

function parts(at: Date, timezone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(at).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

export const localDate = (at: Date | string, tz: string) => parts(new Date(at), tz).date;
export const localMinute = (at: Date | string, tz: string) => parts(new Date(at), tz).minute;

/** Đổi "ngày + phút trong ngày" tại sân thành thời điểm tuyệt đối. */
export function toInstant(date: string, minute: number, tz: string): string {
  const guess = Date.parse(`${date}T00:00:00Z`) + minute * 60_000;
  const seen = parts(new Date(guess), tz);
  const offset = Date.parse(`${seen.date}T00:00:00Z`) + seen.minute * 60_000 - guess;
  return new Date(guess - offset).toISOString();
}

export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const clockToMinute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const minuteToClock = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const money = (vnd: number) => `${vnd.toLocaleString("vi-VN")}đ`;

const WEEKDAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
export function dayName(date: string, today: string) {
  if (date === today) return "Hôm nay";
  if (date === addDays(today, 1)) return "Ngày mai";
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}
export const shortDate = (date: string) => `${Number(date.slice(8))}/${Number(date.slice(5, 7))}`;
