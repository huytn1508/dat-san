// Thay Supabase Auth khi test: cấp token ES256 đúng định dạng thật, để API kiểm chữ ký như thật.
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer } from "node:http";

const PORT = 5999;
const issuer = `http://127.0.0.1:${PORT}/auth/v1`;
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");

function session(email) {
  const h = createHash("sha256").update(email).digest("hex");
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "ES256", kid: "e2e", typ: "JWT" })}.${b64({ iss: issuer, aud: "authenticated", sub: id, email, iat: now, exp: now + 3600 })}`;
  const token = `${body}.${sign("sha256", Buffer.from(body), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
  const user = { id, email, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  return { access_token: token, refresh_token: "e2e", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, user };
}

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" });
    res.end(JSON.stringify(body));
  };
  const path = new URL(req.url, issuer).pathname;
  if (req.method === "OPTIONS") return send(200, {});
  if (path.endsWith("/jwks.json")) return send(200, { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "e2e", alg: "ES256", use: "sig" }] });
  if (path.endsWith("/logout")) return send(200, {});
  if (path.endsWith("/signup")) return send(200, session(randomUUID())); // đăng nhập ẩn danh
  if (path.endsWith("/token")) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const { email, password } = JSON.parse(raw);
    return password === "mat-khau-dung" ? send(200, session(email)) : send(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
  }
  send(404, {});
}).listen(PORT, "127.0.0.1");
