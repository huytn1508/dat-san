import type { ReactNode } from "react";

/** Dải đầu trang: một góc sân cầu lông nhìn từ trên xuống, đúng tỉ lệ vạch thật (13,4 x 6,1 m). */
export function Band({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="band">
      <svg className="band-court" viewBox="-2 -2 138 65" aria-hidden="true" focusable="false">
        <g fill="none" stroke="currentColor" strokeWidth="0.9">
          <rect width="134" height="61" />
          <path d="M0 4.6H134M0 56.4H134M7.6 0V61M126.4 0V61M47.2 0V61M86.8 0V61M0 30.5H47.2M86.8 30.5H134" />
          <path d="M67 -2V63" strokeDasharray="1.6 1.2" />
        </g>
        <circle className="band-ball" cx="38" cy="22" r="2.6" />
      </svg>
      <div className="band-text"><h1>{title}</h1>{children}</div>
    </div>
  );
}
