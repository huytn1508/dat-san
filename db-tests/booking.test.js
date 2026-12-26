// Test chạy trên Postgres thật: lỗi tranh chấp không thể kiểm bằng database giả.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID as uid } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54329/datsan_test';
// Test xoá schema "app", nên từ chối chạy trên database không mang tên test.
if (!new URL(url).pathname.endsWith('_test')) throw new Error('Tên database phải kết thúc bằng _test');

const N = 100;
const pool = new pg.Pool({ connectionString: url, max: N });
const q = (sql, args) => pool.query(sql, args);
let court;

const at = (h, m = 0) => new Date(Date.UTC(2030, 0, 1, h, m));
const hold = (c, start, end, user = uid(), db = pool) =>
  db.query('select * from app.hold_slot($1,$2,$3,$4)', [c, user, start, end]).then(r => r.rows[0]);
const expire = id =>
  q("update app.bookings set hold_expires_at = clock_timestamp() - interval '1 second' where id=$1", [id]);

// Mở sẵn n kết nối rồi mới bắn cùng lúc, để các yêu cầu thật sự chồng lên nhau.
async function together(n, fn) {
  const clients = await Promise.all(Array.from({ length: n }, () => pool.connect()));
  try { return await Promise.allSettled(clients.map(fn)); }
  finally { clients.forEach(c => c.release()); }
}
const winners = rs => {
  const failed = rs.filter(r => r.status === 'rejected');
  assert.equal(failed.length, 0, `Có lỗi ngoài dự kiến: ${failed[0]?.reason}`);
  return rs.filter(r => r.value).length;
};

before(async () => {
  await q('drop schema if exists app cascade');
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await q(readFileSync(new URL(f, dir), 'utf8'));
});
after(() => pool.end());
beforeEach(async () => {
  await q('truncate app.venues, app.courts, app.bookings');
  const v = await q("insert into app.venues(owner_id,name) values($1,'Sân thử') returning id", [uid()]);
  const c = await q("insert into app.courts(venue_id,name,hourly_price_vnd) values($1,'Sân 1',120000) returning id", [v.rows[0].id]);
  court = c.rows[0].id;
});

test('ĐỐI CHỨNG: kiểm tra trống rồi mới lưu thì bị đặt trùng', async t => {
  await q('drop table if exists app.naive; create table app.naive(during tstzrange)');
  const rs = await together(N, async c => {
    const r = await c.query('select 1 from app.naive where during && tstzrange($1,$2)', [at(18), at(19)]);
    if (r.rowCount) return false;
    await c.query('insert into app.naive values (tstzrange($1,$2))', [at(18), at(19)]);
    return true;
  });
  await q('drop table app.naive');
  t.diagnostic(`Cách ngây thơ: ${winners(rs)} người cùng "đặt được" một giờ`);
  assert.ok(winners(rs) > 1);
});

test('100 người giữ cùng một giờ: đúng 1 người được', async () => {
  const rs = await together(N, c => hold(court, at(18), at(19), uid(), c));
  assert.equal(winners(rs), 1);
  assert.equal((await q('select 1 from app.bookings')).rowCount, 1);
});

test('chỗ giữ quá hạn: 100 người tranh lại, đúng 1 người được', async () => {
  const old = await hold(court, at(18), at(19));
  await expire(old.id);
  assert.equal(winners(await together(N, c => hold(court, at(18), at(19), uid(), c))), 1);
  assert.equal((await q('select status from app.bookings where id=$1', [old.id])).rows[0].status, 'expired');
});

test('100 yêu cầu với giờ ngẫu nhiên: không cặp nào giao nhau', async () => {
  const rs = await together(N, c => {
    const s = Math.floor(Math.random() * 20), len = 1 + Math.floor(Math.random() * 4);
    return hold(court, at(5, s * 30), at(5, (s + len) * 30), uid(), c);
  });
  assert.ok(winners(rs) > 1);
  const bad = await q(`select 1 from app.bookings a join app.bookings b
    on a.id < b.id and a.court_id = b.court_id and a.during && b.during`);
  assert.equal(bad.rowCount, 0);
});

test('giờ liền kề và sân khác thì được, chồng một phần thì không', async () => {
  assert.ok(await hold(court, at(18), at(19)));
  assert.ok(await hold(court, at(19), at(20)));
  assert.equal(await hold(court, at(18, 30), at(19, 30)), undefined);
  const c2 = await q("insert into app.courts(venue_id,name,hourly_price_vnd) select venue_id,'Sân 2',1 from app.courts returning id");
  assert.ok(await hold(c2.rows[0].id, at(18), at(19)));
});

test('INSERT thẳng, bỏ qua hàm, vẫn bị database chặn', async () => {
  await hold(court, at(18), at(19));
  await assert.rejects(
    q("insert into app.bookings(court_id,user_id,during,status,price_vnd) values($1,$2,tstzrange($3,$4),'confirmed',0)",
      [court, uid(), at(18), at(19)]),
    { code: '23P01', constraint: 'no_double_booking' });
});

test('xác nhận: sai người hoặc quá hạn thì không được', async () => {
  const me = uid();
  const b = await hold(court, at(18), at(19, 30), me);
  assert.equal(b.price_vnd, 180000);
  const confirm = user => q('select * from app.confirm_booking($1,$2)', [b.id, user]).then(r => r.rows[0]);
  assert.equal(await confirm(uid()), undefined);
  assert.equal((await confirm(me)).status, 'confirmed');

  const late = await hold(court, at(20), at(21), me);
  await expire(late.id);
  assert.equal((await q('select * from app.confirm_booking($1,$2)', [late.id, me])).rowCount, 0);
});

test('một người gửi 100 yêu cầu cùng lúc: chỉ giữ được 2 chỗ', async () => {
  const me = uid();
  const rs = await together(N, (c, i) => hold(court, at(5, i * 30), at(5, (i + 1) * 30), me, c));
  assert.equal(rs.filter(r => r.value).length, 2);
  assert.ok(rs.filter(r => r.status === 'rejected').every(r => r.reason.code === 'DS001'));
  // Chỗ quá hạn không tính vào giới hạn.
  await q("update app.bookings set hold_expires_at = clock_timestamp() - interval '1 second'");
  assert.ok(await hold(court, at(5), at(6), me));
});

test('huỷ xong thì người khác đặt được, người lạ không huỷ hộ được', async () => {
  const me = uid();
  const b = await hold(court, at(18), at(19), me);
  const cancel = user => q('select * from app.cancel_booking($1,$2)', [b.id, user]).then(r => r.rowCount);
  assert.equal(await cancel(uid()), 0);
  assert.equal(await cancel(me), 1);
  assert.ok(await hold(court, at(18), at(19)));
});

test('chủ khoá giờ đúng lúc khách đặt: chỉ một bên được', async () => {
  const owner = (await q('select owner_id from app.venues')).rows[0].owner_id;
  const close = (db, user = owner, s = at(18), e = at(19)) =>
    db.query('select * from app.close_court($1,$2,$3,$4,$5)', [court, user, s, e, 'Sửa đèn']).then(r => r.rows[0]);
  for (let round = 0; round < 5; round++) {
    await q('truncate app.bookings');
    const rs = await together(N, (c, i) => (i % 2 ? hold(court, at(18), at(19), uid(), c) : close(c)));
    assert.equal(winners(rs), 1);
  }
  await q('truncate app.bookings');
  assert.ok(await close(pool, owner, at(5), at(17)));                 // khoá dài thì được
  await assert.rejects(hold(court, at(17), at(23)), { code: '23514' }); // khách vẫn tối đa 4 tiếng
  await assert.rejects(close(pool, uid(), at(20), at(21)), { code: 'P0002' }); // không phải chủ sân
});

test('chủ sân đổi giá: đơn cũ giữ giá cũ, người lạ không đổi được', async () => {
  const owner = (await q('select owner_id from app.venues')).rows[0].owner_id;
  const old = await hold(court, at(18), at(19));
  const price = user => q('select * from app.set_court_price($1,$2,90000)', [court, user]).then(r => r.rowCount);
  assert.equal(await price(uid()), 0);
  assert.equal(await price(owner), 1);
  assert.equal((await hold(court, at(19), at(20))).price_vnd, 90000);
  assert.equal((await q('select price_vnd from app.bookings where id=$1', [old.id])).rows[0].price_vnd, 120000);
});

test('khoảng giờ quá ngắn, quá dài hoặc vô hạn bị từ chối', async () => {
  for (const [s, e] of [[at(18), at(18, 10)], [at(10), at(18)], [at(18), null]])
    await assert.rejects(hold(court, s, e));
});
