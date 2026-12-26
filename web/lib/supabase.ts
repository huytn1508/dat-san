import { createClient } from "@supabase/supabase-js";

// Chỉ dùng cho đăng nhập và nhận tín hiệu realtime. Mọi dữ liệu đặt sân đi qua API .NET.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_KEY!,
);
