using Npgsql;

namespace DatSan.Api;

public record Venue(Guid Id, string Name, string Timezone, TimeOnly OpenTime, TimeOnly CloseTime);
public record Court(Guid Id, string Name, int HourlyPriceVnd);
public record Busy(Guid CourtId, DateTimeOffset Start, DateTimeOffset End, DateTimeOffset? HeldUntil, bool Closed);
public record Booking(Guid Id, Guid CourtId, string CourtName, string VenueName, string Timezone, DateTimeOffset Start, DateTimeOffset End,
    string Status, DateTimeOffset? HoldExpiresAt, int PriceVnd, bool CancelledByVenue);
public record OwnerBooking(Guid Id, Guid CourtId, DateTimeOffset Start, DateTimeOffset End, string Status, string Kind, string? Note, int PriceVnd);

/// <summary>Nơi duy nhất chứa SQL. Mọi giá trị đều đi qua tham số ($1, $2...), không nối chuỗi.</summary>
public class BookingStore(NpgsqlDataSource db)
{
    private const string BookingColumns =
        "b.id, b.court_id, c.name, v.name, v.timezone, lower(b.during), upper(b.during), b.status::text, b.hold_expires_at, b.price_vnd, b.cancelled_by_venue";
    private const string WithCourt = "b join app.courts c on c.id = b.court_id join app.venues v on v.id = c.venue_id";

    public Task<List<Venue>> Venues(CancellationToken ct) =>
        Query("select id, name, timezone, open_time, close_time from app.venues where listed order by name", ReadVenue, ct);

    public async Task<Venue?> VenueById(Guid id, CancellationToken ct) =>
        (await Query("select id, name, timezone, open_time, close_time from app.venues where id = $1", ReadVenue, ct, id))
        .SingleOrDefault();

    public async Task<Venue?> VenueOfCourt(Guid courtId, CancellationToken ct) =>
        (await Query("""
            select v.id, v.name, v.timezone, v.open_time, v.close_time
            from app.venues v join app.courts c on c.venue_id = v.id
            where c.id = $1 and c.is_active
            """, ReadVenue, ct, courtId)).SingleOrDefault();

    public Task<List<Court>> Courts(Guid venueId, CancellationToken ct) =>
        Query("select id, name, hourly_price_vnd from app.courts where venue_id = $1 and is_active order by name",
            r => new Court(r.GetGuid(0), r.GetString(1), r.GetInt32(2)), ct, venueId);

    // Chỗ giữ quá hạn vẫn mang trạng thái 'held' trong bảng, nên phải lọc theo giờ hiện tại.
    public Task<List<Busy>> BusySlots(Guid venueId, DateTimeOffset from, DateTimeOffset to, CancellationToken ct) =>
        Query("""
            select b.court_id, lower(b.during), upper(b.during), b.hold_expires_at, b.kind = 'maintenance'
            from app.bookings b join app.courts c on c.id = b.court_id
            where c.venue_id = $1 and b.during && tstzrange($2, $3)
              and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > clock_timestamp()))
            order by lower(b.during)
            """,
            r => new Busy(r.GetGuid(0), Time(r, 1), Time(r, 2), r.IsDBNull(3) ? null : Time(r, 3), r.GetBoolean(4)),
            ct, venueId, from.ToUniversalTime(), to.ToUniversalTime());

    /// <returns>null nếu giờ đó đã có người.</returns>
    public async Task<Booking?> Hold(Guid courtId, Guid userId, DateTimeOffset start, DateTimeOffset end, CancellationToken ct) =>
        (await Query($"select {BookingColumns} from app.hold_slot($1, $2, $3, $4) {WithCourt}",
            ReadBooking, ct, courtId, userId, start.ToUniversalTime(), end.ToUniversalTime())).SingleOrDefault();

    public async Task<Booking?> Confirm(Guid id, Guid userId, CancellationToken ct) =>
        (await Query($"select {BookingColumns} from app.confirm_booking($1, $2) {WithCourt}", ReadBooking, ct, id, userId)).SingleOrDefault();

    public async Task<Booking?> Cancel(Guid id, Guid userId, CancellationToken ct) =>
        (await Query($"select {BookingColumns} from app.cancel_booking($1, $2) {WithCourt}", ReadBooking, ct, id, userId)).SingleOrDefault();

    public async Task<Booking?> BookingOf(Guid id, Guid userId, CancellationToken ct) =>
        (await Query($"select {BookingColumns} from app.bookings {WithCourt} where b.id = $1 and b.user_id = $2", ReadBooking, ct, id, userId))
        .SingleOrDefault();

    public Task<List<Booking>> BookingsOf(Guid userId, CancellationToken ct) =>
        Query($"select {BookingColumns} from app.bookings {WithCourt} where b.user_id = $1 and b.kind = 'booking' order by b.created_at desc limit 100",
            ReadBooking, ct, userId);

    // ----- Chủ sân. Hàm nào cũng nhận ownerId, và database tự kiểm tra đúng chủ. -----

    public async Task<Venue?> VenueOwnedBy(Guid ownerId, CancellationToken ct) =>
        (await Query("select id, name, timezone, open_time, close_time from app.venues where owner_id = $1", ReadVenue, ct, ownerId))
        .SingleOrDefault();

    public Task CreateVenue(Guid ownerId, string name, TimeOnly open, TimeOnly close, CancellationToken ct) =>
        Query("select app.create_venue($1, $2, $3, $4)", r => r.GetGuid(0), ct, ownerId, name, open, close);

    public Task<List<OwnerBooking>> OwnerDay(Guid ownerId, DateTimeOffset from, DateTimeOffset to, CancellationToken ct) =>
        Query($"""
            select {OwnerColumns} from app.bookings b
            join app.courts c on c.id = b.court_id join app.venues v on v.id = c.venue_id
            where v.owner_id = $1 and b.during && tstzrange($2, $3)
              and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > clock_timestamp()))
            order by lower(b.during)
            """, ReadOwnerBooking, ct, ownerId, from.ToUniversalTime(), to.ToUniversalTime());

    /// <returns>null nếu giờ đó đang có đơn hoặc có người giữ.</returns>
    public async Task<OwnerBooking?> CloseCourt(Guid courtId, Guid ownerId, DateTimeOffset start, DateTimeOffset end, string note, CancellationToken ct) =>
        (await Query($"select {OwnerColumns} from app.close_court($1, $2, $3, $4, $5) b",
            ReadOwnerBooking, ct, courtId, ownerId, start.ToUniversalTime(), end.ToUniversalTime(), note)).SingleOrDefault();

    public async Task<bool> OwnerCancel(Guid bookingId, Guid ownerId, CancellationToken ct) =>
        (await Query("select id from app.owner_cancel($1, $2)", r => r.GetGuid(0), ct, bookingId, ownerId)).Count == 1;

    public async Task<bool> SetPrice(Guid courtId, Guid ownerId, int price, CancellationToken ct) =>
        (await Query("select id from app.set_court_price($1, $2, $3)", r => r.GetGuid(0), ct, courtId, ownerId, price)).Count == 1;

    private const string OwnerColumns =
        "b.id, b.court_id, lower(b.during), upper(b.during), b.status::text, b.kind, b.note, b.price_vnd";
    private static OwnerBooking ReadOwnerBooking(NpgsqlDataReader r) =>
        new(r.GetGuid(0), r.GetGuid(1), Time(r, 2), Time(r, 3), r.GetString(4), r.GetString(5), r.IsDBNull(6) ? null : r.GetString(6), r.GetInt32(7));

    public async Task Ping(CancellationToken ct) => await Query("select 1", r => r.GetInt32(0), ct);

    private async Task<List<T>> Query<T>(string sql, Func<NpgsqlDataReader, T> read, CancellationToken ct, params object[] args)
    {
        await using var cmd = db.CreateCommand(sql);
        foreach (var arg in args) cmd.Parameters.Add(new NpgsqlParameter { Value = arg });
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        var rows = new List<T>();
        while (await reader.ReadAsync(ct)) rows.Add(read(reader));
        return rows;
    }

    private static Venue ReadVenue(NpgsqlDataReader r) =>
        new(r.GetGuid(0), r.GetString(1), r.GetString(2), r.GetFieldValue<TimeOnly>(3), r.GetFieldValue<TimeOnly>(4));

    private static Booking ReadBooking(NpgsqlDataReader r) =>
        new(r.GetGuid(0), r.GetGuid(1), r.GetString(2), r.GetString(3), r.GetString(4), Time(r, 5), Time(r, 6),
            r.GetString(7), r.IsDBNull(8) ? null : Time(r, 8), r.GetInt32(9), r.GetBoolean(10));

    private static DateTimeOffset Time(NpgsqlDataReader r, int i) => r.GetFieldValue<DateTimeOffset>(i);
}
