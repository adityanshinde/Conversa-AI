namespace Conversa.Api.Domain;

public static class MessageRoles
{
    public const string Customer = "customer";
    public const string Agent = "agent";
}

public sealed class Conversation
{
    public required string Id { get; set; }
    public required string CustomerName { get; set; }
    public required string Subject { get; set; }
    public required string CaseKey { get; set; }
    public string? CaseReference { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset LastActivityAt { get; set; }
    public int Revision { get; set; }
    public int UnreadForAgent { get; set; }
    public List<Message> Messages { get; set; } = [];
    public List<AnalysisRecord> Analyses { get; set; } = [];
}

public sealed class Message
{
    public Guid Id { get; set; }
    public required string ConversationId { get; set; }
    public Conversation? Conversation { get; set; }
    public required string ClientMessageId { get; set; }
    public required string Role { get; set; }
    public required string Text { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public int Revision { get; set; }
    public DateTimeOffset? ReadByAgentAt { get; set; }
}

public sealed class AnalysisRecord
{
    public Guid Id { get; set; }
    public required string ConversationId { get; set; }
    public Conversation? Conversation { get; set; }
    public int SourceRevision { get; set; }
    public required string Sentiment { get; set; }
    public required string Intent { get; set; }
    public required string Summary { get; set; }
    public required string NextAction { get; set; }
    public required string Provider { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
