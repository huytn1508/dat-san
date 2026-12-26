namespace DatSan.Api.Tests;

public class BookingRulesTests
{
    private static readonly TimeZoneInfo Vn = TimeZoneInfo.FindSystemTimeZoneById("Asia/Ho_Chi_Minh");
    private static readonly DateTimeOffset Now = DateTimeOffset.Parse("2030-01-01T10:00:00+07:00");

    [Theory]
    [InlineData("2030-01-02T18:00+07:00", "2030-01-02T19:00+07:00", null)]
    [InlineData("2030-01-02T05:00+07:00", "2030-01-02T06:00+07:00", null)]   // đúng giờ mở cửa
    [InlineData("2030-01-02T20:00+07:00", "2030-01-02T22:00+07:00", null)]   // đúng giờ đóng cửa
    [InlineData("2030-01-02T11:00Z", "2030-01-02T12:00Z", null)]             // 18h Việt Nam, gửi theo giờ UTC
    [InlineData("2030-01-02T18:00Z", "2030-01-02T19:00Z", "outside_opening_hours")] // 1h sáng Việt Nam
    [InlineData("2030-01-02T21:30+07:00", "2030-01-02T22:30+07:00", "outside_opening_hours")]
    [InlineData("2030-01-02T21:00+07:00", "2030-01-03T00:00+07:00", "outside_opening_hours")]
    [InlineData("2030-01-02T18:15+07:00", "2030-01-02T19:15+07:00", "not_on_half_hour")]
    [InlineData("2030-01-02T19:00+07:00", "2030-01-02T18:00+07:00", "invalid_range")]
    [InlineData("2030-01-02T10:00+07:00", "2030-01-02T14:30+07:00", "invalid_duration")]
    [InlineData("2030-01-01T09:00+07:00", "2030-01-01T11:00+07:00", "in_the_past")]
    [InlineData("2030-02-15T18:00+07:00", "2030-02-15T19:00+07:00", "too_far_ahead")]
    public void Kiem_tra_luat_dat_san(string start, string end, string? expected) =>
        Assert.Equal(expected, BookingRules.Check(DateTimeOffset.Parse(start), DateTimeOffset.Parse(end), Now,
            Vn, new TimeOnly(5, 0), new TimeOnly(22, 0)));
}
