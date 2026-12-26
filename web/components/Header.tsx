"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";

export function Header() {
  const session = useSession();
  const path = usePathname();
  const router = useRouter();
  const current = (p: string) => (path === p ? "page" : undefined);
  return (
    <header className="top">
      <Link href="/" className="brand">Vào sân</Link>
      <nav aria-label="Chính">
        <Link href="/" aria-current={current("/")}>Đặt sân</Link>
        {session && <Link href="/don-cua-toi" aria-current={current("/don-cua-toi")}>Đơn của tôi</Link>}
        <Link href="/chu-san" aria-current={current("/chu-san")}>Chủ sân</Link>
        {session && <button className="link" onClick={() => supabase.auth.signOut()}>Đăng xuất</button>}
        {session === undefined && <span className="wait" aria-hidden="true">Đăng nhập</span>}
        {session === null && (
          <Link href="/dang-nhap" aria-current={current("/dang-nhap")} onClick={(e) => {
            if (path === "/dang-nhap" || e.ctrlKey || e.metaKey) return;
            e.preventDefault(); // nhớ trang đang xem để đăng nhập xong quay lại
            router.push(`/dang-nhap?next=${encodeURIComponent(location.pathname + location.search)}`);
          }}>Đăng nhập</Link>
        )}
      </nav>
    </header>
  );
}
