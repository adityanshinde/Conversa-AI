namespace Conversa.Api.Contracts;

public sealed record SendMessageRequest(string? ClientMessageId, string? Role, string? Text);

public sealed record DraftRequest(string? RequestId, int? Revision);

public sealed record AnalysisRequest(int? Revision);

public sealed record MessageDto(
    Guid Id,
    string ClientMessageId,
    string Role,
    string Text,
    DateTimeOffset CreatedAt,
    int Revision);

public sealed record ConversationPreviewDto(
    string Id,
    string CustomerName,
    string Subject,
    string CaseReference,
    string CaseKey,
    string LastMessagePreview,
    DateTimeOffset LastActivityAt,
    int UnreadForAgent,
    int Revision,
    string? LatestSentiment);

public sealed record MessageListDto(
    string Id,
    string CustomerName,
    string Subject,
    string CaseReference,
    string CaseKey,
    int Revision,
    int UnreadForAgent,
    IReadOnlyList<MessageDto> Messages,
    IReadOnlyList<string> VerifiedFacts);

public sealed record SendMessageResponse(
    MessageDto Message,
    int Revision,
    int UnreadForAgent,
    bool Duplicate);

public sealed record AnalysisDto(
    int SourceRevision,
    string Sentiment,
    string Intent,
    string Summary,
    string NextAction,
    string Provider,
    DateTimeOffset CreatedAt);

public sealed record AnalysisResponse(
    AnalysisDto Latest,
    IReadOnlyList<AnalysisDto> History);
