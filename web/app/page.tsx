"use client";
import dynamic from "next/dynamic";

// Lịch phụ thuộc giờ hiện tại và phiên đăng nhập, nên chỉ dựng ở trình duyệt.
const Booker = dynamic(() => import("@/components/Booker"), {
  ssr: false,
  loading: () => <p className="empty">Đang tải lịch sân…</p>,
});

export default function Page() {
  return <Booker />;
}
