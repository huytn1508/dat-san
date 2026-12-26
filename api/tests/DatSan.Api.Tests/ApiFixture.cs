using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace DatSan.Api.Tests;

/// <summary>Các nhóm test API dùng chung một database, nên chạy lần lượt.</summary>
[CollectionDefinition("api")]
public class ApiCollection : ICollectionFixture<ApiFixture>;

/// <summary>Tạo database test mới tinh, chạy migration thật, rồi bật API nối vào bằng tài khoản ít quyền.</summary>
public class ApiFixture : IAsyncLifetime
{
    private const string TestDb = "datsan_api_test"; // luôn xoá đúng database này, không đụng cái khác
    public const string Issuer = "https://test.supabase.co/auth/v1";
    private static readonly ECDsaSecurityKey Key = new(ECDsa.Create(ECCurve.NamedCurves.nistP256)) { KeyId = "k1" };

    public NpgsqlDataSource Admin { get; private set; } = null!;
    public string ApiConnection { get; private set; } = "";
    public WebApplicationFactory<Program> Api { get; private set; } = null!;
    public Guid VenueId { get; private set; }

    public async Task InitializeAsync()
    {
        var server = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_PG")
            ?? "Host=127.0.0.1;Port=54329;Username=postgres;Password=postgres") { Database = "postgres" };
        await using (var root = NpgsqlDataSource.Create(server))
        {
            await using (var drop = root.CreateCommand($"drop database if exists {TestDb} with (force)")) await drop.ExecuteNonQueryAsync();
            await using (var create = root.CreateCommand($"create database {TestDb}")) await create.ExecuteNonQueryAsync();
        }
        server.Database = TestDb;
        Admin = NpgsqlDataSource.Create(server);

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (!Directory.Exists(Path.Combine(dir.FullName, "supabase"))) dir = dir.Parent!;
        foreach (var f in Directory.GetFiles(Path.Combine(dir.FullName, "supabase", "migrations"), "*.sql").Order())
            await Sql(await File.ReadAllTextAsync(f));
        // Mật khẩu áp dụng cho cả máy chủ Postgres, nên dùng chung với README để test không làm hỏng API đang chạy thử.
        await Sql("alter role datsan_api login password 'dev-only'");

        VenueId = (Guid)(await Scalar("insert into app.venues(owner_id, name) values (gen_random_uuid(), 'Sân thử') returning id"))!;
        ApiConnection = new NpgsqlConnectionStringBuilder(server.ConnectionString)
            { Username = "datsan_api", Password = "dev-only", MaxPoolSize = 20 }.ConnectionString;
        Api = NewApi();
    }

    /// <summary>Mỗi lần gọi là một bản API riêng, như khi chạy nhiều máy chủ.</summary>
    public WebApplicationFactory<Program> NewApi() => new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
    {
        b.UseSetting("ConnectionStrings:Db", ApiConnection);
        b.UseSetting("Supabase:Url", "https://test.supabase.co");
        b.ConfigureServices(s => s.AddHttpClient(SupabaseAuth.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => new FakeJwks()));
    });

    /// <summary>Mỗi test dùng một sân riêng để không ảnh hưởng nhau.</summary>
    public async Task<Guid> NewCourt() => (Guid)(await Scalar(
        "insert into app.courts(venue_id, name, hourly_price_vnd) values ($1, gen_random_uuid()::text, 120000) returning id", VenueId))!;

    public async Task Sql(string sql, params object[] args) => await Scalar(sql, args);
    public async Task<object?> Scalar(string sql, params object[] args)
    {
        await using var cmd = Admin.CreateCommand(sql);
        foreach (var a in args) cmd.Parameters.Add(new NpgsqlParameter { Value = a });
        return await cmd.ExecuteScalarAsync();
    }

    public HttpClient Client(Guid? user = null, string? token = null, WebApplicationFactory<Program>? api = null)
    {
        var c = (api ?? Api).CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token ?? Token(user ?? Guid.NewGuid()));
        return c;
    }

    public static string Token(Guid user, string issuer = Issuer, string audience = "authenticated", int minutes = 5, SecurityKey? key = null) =>
        new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = issuer, Audience = audience,
            Subject = new ClaimsIdentity([new Claim("sub", user.ToString())]),
            NotBefore = DateTime.UtcNow.AddHours(-1), IssuedAt = DateTime.UtcNow.AddHours(-1), Expires = DateTime.UtcNow.AddMinutes(minutes),
            SigningCredentials = new SigningCredentials(key ?? Key, SecurityAlgorithms.EcdsaSha256),
        });

    public async Task DisposeAsync()
    {
        if (Api is not null) await Api.DisposeAsync();
        if (Admin is not null) await Admin.DisposeAsync();
    }

    private sealed class FakeJwks : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            Assert.Equal($"{Issuer}/.well-known/jwks.json", req.RequestUri!.ToString());
            var p = Key.ECDsa.ExportParameters(false);
            var json = $$"""{"keys":[{"kty":"EC","crv":"P-256","alg":"ES256","use":"sig","kid":"k1","x":"{{Base64UrlEncoder.Encode(p.Q.X)}}","y":"{{Base64UrlEncoder.Encode(p.Q.Y)}}"}]}""";
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(json) });
        }
    }
}
