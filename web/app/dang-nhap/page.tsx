"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Band } from "@/components/Band";
import { supabase } from "@/lib/supabase";

const ERRORS: Record<string, string> = {
  invalid_credentials: "Email hoặc mật khẩu chưa đúng.",
  email_not_confirmed: "Bạn chưa xác nhận email. Mở thư chúng tôi đã gửi và bấm vào đường dẫn trong đó.",
  user_already_exists: "Email này đã có tài khoản. Bạn đăng nhập nhé.",
  weak_password: "Mật khẩu quá yếu. Dùng ít nhất 8 ký tự.",
  over_email_send_rate_limit: "Đã gửi quá nhiều thư. Bạn đợi một lúc rồi thử lại.",
  anonymous_provider_disabled: "Chế độ dùng thử đang tắt. Bạn tạo tài khoản bằng email nhé.",
  over_request_rate_limit: "Có quá nhiều lượt dùng thử từ mạng này. Bạn đợi một lúc rồi thử lại.",
  email_address_invalid: "Địa chỉ email này không dùng được.",
};

/** Chỉ nhận đường dẫn trong trang này, để không ai gửi được link đăng nhập rồi chuyển khách sang trang khác. */
function nextPath() {
  const next = new URLSearchParams(location.search).get("next") ?? "/";
  return /^\/(?![/\\])/.test(next) ? next : "/";
}

export default function SignIn() {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const account = { email: String(form.get("email")), password: String(form.get("password")) };
    setBusy(true);
    setNote(null);
    const { data, error } = creating
      ? await supabase.auth.signUp({ ...account, options: { emailRedirectTo: location.origin } })
      : await supabase.auth.signInWithPassword(account);
    setBusy(false);
    if (error) setNote(ERRORS[error.code ?? ""] ?? "Chưa đăng nhập được. Kiểm tra mạng rồi thử lại.");
    else if (data.session) router.push(nextPath());
    else setNote(`Đã gửi thư tới ${account.email}. Bấm vào đường dẫn trong thư để kích hoạt tài khoản.`);
  };

  // Mỗi người bấm được một tài khoản riêng, nên không ai thấy hay huỷ được đơn của người khác.
  const tryDemo = async () => {
    setBusy(true);
    setNote(null);
    const { error } = await supabase.auth.signInAnonymously();
    setBusy(false);
    if (error) setNote(ERRORS[error.code ?? ""] ?? "Chưa vào được. Kiểm tra mạng rồi thử lại.");
    else router.push(nextPath());
  };

  return (
    <><Band title={creating ? "Tạo tài khoản" : "Đăng nhập"} />
    <div className="narrow">
      <section className="demo">
        <p><b>Chỉ muốn xem thử?</b> Vào ngay, không cần email. Đơn đặt thử chỉ xem lại được trên trình duyệt này.</p>
        <button className="primary" onClick={tryDemo} disabled={busy}>Dùng thử ngay</button>
      </section>
      <div aria-live="polite">{note && <p className="notice">{note}</p>}</div>
      <p>{creating ? "Hoặc tạo tài khoản bằng email:" : "Hoặc dùng tài khoản của bạn:"}</p>
      <form onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Mật khẩu
          <input name="password" type="password" required minLength={creating ? 8 : undefined}
            autoComplete={creating ? "new-password" : "current-password"} />
        </label>
        <button className="primary" disabled={busy}>{creating ? "Tạo tài khoản" : "Đăng nhập"}</button>
      </form>
      <button className="link" onClick={() => { setCreating(!creating); setNote(null); }}>
        {creating ? "Đã có tài khoản? Đăng nhập" : "Chưa có tài khoản? Tạo tài khoản"}
      </button>
    </div></>
  );
}
