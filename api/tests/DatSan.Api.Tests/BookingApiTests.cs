using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace DatSan.Api.Tests;

public class BookingApiTests(ApiFixture fx) : IClassFixture<ApiFixture>
{
    private static readonly DateOnly Day = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(7));
    private static DateTimeOffset At(int hour) => new(Day.ToDateTime(new TimeOnly(hour, 0)), TimeSpan.FromHours(7));
    private static object Slot(Guid court, int from = 18, int to = 19) => new { courtId = court, start = At(from), end = At(to) };
    private static async Task<string?> Code(HttpResponseMessage r) =>
        (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
    private static async Task<Booking> Hold(HttpClient c, Guid court, int from = 18, int to = 19)
    {
        var r = await c.PostAsJsonAsync("/bookings", Slot(court, from, to));
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        return (await r.Content.ReadFromJsonAsync<Booking>())!;
    }
    private Task Expire(Guid id) =>
        fx.Sql("update app.bookings set hold_expires_at = clock_timestamp() - interval '1 second' where id = $1", id);

    [Fact]
    public async Task Hai_ban_API_100_nguoi_cung_dat_mot_gio_chi_1_nguoi_duoc()
    {
        await using var second = fx.NewApi();
        var court = await fx.NewCourt();
        var clients = Enumerable.Range(0, 100).Select(i => fx.Client(api: i % 2 == 0 ? fx.Api : second)).ToList();
        var codes = (await Task.WhenAll(clients.Select(c => c.PostAsJsonAsync("/bookings", Slot(court))))).Select(r => r.StatusCode).ToList();
        Assert.Equal(1, codes.Count(c => c == HttpStatusCode.Created));
        Assert.Equal(99, codes.Count(c => c == HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task Dat_roi_xac_nhan_va_xem_lai()
    {
        var court = await fx.NewCourt();
        var me = fx.Client();
        var b = await Hold(me, court);
        Assert.Equal(("held", 120000), (b.Status, b.PriceVnd));
        for (var i = 0; i < 2; i++) // bấm hai lần
        {
            var r = await me.PostAsync($"/bookings/{b.Id}/confirm", null);
            Assert.Equal("confirmed", (await r.Content.ReadFromJsonAsync<Booking>())!.Status);
        }
        Assert.Equal(b.Id, Assert.Single((await me.GetFromJsonAsync<List<Booking>>("/bookings"))!).Id);
        Assert.Equal("slot_taken", await Code(await fx.Client().PostAsJsonAsync("/bookings", Slot(court))));
    }

    [Fact]
    public async Task Nguoi_khac_khong_xac_nhan_hay_huy_ho_duoc()
    {
        var b = await Hold(fx.Client(), await fx.NewCourt());
        var stranger = fx.Client();
        foreach (var action in new[] { "confirm", "cancel" })
            Assert.Equal(HttpStatusCode.NotFound, (await stranger.PostAsync($"/bookings/{b.Id}/{action}", null)).StatusCode);
        Assert.Empty((await stranger.GetFromJsonAsync<List<Booking>>("/bookings"))!);
        Assert.Equal("held", await fx.Scalar("select status::text from app.bookings where id = $1", b.Id));
    }

    [Fact]
    public async Task Het_5_phut_thi_mat_cho_va_nguoi_khac_dat_duoc()
    {
        var court = await fx.NewCourt();
        var me = fx.Client();
        var b = await Hold(me, court);
        await Expire(b.Id);
        Assert.Equal("hold_expired", await Code(await me.PostAsync($"/bookings/{b.Id}/confirm", null)));
        await Hold(fx.Client(), court);
    }

    [Fact]
    public async Task Huy_thi_nha_gio_nhung_khong_huy_duoc_khi_da_bat_dau()
    {
        var court = await fx.NewCourt();
        var me = fx.Client();
        var b = await Hold(me, court);
        Assert.Equal(HttpStatusCode.OK, (await me.PostAsync($"/bookings/{b.Id}/cancel", null)).StatusCode);
        var again = await Hold(me, court);
        await fx.Sql("update app.bookings set during = tstzrange(now() - interval '10 minutes', now() + interval '50 minutes') where id = $1", again.Id);
        Assert.Equal("already_started", await Code(await me.PostAsync($"/bookings/{again.Id}/cancel", null)));
    }

    [Fact]
    public async Task Mot_nguoi_chi_giu_duoc_2_cho_cung_luc()
    {
        var court = await fx.NewCourt();
        var me = fx.Client();
        var rs = await Task.WhenAll(Enumerable.Range(6, 10).Select(h => me.PostAsJsonAsync("/bookings", Slot(court, h, h + 1))));
        var held = rs.Where(r => r.StatusCode == HttpStatusCode.Created).ToList();
        Assert.Equal(2, held.Count);
        foreach (var r in rs.Except(held)) Assert.Equal((HttpStatusCode.Conflict, "too_many_holds"), (r.StatusCode, await Code(r)));

        // Xác nhận một chỗ thì được giữ thêm chỗ khác.
        var b = (await held[0].Content.ReadFromJsonAsync<Booking>())!;
        await me.PostAsync($"/bookings/{b.Id}/confirm", null);
        await Hold(me, court, 20, 21);
    }

    [Fact]
    public async Task Lich_cong_khai_dung_gio_ban_va_khong_lo_nguoi_dat()
    {
        var court = await fx.NewCourt();
        var user = Guid.NewGuid();
        await Hold(fx.Client(user), court, 18, 19);
        await Expire((await Hold(fx.Client(user), court, 20, 21)).Id);

        var json = await fx.Api.CreateClient().GetStringAsync($"/venues/{fx.VenueId}/schedule?date={Day:yyyy-MM-dd}");
        Assert.DoesNotContain(user.ToString(), json);
        var busy = JsonDocument.Parse(json).RootElement.GetProperty("busy").EnumerateArray()
            .Where(x => x.GetProperty("courtId").GetGuid() == court).ToList();
        Assert.Equal(At(18), Assert.Single(busy).GetProperty("start").GetDateTimeOffset()); // chỗ quá hạn không hiện
    }

    [Fact]
    public async Task Sai_luat_tra_422_va_san_la_tra_404()
    {
        var r = await fx.Client().PostAsJsonAsync("/bookings", Slot(await fx.NewCourt(), 21, 23));
        Assert.Equal((HttpStatusCode.UnprocessableEntity, "outside_opening_hours"), (r.StatusCode, await Code(r)));
        Assert.Equal(HttpStatusCode.NotFound, (await fx.Client().PostAsJsonAsync("/bookings", Slot(Guid.NewGuid()))).StatusCode);
    }

    [Fact]
    public async Task Token_sai_deu_bi_tu_choi()
    {
        var u = Guid.NewGuid();
        var forged = new ECDsaSecurityKey(ECDsa.Create(ECCurve.NamedCurves.nistP256)) { KeyId = "k1" };
        string[] bad =
        [
            ApiFixture.Token(u, key: forged),
            ApiFixture.Token(u, minutes: -10),
            ApiFixture.Token(u, issuer: "https://evil.supabase.co/auth/v1"),
            ApiFixture.Token(u, audience: "anon"),
            "khong-phai-token",
        ];
        foreach (var token in bad)
            Assert.Equal(HttpStatusCode.Unauthorized, (await fx.Client(token: token).GetAsync("/bookings")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await fx.Api.CreateClient().GetAsync("/bookings")).StatusCode);
    }

    [Theory]
    [InlineData("update app.courts set hourly_price_vnd = 0")]
    [InlineData("update app.bookings set price_vnd = 0")]
    [InlineData("delete from app.bookings")]
    [InlineData("drop table app.bookings")]
    public async Task Tai_khoan_database_cua_API_khong_co_quyen_thua(string sql)
    {
        await using var db = NpgsqlDataSource.Create(fx.ApiConnection);
        await using var cmd = db.CreateCommand(sql);
        var e = await Assert.ThrowsAsync<PostgresException>(() => cmd.ExecuteNonQueryAsync());
        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, e.SqlState);
    }
}
