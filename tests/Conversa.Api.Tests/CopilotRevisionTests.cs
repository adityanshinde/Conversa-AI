using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Conversa.Api.Contracts;
using Conversa.Api.Tests.Infrastructure;

namespace Conversa.Api.Tests;

[Collection("api")]
public sealed class CopilotRevisionTests(ApiFactory factory) : ApiTestBase(factory)
{
    [Fact]
    public async Task Outdated_draft_revision_is_rejected_before_streaming()
    {
        var response = await Client.PostAsJsonAsync(
            "/api/conversations/refund-r104/copilot/draft",
            new { requestId = "stale-draft", revision = 99 });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);

        using var problem = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("stale_revision", problem.RootElement.GetProperty("code").GetString());
        Assert.Equal(1, problem.RootElement.GetProperty("currentRevision").GetInt32());
    }

    [Fact]
    public async Task Outdated_analysis_revision_is_rejected()
    {
        var response = await Client.PostAsJsonAsync(
            "/api/conversations/refund-r104/copilot/analysis",
            new { revision = 42 });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        using var problem = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("stale_revision", problem.RootElement.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Current_analysis_revision_returns_validated_sentiment()
    {
        var response = await Client.PostAsJsonAsync(
            "/api/conversations/refund-r104/copilot/analysis",
            new { revision = 1 });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var payload = await response.Content.ReadFromJsonAsync<AnalysisResponse>();

        Assert.NotNull(payload);
        Assert.Equal(1, payload.Latest.SourceRevision);
        Assert.Equal("negative", payload.Latest.Sentiment);
        Assert.False(string.IsNullOrWhiteSpace(payload.Latest.NextAction));
        Assert.Contains(payload.History, item => item.SourceRevision == 1);
    }
}


