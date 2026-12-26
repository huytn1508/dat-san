import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { ADMIN, DB } from "./db.mjs";

const db = new pg.Pool({ ...ADMIN, database: DB });
test.beforeEach(() => db.query("truncate app.bookings"));
test.afterAll(() => db.end());

const signIn = async (page: Page, email: string) => {
  await page.goto("/dang-nhap");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill("mat-khau-dung");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
};
const tomorrow = (page: Page) => page.getByRole("button", { name: /Ngày mai/ }).click();
const cell = (page: Page, from: string, court = "Cầu lông 1") => page.getByRole("button", { name: new RegExp(`^${court}, ${from} đến`) });
const newUser = async (browser: Browser, email: string) => {
  const page = await (await browser.newContext({ baseURL: "http://127.0.0.1:3100", locale: "vi-VN" })).newPage();
  await signIn(page, email);
  await tomorrow(page);
  return page;
};

test("đặt sân từ đầu đến cuối rồi huỷ", async ({ page }) => {
  await signIn(page, "an@example.com");
  await tomorrow(page);
  await cell(page, "18:00").click();
  await cell(page, "19:00").click(); // kéo dài thành 18:00 - 19:30
  await expect(page.getByText("150.000đ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Giữ chỗ 5 phút" }).click();
  await expect(page.getByRole("timer")).toHaveText(/^(5:00|4:5\d)$/);
  await page.getByRole("button", { name: "Xác nhận đặt sân" }).click();
  await expect(page.getByText("Đã xác nhận Cầu lông 1")).toBeVisible();
  await expect(cell(page, "18:30")).toHaveAccessibleName(/của bạn/);

  await page.getByRole("link", { name: "Đơn của tôi" }).click();
  await expect(page.getByText(/18:00 – 19:30/)).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Huỷ" }).click();
  await expect(page.getByText("Đã huỷ đơn.")).toBeVisible();
  await expect(page.getByText("Bạn chưa có giờ nào sắp tới.")).toBeVisible();
});

test("hai người bấm giữ cùng một giờ cùng lúc: một người được, người kia được báo", async ({ browser }) => {
  const people = await Promise.all([newUser(browser, "binh@example.com"), newUser(browser, "chi@example.com")]);
  for (const p of people) await cell(p, "18:00").click();
  await Promise.all(people.map((p) => p.getByRole("button", { name: "Giữ chỗ 5 phút" }).click()));

  const won = await Promise.all(people.map(async (p) => {
    const timer = p.getByRole("timer");
    const lost = p.getByText("Vừa có người đặt giờ này trước bạn");
    await expect(timer.or(lost)).toBeVisible();
    return timer.isVisible();
  }));
  expect(won.filter(Boolean)).toHaveLength(1);
  await expect(cell(people[won.indexOf(false)], "18:00")).toHaveAccessibleName(/đang có người giữ/);
});

test("chưa đăng nhập vẫn chọn được giờ, đăng nhập xong giờ đã chọn còn nguyên", async ({ page }) => {
  await page.goto("/");
  await tomorrow(page);
  await cell(page, "07:00", "Pickleball 1").click();
  await page.getByRole("button", { name: "Đăng nhập để giữ chỗ" }).click();
  await page.getByLabel("Email").fill("dung@example.com");
  await page.getByLabel("Mật khẩu").fill("sai");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByText("Email hoặc mật khẩu chưa đúng.")).toBeVisible();
  await page.getByLabel("Mật khẩu").fill("mat-khau-dung");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByText("07:00 – 08:00")).toBeVisible();
  await page.getByRole("button", { name: "Giữ chỗ 5 phút" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
});

test("giữ chỗ thứ ba bị từ chối; quá hạn thì không xác nhận được", async ({ page }) => {
  await signIn(page, "giang@example.com");
  await tomorrow(page);
  for (const [i, t] of ["06:00", "08:00"].entries()) {
    await cell(page, t).click();
    await page.getByRole("button", { name: "Giữ chỗ 5 phút" }).click();
    await expect(page.getByRole("timer")).toHaveCount(i + 1);
  }
  await cell(page, "10:00").click();
  await page.getByRole("button", { name: "Giữ chỗ 5 phút" }).click();
  await expect(page.getByText("Bạn đang giữ 2 chỗ chưa xác nhận")).toBeVisible();

  await db.query("update app.bookings set hold_expires_at = now() - interval '1 second'");
  await page.getByRole("button", { name: "Xác nhận đặt sân" }).first().click();
  await expect(page.getByText("Đã quá 5 phút nên chỗ này được nhả ra")).toBeVisible();
  await expect(cell(page, "06:00")).toHaveAccessibleName(/trống/);
});

test("buổi tối: ẩn giờ đã qua, hết giờ thì mở sẵn ngày mai", async ({ page }) => {
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10); // ngày ở Việt Nam
  await db.query(`insert into app.bookings(court_id, user_id, during, status, price_vnd)
    select id, gen_random_uuid(), tstzrange($1, $2), 'confirmed', 0 from app.courts limit 1`,
    [`${today}T18:00:00+07:00`, `${today}T19:00:00+07:00`]); // đơn cũ của người khác cũng phải ẩn
  await page.clock.setFixedTime(new Date(`${today}T20:10:00+07:00`));
  await page.goto("/");
  await expect(cell(page, "20:30")).toBeVisible();
  for (const t of ["18:00", "20:00"]) for (const c of ["Cầu lông 1", "Cầu lông 2", "Pickleball 1"]) await expect(cell(page, t, c)).toHaveCount(0);

  await page.clock.setFixedTime(new Date(`${today}T21:45:00+07:00`));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Ngày mai/ })).toHaveAttribute("aria-pressed", "true");
  await expect(cell(page, "05:00")).toBeVisible();
});

test("dùng thử không cần tài khoản, mỗi người một tài khoản riêng", async ({ page, browser }) => {
  await page.goto("/");
  await tomorrow(page);
  await cell(page, "18:00").click();
  await page.getByRole("button", { name: "Đăng nhập để giữ chỗ" }).click();
  await page.getByRole("button", { name: "Dùng thử ngay" }).click();
  await expect(page.getByText("18:00 – 19:00")).toBeVisible();
  await page.getByRole("button", { name: "Giữ chỗ 5 phút" }).click();
  await page.getByRole("button", { name: "Xác nhận đặt sân" }).click();
  await expect(page.getByText("Đã xác nhận Cầu lông 1")).toBeVisible();

  const other = await (await browser.newContext({ baseURL: "http://127.0.0.1:3100", locale: "vi-VN" })).newPage();
  await other.goto("/dang-nhap");
  await other.getByRole("button", { name: "Dùng thử ngay" }).click();
  await tomorrow(other);
  await expect(cell(other, "18:00")).toHaveAccessibleName(/đã đặt/);
  await other.getByRole("link", { name: "Đơn của tôi" }).click();
  await expect(other.getByText("Bạn chưa có giờ nào sắp tới.")).toBeVisible();
});
