using System.Text.RegularExpressions;
using Conversa.Api.Configuration;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Conversa.Api.Data;

public static partial class DatabaseBootstrap
{
    private const int MaxAttempts = 15;

    private static readonly HashSet<string> ProtectedDatabases = new(StringComparer.OrdinalIgnoreCase)
    {
        "neondb",
        "postgres",
        "template0",
        "template1"
    };

    /// <summary>
    /// The demo must never migrate or seed a database that belongs to another application.
    /// </summary>
    public static void EnsureSafeTarget(ResolvedDatabase database)
    {
        if (ProtectedDatabases.Contains(database.DatabaseName))
        {
            throw new InvalidOperationException(
                $"Refusing to use '{database.DatabaseName}'. Set CONVERSA_DB_NAME to a dedicated demo database.");
        }
    }

    public static async Task InitializeAsync(
        IServiceProvider services,
        ResolvedDatabase database,
        ILogger logger,
        CancellationToken cancellationToken = default)
    {
        EnsureSafeTarget(database);
        await EnsureDatabaseExistsAsync(database, logger, cancellationToken);

        await using var scope = services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ConversaDbContext>();

        for (var attempt = 1; attempt <= MaxAttempts; attempt++)
        {
            try
            {
                // Migrations only: never drop or reset an existing database.
                await db.Database.MigrateAsync(cancellationToken);
                await SeedData.EnsureSeededAsync(db, cancellationToken);
                logger.LogInformation("Database ready at {Target} (migrations applied, seed is idempotent).", database.SafeTarget);
                return;
            }
            catch (Exception ex) when (attempt < MaxAttempts)
            {
                logger.LogWarning(
                    ex,
                    "Database not ready at {Target} (attempt {Attempt}/{Max}). Retrying in 2s.",
                    database.SafeTarget,
                    attempt,
                    MaxAttempts);
                await Task.Delay(TimeSpan.FromSeconds(2), cancellationToken);
            }
        }
    }

    /// <summary>
    /// Creates the dedicated demo database when it does not exist yet. This only ever creates a
    /// new database; it never drops one, so the parent application's data is untouched.
    /// </summary>
    private static async Task EnsureDatabaseExistsAsync(
        ResolvedDatabase database,
        ILogger logger,
        CancellationToken cancellationToken)
    {
        if (database.AdminConnectionString is null)
        {
            return;
        }

        if (!SafeIdentifier().IsMatch(database.DatabaseName))
        {
            throw new InvalidOperationException(
                "The demo database name may only contain letters, digits and underscores.");
        }

        await using var connection = new NpgsqlConnection(database.AdminConnectionString);
        await connection.OpenAsync(cancellationToken);

        await using var exists = connection.CreateCommand();
        exists.CommandText = "SELECT 1 FROM pg_database WHERE datname = @name";
        exists.Parameters.AddWithValue("name", database.DatabaseName);
        var found = await exists.ExecuteScalarAsync(cancellationToken);
        if (found is not null)
        {
            return;
        }

        await using var create = connection.CreateCommand();
        create.CommandText = $"CREATE DATABASE \"{database.DatabaseName}\"";
        await create.ExecuteNonQueryAsync(cancellationToken);
        logger.LogInformation("Created dedicated demo database {Database}.", database.DatabaseName);
    }

    [GeneratedRegex("^[A-Za-z0-9_]+$")]
    private static partial Regex SafeIdentifier();
}
