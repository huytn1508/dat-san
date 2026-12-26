// Tạo database test mới, chạy migration và dữ liệu mẫu thật, rồi bật API .NET nối vào đó.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { ADMIN, DB } from "./db.mjs";

const run = async (database, statements) => {
  const c = new pg.Client({ ...ADMIN, database });
  await c.connect();
  for (const s of statements) await c.query(s);
  await c.end();
};
const root = new URL("../../supabase/", import.meta.url);
const read = (f) => readFileSync(new URL(f, root), "utf8");

await run("postgres", [`drop database if exists ${DB} with (force)`, `create database ${DB}`]);
await run(DB, [
  ...readdirSync(new URL("migrations/", root)).sort().map((f) => read(`migrations/${f}`)),
  read("seed.sql"),
  "alter role datsan_api login password 'dev-only'",
]);

spawn("dotnet", ["run", "--no-launch-profile", "--project", "../api/src/DatSan.Api"], {
  stdio: "inherit",
  env: {
    ...process.env,
    ASPNETCORE_URLS: "http://127.0.0.1:5081",
    ConnectionStrings__Db: `Host=${ADMIN.host};Port=${ADMIN.port};Database=${DB};Username=datsan_api;Password=dev-only`,
    Supabase__Url: "http://127.0.0.1:5999",
    Cors__Origins__0: "http://127.0.0.1:3100",
  },
}).on("exit", (code) => process.exit(code ?? 1));
