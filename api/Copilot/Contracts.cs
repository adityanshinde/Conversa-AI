namespace Conversa.Api.Copilot;

public sealed class GeminiOptions
{
    public const string SectionName = "Gemini";

    public string ApiKey { get; set; } = string.Empty;
    public string Model { get; set; } = "gemini-3.5-flash-lite";
    public string BaseUrl { get; set; } = "https://generativelanguage.googleapis.com/v1beta";

    public bool IsConfigured => !string.IsNullOrWhiteSpace(ApiKey);
}

public sealed class DemoOptions
{
    public const string SectionName = "Demo";

    public int StreamDelayMs { get; set; } = 45;
    public int AnalysisDelayMs { get; set; } = 120;
}

public sealed record MessageSnapshot(string Role, string Text, DateTimeOffset CreatedAt);

public sealed record CopilotContext(
    string ConversationId,
    int Revision,
    string CustomerName,
    string CaseKey,
    string? CaseReference,
    IReadOnlyList<string> VerifiedFacts,
    IReadOnlyList<MessageSnapshot> History)
{
    public IReadOnlyList<MessageSnapshot> CustomerHistory =>
        History.Where(m => m.Role == "customer").ToList();
}

public sealed record AnalysisResult(string Sentiment, string Intent, string Summary, string NextAction);

public static class Sentiments
{
    public static readonly string[] All = ["positive", "neutral", "negative", "mixed"];
    public static bool IsValid(string? value) => value is not null && All.Contains(value, StringComparer.Ordinal);
}

public interface ICopilotProvider
{
    string Name { get; }

    IAsyncEnumerable<string> StreamDraftAsync(CopilotContext context, CancellationToken cancellationToken);

    Task<AnalysisResult> AnalyzeAsync(CopilotContext context, CancellationToken cancellationToken);
}

public sealed class CopilotProviderException(string message, int statusCode = 502) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}
