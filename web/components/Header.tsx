"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";

export function Header() {
  const session = useSession();
  const path = usePathname();
  const current = (p: string) => (path === p ? "page" : undefined);
  return (
    <header className="top">
      <Link href="/" className="brand">Vào sân</Link>
      <nav aria-label="Chính">
        <Link href="/" aria-current={current("/")}>Đặt sân</Link>
        {session && <Link href="/don-cua-toi" aria-current={current("/don-cua-toi")}>Đơn của tôi</Link>}
        {session && <button className="link" onClick={() => supabase.auth.signOut()}>Đăng xuất</button>}
        {session === null && <Link href="/dang-nhap" aria-current={current("/dang-nhap")}>Đăng nhập</Link>}
      </nav>
    </header>
  );
}
