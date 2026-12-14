using Conversa.Api.Configuration;
using Conversa.Api.Copilot;
using Conversa.Api.Data;
using Conversa.Api.Endpoints;
using Conversa.Api.Hubs;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// Read local secrets from .env (parent folder) when the shell does not provide them.
EnvFile.LoadIfPresent(builder.Environment.ContentRootPath);

// Server-side configuration only. Never expose the key to the browser bundle.
// CONVERSA_COPILOT_MODE=demo forces the deterministic provider (used by automated runs).
var forceDemo = string.Equals(
    Environment.GetEnvironmentVariable("CONVERSA_COPILOT_MODE"),
    "demo",
    StringComparison.OrdinalIgnoreCase);

var envKey = forceDemo ? null : Environment.GetEnvironmentVariable("GEMINI_API_KEY");
if (!string.IsNullOrWhiteSpace(envKey))
{
    builder.Configuration["Gemini:ApiKey"] = envKey;
}

var envModel = Environment.GetEnvironmentVariable("GEMINI_MODEL");
if (!string.IsNullOrWhiteSpace(envModel))
{
    builder.Configuration["Gemini:Model"] = envModel;
}

builder.Services.Configure<GeminiOptions>(builder.Configuration.GetSection(GeminiOptions.SectionName));

// CONVERSA_DATABASE / CONVERSA_DATABASE_URL / DATABASE_URL / appsettings, in that order.
var database = DatabaseConnection.Resolve(builder.Configuration.GetConnectionString("Default"));
builder.Services.AddSingleton(database);
builder.Services.AddDbContext<ConversaDbContext>((services, options) =>
    options.UseNpgsql(services.GetRequiredService<ResolvedDatabase>().ConnectionString));

builder.Services.AddSignalR();
builder.Services.AddProblemDetails();
builder.Services.AddCors(options => options.AddPolicy("local-demo", policy => policy
    .WithOrigins("http://localhost:4200", "http://127.0.0.1:4200")
    .AllowAnyHeader()
    .AllowAnyMethod()
    .AllowCredentials()));

builder.Services.AddScoped<DemoCopilotProvider>();
builder.Services.AddHttpClient<GeminiCopilotProvider>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(120);
});

builder.Services.AddScoped<ICopilotProvider>(services =>
{
    var options = services.GetRequiredService<Microsoft.Extensions.Options.IOptions<GeminiOptions>>().Value;
    return options.IsConfigured
        ? services.GetRequiredService<GeminiCopilotProvider>()
        : services.GetRequiredService<DemoCopilotProvider>();
});

var app = builder.Build();

app.UseExceptionHandler();
app.UseCors("local-demo");

var resolvedDatabase = app.Services.GetRequiredService<ResolvedDatabase>();
await DatabaseBootstrap.InitializeAsync(app.Services, resolvedDatabase, app.Logger, app.Lifetime.ApplicationStopping);

app.MapHub<ChatHub>("/hubs/chat");
app.MapConversationEndpoints();
app.MapCopilotEndpoints();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok", time = DateTimeOffset.UtcNow }));

app.MapGet("/api/config", (Microsoft.Extensions.Options.IOptions<GeminiOptions> options) =>
{
    var gemini = options.Value;
    return Results.Ok(new
    {
        copilotMode = gemini.IsConfigured ? "gemini" : "demo",
        model = gemini.IsConfigured ? gemini.Model : "Deterministic demo provider",
        environment = app.Environment.EnvironmentName,
        databaseTarget = resolvedDatabase.SafeTarget
    });
});

app.Run();

public partial class Program;

