using System.Security.Claims;
using DatSan.Api;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
string Required(string key) => builder.Configuration[key] is { Length: > 0 } v
    ? v : throw new InvalidOperationException($"Thiếu cấu hình '{key}'. Xem mục Chạy API trong README.");

// Nơi chạy container (Vercel, Render...) báo cổng qua biến PORT.
if (builder.Configuration["PORT"] is { Length: > 0 } port) builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

builder.Services.AddNpgsqlDataSource(Required("ConnectionStrings:Db"));
builder.Services.AddSingleton<BookingStore>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSupabaseAuth(Required("Supabase:Url"));
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [])
    .AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
app.UseExceptionHandler(); // lỗi bất ngờ trả 500 chung chung, không lộ chi tiết bên trong
app.UseStatusCodePages();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
if (app.Environment.IsDevelopment()) app.MapOpenApi();

app.MapGet("/health", async (BookingStore store, CancellationToken ct) =>
{
    await store.Ping(ct);
    return Results.Ok(new { status = "ok" });
});

app.MapGet("/venues/{id:guid}", async (Guid id, BookingStore store, CancellationToken ct) =>
    await store.VenueById(id, ct) is { } v ? Results.Ok(v) : Error(404, "venue_not_found"));

app.MapGet("/venues", (BookingStore store, CancellationToken ct) => store.Venues(ct));

// Lịch công khai: chỉ cho biết giờ nào bận, không cho biết ai đặt.
app.MapGet("/venues/{id:guid}/schedule", async (Guid id, DateOnly date, BookingStore store, CancellationToken ct) =>
{
    if (await store.VenueById(id, ct) is not { } venue) return Error(404, "venue_not_found");
    var (from, to) = OpeningTimes(venue, date);
    var courts = await store.Courts(id, ct);
    var busy = await store.BusySlots(id, from, to, ct);
    return Results.Ok(new { venue, date, courts, busy });
});

var bookings = app.MapGroup("/bookings").RequireAuthorization("user");

bookings.MapGet("/", (ClaimsPrincipal user, BookingStore store, CancellationToken ct) => store.BookingsOf(user.UserId(), ct));

bookings.MapPost("/", async (HoldRequest req, ClaimsPrincipal user, BookingStore store, TimeProvider clock, CancellationToken ct) =>
{
    if (await store.VenueOfCourt(req.CourtId, ct) is not { } venue) return Error(404, "court_not_found");
    var zone = TimeZoneInfo.FindSystemTimeZoneById(venue.Timezone);
    if (BookingRules.Check(req.Start, req.End, clock.GetUtcNow(), zone, venue.OpenTime, venue.CloseTime) is { } broken)
        return Error(422, broken);

    // Cố ý KHÔNG kiểm tra "còn trống không" ở đây: chỉ database mới trả lời đúng khi nhiều người cùng đặt.
    try
    {
        return await store.Hold(req.CourtId, user.UserId(), req.Start, req.End, ct) is { } b
            ? Results.Created($"/bookings/{b.Id}", b)
            : Error(409, "slot_taken");
    }
    catch (PostgresException e) when (e.SqlState == "DS001") // mã do hàm hold_slot tự đặt
    {
        return Error(409, "too_many_holds");
    }
});

bookings.MapPost("/{id:guid}/confirm", async (Guid id, ClaimsPrincipal user, BookingStore store, CancellationToken ct) =>
{
    if (await store.Confirm(id, user.UserId(), ct) is { } done) return Results.Ok(done);
    // Đơn của người khác cũng trả 404, để không lộ là đơn đó có tồn tại.
    return await store.BookingOf(id, user.UserId(), ct) switch
    {
        null => Error(404, "booking_not_found"),
        { Status: "confirmed" } b => Results.Ok(b), // bấm hai lần vẫn an toàn
        { Status: "cancelled" } => Error(409, "booking_cancelled"),
        _ => Error(409, "hold_expired"),
    };
});

bookings.MapPost("/{id:guid}/cancel", async (Guid id, ClaimsPrincipal user, BookingStore store, TimeProvider clock, CancellationToken ct) =>
{
    if (await store.BookingOf(id, user.UserId(), ct) is not { } b) return Error(404, "booking_not_found");
    if (b.Status is "cancelled" or "expired") return Results.Ok(b);
    if (b.Start <= clock.GetUtcNow()) return Error(409, "already_started");
    return Results.Ok(await store.Cancel(id, user.UserId(), ct) ?? await store.BookingOf(id, user.UserId(), ct));
});

// ----- Chủ sân -----
// Không có "vai trò chủ sân" trong token: ai sở hữu sân nào do database quyết định ở từng yêu cầu,
// nên không thể tự nhận quyền, và mất quyền là mất ngay.
var owner = app.MapGroup("/owner").RequireAuthorization("user");

owner.MapGet("/venue", async (ClaimsPrincipal user, BookingStore store, CancellationToken ct) =>
    await store.VenueOwnedBy(user.UserId(), ct) is { } v
        ? Results.Ok(new { venue = v, courts = await store.Courts(v.Id, ct) })
        : Error(404, "no_venue"));

owner.MapPost("/venue", async (NewVenue req, ClaimsPrincipal user, BookingStore store, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(req.Name) || req.Name.Trim().Length > 60) return Error(422, "invalid_name");
    if (req.OpenTime >= req.CloseTime || req.OpenTime.Minute % 30 != 0 || req.CloseTime.Minute % 30 != 0) return Error(422, "invalid_range");
    try { await store.CreateVenue(user.UserId(), req.Name, req.OpenTime, req.CloseTime, ct); }
    catch (PostgresException e) when (e.SqlState == "DS002") { return Error(409, "already_has_venue"); }
    return Results.Created("/owner/venue", await store.VenueOwnedBy(user.UserId(), ct));
});

owner.MapGet("/day", async (DateOnly date, ClaimsPrincipal user, BookingStore store, CancellationToken ct) =>
{
    if (await store.VenueOwnedBy(user.UserId(), ct) is not { } venue) return Error(404, "no_venue");
    var (from, to) = OpeningTimes(venue, date);
    return Results.Ok(await store.OwnerDay(user.UserId(), from, to, ct));
});

owner.MapPost("/closures", async (Closure req, ClaimsPrincipal user, BookingStore store, TimeProvider clock, CancellationToken ct) =>
{
    if (await store.VenueOwnedBy(user.UserId(), ct) is not { } venue) return Error(404, "no_venue");
    if (req.Note?.Length > 100) return Error(422, "note_too_long");
    var zone = TimeZoneInfo.FindSystemTimeZoneById(venue.Timezone);
    if (BookingRules.CheckClosure(req.Start, req.End, clock.GetUtcNow(), zone, venue.OpenTime, venue.CloseTime) is { } broken)
        return Error(422, broken);
    try
    {
        return await store.CloseCourt(req.CourtId, user.UserId(), req.Start, req.End, req.Note ?? "", ct) is { } b
            ? Results.Created($"/owner/bookings/{b.Id}", b) : Error(409, "slot_in_use");
    }
    catch (PostgresException e) when (e.SqlState == "P0002") { return Error(404, "court_not_found"); }
});

owner.MapPost("/bookings/{id:guid}/cancel", async (Guid id, ClaimsPrincipal user, BookingStore store, CancellationToken ct) =>
    await store.OwnerCancel(id, user.UserId(), ct) ? Results.Ok(new { id }) : Error(404, "booking_not_found"));

owner.MapPut("/courts/{id:guid}/price", async (Guid id, NewPrice req, ClaimsPrincipal user, BookingStore store, CancellationToken ct) =>
{
    if (req.HourlyPriceVnd is < 0 or > 10_000_000 || req.HourlyPriceVnd % 1000 != 0) return Error(422, "invalid_price");
    return await store.SetPrice(id, user.UserId(), req.HourlyPriceVnd, ct) ? Results.Ok(req) : Error(404, "court_not_found");
});

app.Run();

static (DateTimeOffset From, DateTimeOffset To) OpeningTimes(Venue venue, DateOnly date)
{
    var zone = TimeZoneInfo.FindSystemTimeZoneById(venue.Timezone);
    DateTimeOffset At(TimeOnly t) { var local = date.ToDateTime(t); return new(local, zone.GetUtcOffset(local)); }
    return (At(venue.OpenTime), At(venue.CloseTime));
}

// "code" để giao diện tự chọn câu thông báo, không phải dò theo câu chữ.
static IResult Error(int status, string code) =>
    Results.Problem(statusCode: status, extensions: new Dictionary<string, object?> { ["code"] = code });

public record HoldRequest(Guid CourtId, DateTimeOffset Start, DateTimeOffset End);
public record NewVenue(string Name, TimeOnly OpenTime, TimeOnly CloseTime);
public record Closure(Guid CourtId, DateTimeOffset Start, DateTimeOffset End, string? Note);
public record NewPrice(int HourlyPriceVnd);
public partial class Program;
