using Conversa.Api.Configuration;
using Conversa.Api.Copilot;
using Conversa.Api.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Conversa.Api.Tests.Infrastructure;

/// <summary>
/// Resolves the dedicated test database from the parent .env DATABASE_URL (Neon) and falls
/// back to the local PostgreSQL test database. Main application data is never touched.
/// </summary>
public static class TestEnvironment
{
    public static ResolvedDatabase Database { get; }

    static TestEnvironment()
    {
        var repositoryRoot = FindRepositoryRoot();
        if (repositoryRoot is not null)
        {
            EnvFile.LoadIfPresent(Path.Combine(repositoryRoot, "api"));
        }

        var url = Environment.GetEnvironmentVariable("CONVERSA_DATABASE_URL")
            ?? Environment.GetEnvironmentVariable("DATABASE_URL");

        if (!string.IsNullOrWhiteSpace(url))
        {
            Database = DatabaseConnection.FromUrl(url, "conversa_test");
            return;
        }

        var local = new Npgsql.NpgsqlConnectionStringBuilder(DatabaseConnection.LocalFallback)
        {
            Database = "conversa_test"
        };
        var admin = new Npgsql.NpgsqlConnectionStringBuilder(DatabaseConnection.LocalFallback)
        {
            Database = "postgres",
            Pooling = false
        };

        Database = new ResolvedDatabase(local.ConnectionString, admin.ConnectionString, "conversa_test", false);
    }

    private static string? FindRepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            if (File.Exists(Path.Combine(directory.FullName, "Conversa.slnx")))
            {
                return directory.FullName;
            }

            directory = directory.Parent;
        }

        return null;
    }
}

public class ApiFactory : WebApplicationFactory<Program>
{
    public static string TestConnectionString => TestEnvironment.Database.ConnectionString;

    private readonly ICopilotProvider? _providerOverride;

    public ApiFactory()
    {
    }

    internal ApiFactory(ICopilotProvider providerOverride)
    {
        _providerOverride = providerOverride;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");

        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<ResolvedDatabase>();
            services.AddSingleton(TestEnvironment.Database);

            // Tests always use the deterministic provider: never call live Gemini from CI.
            services.RemoveAll<ICopilotProvider>();
            if (_providerOverride is not null)
            {
                services.AddSingleton(_providerOverride);
            }
            else
            {
                services.AddScoped<ICopilotProvider>(provider => provider.GetRequiredService<DemoCopilotProvider>());
            }
        });

    }
}

[CollectionDefinition("api")]
public sealed class ApiCollection : ICollectionFixture<ApiFactory>
{
}

public abstract class ApiTestBase : IAsyncLifetime
{
    private readonly ApiFactory _factory;
    protected HttpClient Client { get; private set; } = null!;
    protected ApiFactory Factory => _factory;

    protected ApiTestBase(ApiFactory factory)
    {
        _factory = factory;
    }

    public virtual async Task InitializeAsync()
    {
        Client = _factory.CreateClient();
        await ResetDatabaseAsync();
    }

    public virtual Task DisposeAsync()
    {
        Client.Dispose();
        return Task.CompletedTask;
    }

    private static async Task ResetDatabaseAsync(ApiFactory factory)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ConversaDbContext>();

        var connectionString = db.Database.GetConnectionString();
        if (connectionString?.Contains("conversa_test", StringComparison.OrdinalIgnoreCase) != true)
        {
            throw new InvalidOperationException(
                "Refusing to truncate a database that is not the dedicated conversa_test database.");
        }

        await db.Database.ExecuteSqlRawAsync(
            "TRUNCATE TABLE \"AnalysisRecords\", \"Messages\", \"Conversations\" CASCADE;");
        await SeedData.EnsureSeededAsync(db);
    }

    private Task ResetDatabaseAsync() => ResetDatabaseAsync(_factory);
}

