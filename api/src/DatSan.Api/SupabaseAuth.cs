using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace DatSan.Api;

/// <summary>
/// Kiểm tra token đăng nhập do Supabase Auth cấp. API chỉ tải khoá CÔNG KHAI để kiểm chữ ký,
/// nên không giữ bí mật nào có thể dùng để giả mạo người dùng.
/// </summary>
public static class SupabaseAuth
{
    public const string HttpClientName = "supabase-jwks";

    public static void AddSupabaseAuth(this IServiceCollection services, string supabaseUrl)
    {
        var issuer = $"{supabaseUrl.TrimEnd('/')}/auth/v1";
        services.AddHttpClient(HttpClientName);
        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
        services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<IHttpClientFactory>((o, http) =>
            {
                o.MapInboundClaims = false; // giữ nguyên tên "sub"
                o.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidIssuer = issuer,
                    ValidAudience = "authenticated",
                    ValidAlgorithms = [SecurityAlgorithms.EcdsaSha256, SecurityAlgorithms.RsaSha256],
                    ClockSkew = TimeSpan.FromSeconds(30),
                };
                // Tự lưu tạm khoá và tải lại khi Supabase đổi khoá.
                o.ConfigurationManager = new ConfigurationManager<OpenIdConnectConfiguration>(
                    $"{issuer}/.well-known/jwks.json",
                    new JwksRetriever(),
                    new HttpDocumentRetriever(http.CreateClient(HttpClientName)) { RequireHttps = issuer.StartsWith("https:") });
            });
        services.AddAuthorizationBuilder().AddPolicy("user", p => p
            .RequireAuthenticatedUser()
            .RequireAssertion(c => Guid.TryParse(c.User.FindFirstValue("sub"), out _)));
    }

    public static Guid UserId(this ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue("sub")!);

    private sealed class JwksRetriever : IConfigurationRetriever<OpenIdConnectConfiguration>
    {
        public async Task<OpenIdConnectConfiguration> GetConfigurationAsync(string address, IDocumentRetriever retriever, CancellationToken cancel)
        {
            var config = new OpenIdConnectConfiguration();
            foreach (var key in new JsonWebKeySet(await retriever.GetDocumentAsync(address, cancel)).GetSigningKeys())
                config.SigningKeys.Add(key);
            return config;
        }
    }
}
