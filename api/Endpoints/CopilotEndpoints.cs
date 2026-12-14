using System.Diagnostics;
using System.Text.Encodings.Web;
using System.Text.Json;
using Conversa.Api.Contracts;
using Conversa.Api.Copilot;
using Conversa.Api.Data;
using Conversa.Api.Domain;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;

namespace Conversa.Api.Endpoints;

public static class CopilotEndpoints
{
    private static readonly JsonSerializerOptions SseJson = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static IEndpointRouteBuilder MapCopilotEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/conversations/{id}/copilot");
        group.MapPost("/analysis", AnalyzeAsync);
        group.MapPost("/draft", DraftAsync);
        return app;
    }

    private static async Task<IResult> AnalyzeAsync(
        string id,
        AnalysisRequest request,
        ConversaDbContext db,
        ICopilotProvider provider,
        HttpContext http,
        ILoggerFactory loggerFactory)
    {
        var logger = loggerFactory.CreateLogger("Copilot.Analysis");
        var cancellationToken = http.RequestAborted;

        var conversation = await LoadConversationAsync(db, id, cancellationToken);
        if (conversation is null)
        {
            return Results.NotFound();
        }

        if (request.Revision is null)
        {
            return MissingRevision();
        }

        if (request.Revision != conversation.Revision)
        {
            return Stale(conversation.Revision);
        }

        AnalysisResult result;
        try
        {
            result = await provider.AnalyzeAsync(BuildContext(conversation), cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            return Results.Empty;
        }
        catch (CopilotProviderException ex)
        {
            logger.LogWarning(ex, "Analysis failed for {ConversationId} revision {Revision}.", id, conversation.Revision);
            return Results.Problem(
                title: "Copilot unavailable",
                detail: "The analysis provider could not complete the request. Chat and manual replies still work.",
                statusCode: StatusCodes.Status502BadGateway,
                extensions: new Dictionary<string, object?> { ["code"] = "analysis_unavailable" });
        }

        if (!IsValid(result))
        {
            logger.LogWarning("Provider {Provider} returned an invalid analysis for {ConversationId}.", provider.Name, id);
            return Results.Problem(
                title: "Copilot unavailable",
                detail: "The analysis provider returned an invalid result. Chat and manual replies still work.",
                statusCode: StatusCodes.Status502BadGateway,
                extensions: new Dictionary<string, object?> { ["code"] = "analysis_invalid" });
        }

        var record = await db.AnalysisRecords
            .FirstOrDefaultAsync(a => a.ConversationId == id && a.SourceRevision == conversation.Revision, cancellationToken);

        if (record is null)
        {
            record = new AnalysisRecord
            {
                Id = Guid.NewGuid(),
                ConversationId = id,
                SourceRevision = conversation.Revision,
                Sentiment = result.Sentiment,
                Intent = result.Intent,
                Summary = result.Summary,
                NextAction = result.NextAction,
                Provider = provider.Name,
                CreatedAt = DateTimeOffset.UtcNow
            };
            db.AnalysisRecords.Add(record);
        }
        else
        {
            record.Sentiment = result.Sentiment;
            record.Intent = result.Intent;
            record.Summary = result.Summary;
            record.NextAction = result.NextAction;
            record.Provider = provider.Name;
            record.CreatedAt = DateTimeOffset.UtcNow;
        }

        await db.SaveChangesAsync(cancellationToken);

        var history = await db.AnalysisRecords
            .AsNoTracking()
            .Where(a => a.ConversationId == id)
            .OrderByDescending(a => a.SourceRevision)
            .Take(6)
            .ToListAsync(cancellationToken);
        history.Reverse();

        return Results.Ok(new AnalysisResponse(ToDto(record), history.Select(ToDto).ToList()));
    }

    private static async Task<IResult> DraftAsync(
        string id,
        DraftRequest request,
        ConversaDbContext db,
        ICopilotProvider provider,
        HttpContext http,
        ILoggerFactory loggerFactory)
    {
        var logger = loggerFactory.CreateLogger("Copilot.Draft");
        var cancellationToken = http.RequestAborted;

        if (string.IsNullOrWhiteSpace(request.RequestId) || request.RequestId.Length > 100)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["requestId"] = ["requestId is required and must be 100 characters or fewer."]
            });
        }

        if (request.Revision is null)
        {
            return MissingRevision();
        }

        var conversation = await LoadConversationAsync(db, id, cancellationToken);
        if (conversation is null)
        {
            return Results.NotFound();
        }

        if (request.Revision != conversation.Revision)
        {
            return Stale(conversation.Revision);
        }

        var context = BuildContext(conversation);
        var response = http.Response;
        response.StatusCode = StatusCodes.Status200OK;
        response.ContentType = "text/event-stream; charset=utf-8";
        response.Headers.CacheControl = "no-cache";
        response.Headers["X-Accel-Buffering"] = "no";
        http.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();

        var stopwatch = Stopwatch.StartNew();
        long? firstChunkMs = null;

        try
        {
            await response.StartAsync(cancellationToken);

            await foreach (var chunk in provider.StreamDraftAsync(context, cancellationToken).WithCancellation(cancellationToken))
            {
                firstChunkMs ??= stopwatch.ElapsedMilliseconds;
                await WriteEventAsync(response, new
                {
                    type = "delta",
                    requestId = request.RequestId,
                    revision = conversation.Revision,
                    text = chunk
                }, cancellationToken);
            }

            await WriteEventAsync(response, new
            {
                type = "done",
                requestId = request.RequestId,
                revision = conversation.Revision,
                firstChunkMs,
                durationMs = stopwatch.ElapsedMilliseconds
            }, cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            logger.LogInformation("Draft stream {RequestId} was aborted by the client.", request.RequestId);
            return Results.Empty;
        }
        catch (Exception ex) when (ex is CopilotProviderException or HttpRequestException or JsonException or InvalidOperationException)
        {
            logger.LogWarning(ex, "Draft stream {RequestId} failed for {ConversationId}.", request.RequestId, id);
            if (!response.HasStarted)
            {
                return Results.Problem(
                    title: "Copilot unavailable",
                    detail: "The draft provider could not start. Write a reply manually or retry.",
                    statusCode: StatusCodes.Status502BadGateway,
                    extensions: new Dictionary<string, object?> { ["code"] = "draft_unavailable" });
            }

            try
            {
                await WriteEventAsync(response, new
                {
                    type = "error",
                    requestId = request.RequestId,
                    revision = conversation.Revision,
                    code = "provider_error",
                    message = "The copilot stream failed. Retry, or keep writing your reply."
                }, cancellationToken);
            }
            catch (Exception writeException) when (writeException is IOException or ObjectDisposedException or OperationCanceledException)
            {
                logger.LogDebug(writeException, "Could not write error event for {RequestId}.", request.RequestId);
            }

            return Results.Empty;
        }

        return Results.Empty;
    }

    private static async Task WriteEventAsync(HttpResponse response, object payload, CancellationToken cancellationToken)
    {
        var json = JsonSerializer.Serialize(payload, SseJson);
        await response.WriteAsync($"data: {json}\n\n", cancellationToken);
        await response.Body.FlushAsync(cancellationToken);
    }

    private static Task<Conversation?> LoadConversationAsync(ConversaDbContext db, string id, CancellationToken cancellationToken) =>
        db.Conversations
            .AsNoTracking()
            .Include(c => c.Messages)
            .FirstOrDefaultAsync(c => c.Id == id, cancellationToken);

    private static CopilotContext BuildContext(Conversation conversation)
    {
        var facts = CaseLibrary.Find(conversation.CaseKey);
        var history = conversation.Messages
            .OrderBy(m => m.Revision)
            .ThenBy(m => m.CreatedAt)
            .Select(m => new MessageSnapshot(m.Role, m.Text, m.CreatedAt))
            .ToList();

        return new CopilotContext(
            conversation.Id,
            conversation.Revision,
            conversation.CustomerName,
            conversation.CaseKey,
            conversation.CaseReference,
            facts?.VerifiedFacts ?? [],
            history);
    }

    private static bool IsValid(AnalysisResult result) =>
        Sentiments.IsValid(result.Sentiment)
        && !string.IsNullOrWhiteSpace(result.Intent)
        && !string.IsNullOrWhiteSpace(result.Summary)
        && !string.IsNullOrWhiteSpace(result.NextAction);

    private static IResult MissingRevision() => Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["revision"] = ["revision is required."]
    });

    private static IResult Stale(int currentRevision) => Results.Problem(
        title: "Outdated revision",
        detail: "The conversation changed after this request was created.",
        statusCode: StatusCodes.Status409Conflict,
        extensions: new Dictionary<string, object?>
        {
            ["code"] = "stale_revision",
            ["currentRevision"] = currentRevision
        });

    private static AnalysisDto ToDto(AnalysisRecord record) => new(
        record.SourceRevision,
        record.Sentiment,
        record.Intent,
        record.Summary,
        record.NextAction,
        record.Provider,
        record.CreatedAt);
}
