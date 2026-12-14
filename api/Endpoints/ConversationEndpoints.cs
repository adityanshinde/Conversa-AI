using System.Data;
using Conversa.Api.Contracts;
using Conversa.Api.Copilot;
using Conversa.Api.Data;
using Conversa.Api.Domain;
using Conversa.Api.Hubs;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Conversa.Api.Endpoints;

public static class ConversationEndpoints
{
    public static IEndpointRouteBuilder MapConversationEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/conversations");
        group.MapGet("", GetConversationsAsync);
        group.MapGet("/{id}/messages", GetMessagesAsync);
        group.MapPost("/{id}/messages", SendMessageAsync);
        group.MapPost("/{id}/read", MarkReadAsync);
        return app;
    }

    private static async Task<IResult> GetConversationsAsync(ConversaDbContext db, CancellationToken cancellationToken)
    {
        var conversations = await db.Conversations
            .AsNoTracking()
            .OrderByDescending(c => c.LastActivityAt)
            .Select(c => new ConversationPreviewDto(
                c.Id,
                c.CustomerName,
                c.Subject,
                c.CaseReference ?? string.Empty,
                c.CaseKey,
                c.Messages.OrderByDescending(m => m.Revision).Select(m => m.Text).FirstOrDefault() ?? string.Empty,
                c.LastActivityAt,
                c.UnreadForAgent,
                c.Revision,
                c.Analyses.OrderByDescending(a => a.SourceRevision).Select(a => a.Sentiment).FirstOrDefault()))
            .ToListAsync(cancellationToken);

        return Results.Ok(conversations);
    }

    private static async Task<IResult> GetMessagesAsync(string id, ConversaDbContext db, CancellationToken cancellationToken)
    {
        var conversation = await db.Conversations
            .AsNoTracking()
            .Include(c => c.Messages)
            .FirstOrDefaultAsync(c => c.Id == id, cancellationToken);

        if (conversation is null)
        {
            return Results.NotFound();
        }

        var facts = CaseLibrary.Find(conversation.CaseKey)?.VerifiedFacts ?? [];
        var messages = conversation.Messages
            .OrderBy(m => m.Revision)
            .ThenBy(m => m.CreatedAt)
            .Select(ToDto)
            .ToList();

        return Results.Ok(new MessageListDto(
            conversation.Id,
            conversation.CustomerName,
            conversation.Subject,
            conversation.CaseReference ?? string.Empty,
            conversation.CaseKey,
            conversation.Revision,
            conversation.UnreadForAgent,
            messages,
            facts));
    }

    private static async Task<IResult> SendMessageAsync(
        string id,
        SendMessageRequest request,
        ConversaDbContext db,
        IHubContext<ChatHub> hub,
        CancellationToken cancellationToken)
    {
        var validation = Validate(request);
        if (validation is not null)
        {
            return validation;
        }

        var role = request.Role!;
        var text = request.Text!.Trim();
        var clientMessageId = request.ClientMessageId!.Trim();

        var conversation = await db.Conversations
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == id, cancellationToken);
        if (conversation is null)
        {
            return Results.NotFound();
        }

        var existing = await db.Messages
            .AsNoTracking()
            .FirstOrDefaultAsync(m => m.ConversationId == id && m.ClientMessageId == clientMessageId, cancellationToken);
        if (existing is not null)
        {
            return Results.Ok(new SendMessageResponse(ToDto(existing), conversation.Revision, conversation.UnreadForAgent, true));
        }

        var message = new Message
        {
            Id = Guid.NewGuid(),
            ConversationId = id,
            ClientMessageId = clientMessageId,
            Role = role,
            Text = text,
            CreatedAt = DateTimeOffset.UtcNow,
            Revision = 0
        };

        var connection = db.Database.GetDbConnection();
        if (connection.State != ConnectionState.Open)
        {
            await connection.OpenAsync(cancellationToken);
        }

        int revision;
        int unreadForAgent;

        await using (var transaction = await connection.BeginTransactionAsync(cancellationToken))
        {
            try
            {
                await using (var update = connection.CreateCommand())
                {
                    update.Transaction = transaction;
                    update.CommandText = """
                        UPDATE "Conversations"
                        SET "Revision" = "Revision" + 1,
                            "UnreadForAgent" = "UnreadForAgent" + CASE WHEN @role = 'customer' THEN 1 ELSE 0 END,
                            "LastActivityAt" = @now
                        WHERE "Id" = @id
                        RETURNING "Revision", "UnreadForAgent"
                        """;
                    update.Parameters.Add(new NpgsqlParameter("role", role));
                    update.Parameters.Add(new NpgsqlParameter("now", message.CreatedAt));
                    update.Parameters.Add(new NpgsqlParameter("id", id));

                    await using var reader = await update.ExecuteReaderAsync(cancellationToken);
                    if (!await reader.ReadAsync(cancellationToken))
                    {
                        await transaction.RollbackAsync(cancellationToken);
                        return Results.NotFound();
                    }

                    revision = reader.GetInt32(0);
                    unreadForAgent = reader.GetInt32(1);
                }

                message.Revision = revision;

                await using (var insert = connection.CreateCommand())
                {
                    insert.Transaction = transaction;
                    insert.CommandText = """
                        INSERT INTO "Messages" ("Id", "ConversationId", "ClientMessageId", "Role", "Text", "CreatedAt", "Revision")
                        VALUES (@id, @conversationId, @clientMessageId, @role, @text, @createdAt, @revision)
                        """;
                    insert.Parameters.Add(new NpgsqlParameter("id", message.Id));
                    insert.Parameters.Add(new NpgsqlParameter("conversationId", id));
                    insert.Parameters.Add(new NpgsqlParameter("clientMessageId", clientMessageId));
                    insert.Parameters.Add(new NpgsqlParameter("role", role));
                    insert.Parameters.Add(new NpgsqlParameter("text", text));
                    insert.Parameters.Add(new NpgsqlParameter("createdAt", message.CreatedAt));
                    insert.Parameters.Add(new NpgsqlParameter("revision", revision));
                    await insert.ExecuteNonQueryAsync(cancellationToken);
                }

                await transaction.CommitAsync(cancellationToken);
            }
            catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.UniqueViolation)
            {
                // A concurrent retry with the same clientMessageId won the race. Return that row.
                await transaction.RollbackAsync(cancellationToken);
                var raced = await db.Messages
                    .AsNoTracking()
                    .FirstAsync(m => m.ConversationId == id && m.ClientMessageId == clientMessageId, cancellationToken);
                var current = await db.Conversations
                    .AsNoTracking()
                    .Where(c => c.Id == id)
                    .Select(c => new { c.Revision, c.UnreadForAgent })
                    .SingleAsync(cancellationToken);
                return Results.Ok(new SendMessageResponse(ToDto(raced), current.Revision, current.UnreadForAgent, true));
            }
        }

        var dto = ToDto(message);
        await hub.Clients.All.SendAsync("MessageCreated", new
        {
            conversationId = id,
            message = dto,
            revision,
            unreadForAgent
        }, cancellationToken);

        return Results.Created($"/api/conversations/{id}/messages/{message.Id}", new SendMessageResponse(dto, revision, unreadForAgent, false));
    }

    private static async Task<IResult> MarkReadAsync(
        string id,
        ConversaDbContext db,
        IHubContext<ChatHub> hub,
        CancellationToken cancellationToken)
    {
        var conversation = await db.Conversations.FirstOrDefaultAsync(c => c.Id == id, cancellationToken);
        if (conversation is null)
        {
            return Results.NotFound();
        }

        var now = DateTimeOffset.UtcNow;
        await db.Messages
            .Where(m => m.ConversationId == id && m.Role == MessageRoles.Customer && m.ReadByAgentAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(m => m.ReadByAgentAt, (DateTimeOffset?)now), cancellationToken);

        conversation.UnreadForAgent = 0;
        await db.SaveChangesAsync(cancellationToken);

        await hub.Clients.All.SendAsync("ConversationRead", new { conversationId = id, unreadForAgent = 0 }, cancellationToken);
        return Results.NoContent();
    }

    private static IResult? Validate(SendMessageRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.ClientMessageId) || request.ClientMessageId.Trim().Length > 100)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["clientMessageId"] = ["clientMessageId is required and must be 100 characters or fewer."]
            });
        }

        if (request.Role is not (MessageRoles.Customer or MessageRoles.Agent))
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["role"] = ["role must be 'customer' or 'agent'."]
            });
        }

        if (string.IsNullOrWhiteSpace(request.Text) || request.Text.Trim().Length > 4000)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]>
            {
                ["text"] = ["text is required and must be 4000 characters or fewer."]
            });
        }

        return null;
    }

    public static MessageDto ToDto(Message message) => new(
        message.Id,
        message.ClientMessageId,
        message.Role,
        message.Text,
        message.CreatedAt,
        message.Revision);
}
