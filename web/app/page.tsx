import { Band } from "@/components/Band";
import { Home } from "@/components/Home";
import type { Venue } from "@/lib/api";

/**
 * Danh sách sân hiếm khi đổi, nên máy chủ web lấy sẵn và giữ 5 phút. Khách thấy trang ngay,
 * và trình duyệt chỉ còn phải hỏi lịch. Lấy không được thì trình duyệt tự hỏi như bình thường.
 */
async function listedVenues(): Promise<Venue[] | null> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/venues`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(8000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export default async function Page() {
  return (
    <>
      <Band title="Chọn giờ, vào sân.">
        <p>Lịch trống cập nhật trực tiếp. Giữ chỗ 5 phút, trả tiền tại sân.</p>
      </Band>
      <Home venues={await listedVenues()} />
    </>
  );
}
