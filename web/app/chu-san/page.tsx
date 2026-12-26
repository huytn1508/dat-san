"use client";
import dynamic from "next/dynamic";

const OwnerPage = dynamic(() => import("@/components/OwnerPage"), { ssr: false, loading: () => <p className="empty">Đang tải…</p> });

export default function Page() {
  return <OwnerPage />;
}
