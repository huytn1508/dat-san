import { defineConfig, devices } from "@playwright/test";

const env = {
  NEXT_PUBLIC_API_URL: "http://127.0.0.1:5081",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:5999",
  NEXT_PUBLIC_SUPABASE_KEY: "e2e",
};

export default defineConfig({
  testDir: "e2e",
  workers: 1, // các test dùng chung một database
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: "http://127.0.0.1:3100", channel: "chrome", locale: "vi-VN", trace: "retain-on-failure" },
  projects: [
    { name: "máy tính", use: { viewport: { width: 1280, height: 900 } } },
    { name: "điện thoại", use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
  webServer: [
    { command: "node e2e/fake-auth.mjs", url: "http://127.0.0.1:5999/auth/v1/.well-known/jwks.json" },
    { command: "node e2e/start-api.mjs", url: "http://127.0.0.1:5081/health", timeout: 120_000 },
    { command: "npm run build && npx next start -p 3100 -H 127.0.0.1", url: "http://127.0.0.1:3100", timeout: 180_000, env },
  ],
});
