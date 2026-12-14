using Conversa.Api.Configuration;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Conversa.Api.Data;

/// <summary>
/// Keeps migration tooling independent from the running application host. Uses the same
/// DATABASE_URL/CONVERSA_DATABASE_URL resolution as the API so migrations target the same
/// dedicated demo database.
/// </summary>
public sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<ConversaDbContext>
{
    public ConversaDbContext CreateDbContext(string[] args)
    {
        EnvFile.LoadIfPresent(Directory.GetCurrentDirectory());

        var database = DatabaseConnection.Resolve(Environment.GetEnvironmentVariable("ConnectionStrings__Default"));
        DatabaseBootstrap.EnsureSafeTarget(database);

        var options = new DbContextOptionsBuilder<ConversaDbContext>()
            .UseNpgsql(database.ConnectionString)
            .Options;

        return new ConversaDbContext(options);
    }
}
