import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { preconnect } from "react-dom";
import { Header } from "@/components/Header";
import "./globals.css";

// next/font tải font sớm và chỉnh font tạm cho vừa cỡ, nên chữ không nhảy khi font thật hiện ra.
// Hai file vì chữ có dấu tiếng Việt nằm riêng; trình duyệt tự lấy đúng file cho từng chữ.
const latin = localFont({
  src: "../node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2",
  variable: "--font-latin", weight: "100 900", display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});
const vietnamese = localFont({
  src: "../node_modules/@fontsource-variable/archivo/files/archivo-vietnamese-wdth-normal.woff2",
  variable: "--font-vietnamese", weight: "100 900", display: "swap", adjustFontFallback: false,
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});

const description = "Xem giờ trống và đặt sân cầu lông, pickleball. Lịch cập nhật trực tiếp, không bao giờ trùng giờ.";

export const metadata: Metadata = {
  metadataBase: new URL("https://datsancaulongvapickleball.vercel.app"),
  title: { default: "Vào sân: đặt sân cầu lông, pickleball", template: "%s | Vào sân" },
  description,
  openGraph: { title: "Vào sân", description, locale: "vi_VN", type: "website" },
};
export const viewport: Viewport = { themeColor: "#0f5545" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  preconnect(process.env.NEXT_PUBLIC_API_URL!, { crossOrigin: "anonymous" }); // mở sẵn kết nối tới API
  return (
    <html lang="vi" className={`${latin.variable} ${vietnamese.variable}`}>
      <body>
        <Header />
        <main>{children}</main>
        <footer>
          <span>Vào sân, dự án cá nhân của huytn1508.</span>
          <a href="https://github.com/huytn1508/dat-san">Xem mã nguồn</a>
        </footer>
      </body>
    </html>
  );
}
