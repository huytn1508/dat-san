using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace DatSan.Api.Tests;

[Collection("api")]
public class OwnerApiTests(ApiFixture fx)
{
    private static readonly DateOnly Day = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(7));
    private static DateTimeOffset At(int hour) => new(Day.ToDateTime(new TimeOnly(hour, 0)), TimeSpan.FromHours(7));
    private static async Task<string?> Code(HttpResponseMessage r) =>
        (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    private async Task<(HttpClient Owner, Guid Venue, Guid Court)> NewOwner()
    {
        var c = fx.Client();
        Assert.Equal("no_venue", await Code(await c.GetAsync("/owner/venue")));
        var r = await c.PostAsJsonAsync("/owner/venue", new { name = " Sân nhà ", openTime = "06:00", closeTime = "21:00" });
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        var v = await c.GetFromJsonAsync<JsonElement>("/owner/venue");
        Assert.Equal("Sân nhà", v.GetProperty("venue").GetProperty("name").GetString());
        return (c, v.GetProperty("venue").GetProperty("id").GetGuid(), v.GetProperty("courts")[0].GetProperty("id").GetGuid());
    }

    private static object Closure(Guid court, int from, int to) => new { courtId = court, start = At(from), end = At(to), note = "Sửa đèn" };

    [Fact]
    public async Task Mo_san_chi_mot_lan_va_khong_hien_o_trang_chu()
    {
        var (owner, venue, _) = await NewOwner();
        Assert.Equal("already_has_venue", await Code(await owner.PostAsJsonAsync("/owner/venue", new { name = "Sân hai", openTime = "06:00", closeTime = "21:00" })));
        Assert.DoesNotContain(venue.ToString(), await owner.GetStringAsync("/venues"));
        Assert.Equal(HttpStatusCode.OK, (await fx.Api.CreateClient().GetAsync($"/venues/{venue}")).StatusCode); // có link thì vẫn mở được
    }

    [Fact]
    public async Task Khoa_gio_thi_khach_khong_dat_duoc_mo_lai_thi_duoc()
    {
        var (owner, venue, court) = await NewOwner();
        var closed = await owner.PostAsJsonAsync("/owner/closures", Closure(court, 6, 20));
        Assert.Equal(HttpStatusCode.Created, closed.StatusCode);
        var slot = new { courtId = court, start = At(18), end = At(19) };
        Assert.Equal("slot_taken", await Code(await fx.Client().PostAsJsonAsync("/bookings", slot)));

        var schedule = await fx.Api.CreateClient().GetFromJsonAsync<JsonElement>($"/venues/{venue}/schedule?date={Day:yyyy-MM-dd}");
        Assert.True(schedule.GetProperty("busy")[0].GetProperty("closed").GetBoolean());
        Assert.DoesNotContain("Sửa đèn", schedule.ToString());                                     // ghi chú chỉ chủ sân thấy
        Assert.Empty((await owner.GetFromJsonAsync<List<Booking>>("/bookings"))!);                  // không lẫn vào "Đơn của tôi"

        var id = (await closed.Content.ReadFromJsonAsync<OwnerBooking>())!.Id;
        Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync($"/owner/bookings/{id}/cancel", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await fx.Client().PostAsJsonAsync("/bookings", slot)).StatusCode);
        Assert.Equal("slot_in_use", await Code(await owner.PostAsJsonAsync("/owner/closures", Closure(court, 17, 20))));
    }

    [Fact]
    public async Task Chu_san_huy_don_thi_khach_duoc_biet()
    {
        var (owner, _, court) = await NewOwner();
        var guest = fx.Client();
        var b = (await (await guest.PostAsJsonAsync("/bookings", new { courtId = court, start = At(18), end = At(19) })).Content.ReadFromJsonAsync<Booking>())!;
        await guest.PostAsync($"/bookings/{b.Id}/confirm", null);
        var day = (await owner.GetFromJsonAsync<List<OwnerBooking>>($"/owner/day?date={Day:yyyy-MM-dd}"))!;
        Assert.Equal((b.Id, "booking", 100000), (Assert.Single(day).Id, day[0].Kind, day[0].PriceVnd));
        await owner.PostAsync($"/owner/bookings/{b.Id}/cancel", null);
        var seen = Assert.Single((await guest.GetFromJsonAsync<List<Booking>>("/bookings"))!);
        Assert.Equal(("cancelled", true), (seen.Status, seen.CancelledByVenue));
    }

    [Fact]
    public async Task Chu_san_khac_khong_dung_vao_duoc()
    {
        var (_, _, court) = await NewOwner();
        var (other, _, _) = await NewOwner();
        var b = (await (await fx.Client().PostAsJsonAsync("/bookings", new { courtId = court, start = At(18), end = At(19) })).Content.ReadFromJsonAsync<Booking>())!;
        foreach (var who in new[] { other, fx.Client() }) // chủ sân khác, và khách không có sân
        {
            Assert.Equal(HttpStatusCode.NotFound, (await who.PostAsJsonAsync("/owner/closures", Closure(court, 10, 11))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await who.PostAsync($"/owner/bookings/{b.Id}/cancel", null)).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await who.PutAsJsonAsync($"/owner/courts/{court}/price", new { hourlyPriceVnd = 1000 })).StatusCode);
        }
        Assert.Empty((await other.GetFromJsonAsync<List<OwnerBooking>>($"/owner/day?date={Day:yyyy-MM-dd}"))!);
        Assert.Equal(HttpStatusCode.Unauthorized, (await fx.Api.CreateClient().GetAsync("/owner/venue")).StatusCode);
    }

    [Fact]
    public async Task Doi_gia_co_kiem_tra()
    {
        var (owner, venue, court) = await NewOwner();
        foreach (var bad in new[] { -1000, 500, 20_000_000 })
            Assert.Equal("invalid_price", await Code(await owner.PutAsJsonAsync($"/owner/courts/{court}/price", new { hourlyPriceVnd = bad })));
        Assert.Equal(HttpStatusCode.OK, (await owner.PutAsJsonAsync($"/owner/courts/{court}/price", new { hourlyPriceVnd = 80000 })).StatusCode);
        Assert.Contains("80000", await owner.GetStringAsync($"/venues/{venue}/schedule?date={Day:yyyy-MM-dd}"));
    }
}
