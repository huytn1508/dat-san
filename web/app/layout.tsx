import type { Metadata } from "next";
import "@fontsource-variable/archivo/wdth.css";
import { Header } from "@/components/Header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vào sân: đặt sân cầu lông, pickleball",
  description: "Xem giờ trống và đặt sân cầu lông, pickleball. Lịch cập nhật trực tiếp, không bao giờ trùng giờ.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>
        <Header />
        <main>{children}</main>
      </body>
    </html>
  );
}
