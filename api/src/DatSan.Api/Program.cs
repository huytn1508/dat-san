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

app.MapGet("/venues", (BookingStore store, CancellationToken ct) => store.Venues(ct));

// Lịch công khai: chỉ cho biết giờ nào bận, không cho biết ai đặt.
app.MapGet("/venues/{id:guid}/schedule", async (Guid id, DateOnly date, BookingStore store, CancellationToken ct) =>
{
    if (await store.VenueById(id, ct) is not { } venue) return Error(404, "venue_not_found");
    var zone = TimeZoneInfo.FindSystemTimeZoneById(venue.Timezone);
    DateTimeOffset At(TimeOnly t) { var local = date.ToDateTime(t); return new(local, zone.GetUtcOffset(local)); }
    var courts = await store.Courts(id, ct);
    var busy = await store.BusySlots(id, At(venue.OpenTime), At(venue.CloseTime), ct);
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

app.Run();

// "code" để giao diện tự chọn câu thông báo, không phải dò theo câu chữ.
static IResult Error(int status, string code) =>
    Results.Problem(statusCode: status, extensions: new Dictionary<string, object?> { ["code"] = code });

public record HoldRequest(Guid CourtId, DateTimeOffset Start, DateTimeOffset End);
public partial class Program;
