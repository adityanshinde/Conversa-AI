using Npgsql;

namespace Conversa.Api.Configuration;

public sealed record ResolvedDatabase(
    string ConnectionString,
    string? AdminConnectionString,
    string DatabaseName,
    bool IsRemote)
{
    public string SafeTarget
    {
        get
        {
            var builder = new NpgsqlConnectionStringBuilder(ConnectionString);
            return $"{builder.Host}:{builder.Port}/{builder.Database}";
        }
    }
}

/// <summary>
/// Resolves the database target in this order:
/// 1. CONVERSA_DATABASE (full Npgsql connection string, used by automated tests)
/// 2. CONVERSA_DATABASE_URL (URL, used by end-to-end runs)
/// 3. DATABASE_URL (the Neon URL from the parent .env)
/// 4. ConnectionStrings:Default (local PostgreSQL fallback for offline demos)
///
/// Neon URLs always target a dedicated demo database (conversa_dev by default) so the demo
/// never shares tables with the parent application in neondb.
/// </summary>
public static class DatabaseConnection
{
    public const string LocalFallback =
        "Host=127.0.0.1;Port=55432;Database=conversa_dev;Username=conversa;Password=;Include Error Detail=true";

    public static ResolvedDatabase Resolve(string? configuredConnectionString)
    {
        var fullConnectionString = Environment.GetEnvironmentVariable("CONVERSA_DATABASE");
        if (!string.IsNullOrWhiteSpace(fullConnectionString))
        {
            var parsed = new NpgsqlConnectionStringBuilder(fullConnectionString);
            return new ResolvedDatabase(fullConnectionString, null, parsed.Database ?? "conversa_dev", false);
        }

        var explicitUrl = Environment.GetEnvironmentVariable("CONVERSA_DATABASE_URL");
        if (!string.IsNullOrWhiteSpace(explicitUrl))
        {
            return FromUrl(explicitUrl, Environment.GetEnvironmentVariable("CONVERSA_DB_NAME") ?? "conversa_dev");
        }

        var databaseUrl = Environment.GetEnvironmentVariable("DATABASE_URL");
        if (!string.IsNullOrWhiteSpace(databaseUrl))
        {
            if (databaseUrl.Contains("-pooler.", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(
                    "DATABASE_URL points at the Neon pooler. Use the direct URL in DATABASE_URL or set CONVERSA_DATABASE_URL.");
            }

            return FromUrl(databaseUrl, Environment.GetEnvironmentVariable("CONVERSA_DB_NAME") ?? "conversa_dev");
        }

        var connectionString = string.IsNullOrWhiteSpace(configuredConnectionString)
            ? LocalFallback
            : configuredConnectionString;

        var builder = new NpgsqlConnectionStringBuilder(connectionString);
        return new ResolvedDatabase(connectionString, null, builder.Database ?? "conversa_dev", false);
    }

    public static ResolvedDatabase FromUrl(string url, string? databaseName)
    {
        if (!url.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase)
            && !url.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("The database URL must start with postgres:// or postgresql://.");
        }

        var uri = new Uri(url);
        var credentials = uri.UserInfo.Split(':', 2);
        var serverDatabase = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/'));
        var targetDatabase = string.IsNullOrWhiteSpace(databaseName) ? serverDatabase : databaseName;
        var isRemote = uri.Host.Contains("neon.tech", StringComparison.OrdinalIgnoreCase);

        var query = System.Web.HttpUtility.ParseQueryString(uri.Query);
        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.Port > 0 ? uri.Port : 5432,
            Username = Uri.UnescapeDataString(credentials[0]),
            Password = credentials.Length > 1 ? Uri.UnescapeDataString(credentials[1]) : string.Empty,
            Database = targetDatabase,
            ApplicationName = "Conversa AI",
            Pooling = true,
            MaxPoolSize = 20,
            Timeout = 20,
            CommandTimeout = 60
        };

        if (isRemote)
        {
            // Neon presents a valid certificate for the endpoint host.
            builder.SslMode = SslMode.VerifyFull;
        }
        else
        {
            var sslMode = query["sslmode"];
            builder.SslMode = string.IsNullOrWhiteSpace(sslMode)
                ? SslMode.Prefer
                : sslMode.ToLowerInvariant() switch
                {
                    "disable" => SslMode.Disable,
                    "allow" => SslMode.Allow,
                    "prefer" => SslMode.Prefer,
                    "require" => SslMode.Require,
                    "verify-ca" => SslMode.VerifyCA,
                    "verify-full" => SslMode.VerifyFull,
                    _ => SslMode.Prefer
                };
        }

        var channelBinding = query["channel_binding"] ?? query["channelbinding"];
        if (!string.IsNullOrWhiteSpace(channelBinding))
        {
            builder.ChannelBinding = channelBinding.ToLowerInvariant() switch
            {
                "disable" => ChannelBinding.Disable,
                "prefer" => ChannelBinding.Prefer,
                "require" => ChannelBinding.Require,
                _ => ChannelBinding.Prefer
            };
        }

        var adminBuilder = new NpgsqlConnectionStringBuilder(builder.ConnectionString)
        {
            Database = serverDatabase,
            Pooling = false
        };

        return new ResolvedDatabase(
            builder.ConnectionString,
            targetDatabase == serverDatabase ? null : adminBuilder.ConnectionString,
            targetDatabase,
            isRemote);
    }
}
