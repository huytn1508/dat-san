namespace DatSan.Api;

/// <summary>Luật đặt sân. Hàm thuần: không đụng database hay đồng hồ hệ thống, nên test rất dễ.</summary>
public static class BookingRules
{
    public const int MaxDaysAhead = 30;
    private static readonly TimeSpan Slot = TimeSpan.FromMinutes(30);

    /// <returns>Mã lỗi, hoặc null nếu hợp lệ.</returns>
    public static string? Check(
        DateTimeOffset start, DateTimeOffset end, DateTimeOffset now,
        TimeZoneInfo zone, TimeOnly open, TimeOnly close)
    {
        if (end <= start) return "invalid_range";
        if (end - start < Slot || end - start > TimeSpan.FromHours(4)) return "invalid_duration";
        if (start <= now) return "in_the_past";
        if (start > now.AddDays(MaxDaysAhead)) return "too_far_ahead";
        return CheckOpeningHours(start, end, zone, open, close);
    }

    /// <summary>Khoá giờ bảo trì: dài bao nhiêu cũng được trong một ngày, và được khoá giờ đang diễn ra.</summary>
    public static string? CheckClosure(
        DateTimeOffset start, DateTimeOffset end, DateTimeOffset now,
        TimeZoneInfo zone, TimeOnly open, TimeOnly close)
    {
        if (end - start < Slot) return "invalid_range";
        if (end <= now) return "in_the_past";
        return CheckOpeningHours(start, end, zone, open, close);
    }

    private static string? CheckOpeningHours(DateTimeOffset start, DateTimeOffset end, TimeZoneInfo zone, TimeOnly open, TimeOnly close)
    {
        // Giờ mở cửa tính theo giờ của sân, không theo múi giờ của máy chủ hay của khách.
        var localStart = TimeZoneInfo.ConvertTime(start, zone).DateTime;
        var localEnd = TimeZoneInfo.ConvertTime(end, zone).DateTime;
        if (localStart.TimeOfDay.Ticks % Slot.Ticks != 0 || localEnd.TimeOfDay.Ticks % Slot.Ticks != 0)
            return "not_on_half_hour";
        if (localStart.Date != localEnd.Date
            || TimeOnly.FromDateTime(localStart) < open || TimeOnly.FromDateTime(localEnd) > close)
            return "outside_opening_hours";
        return null;
    }
}
