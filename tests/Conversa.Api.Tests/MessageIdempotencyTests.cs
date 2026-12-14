using System.Net;
using System.Net.Http.Json;
using Conversa.Api.Contracts;
using Conversa.Api.Data;
using Conversa.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Conversa.Api.Tests;

[Collection("api")]
public sealed class MessageIdempotencyTests(ApiFactory factory) : ApiTestBase(factory)
{
    [Fact]
    public async Task Duplicate_retry_with_same_client_message_id_creates_one_row()
    {
        var body = new
        {
            clientMessageId = "retry-1",
            role = "customer",
            text = "This is ridiculous. Where is my money?"
        };

        var first = await Client.PostAsJsonAsync("/api/conversations/refund-r104/messages", body);
        var second = await Client.PostAsJsonAsync("/api/conversations/refund-r104/messages", body);

        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);

        var firstPayload = await first.Content.ReadFromJsonAsync<SendMessageResponse>();
        var secondPayload = await second.Content.ReadFromJsonAsync<SendMessageResponse>();

        Assert.NotNull(firstPayload);
        Assert.NotNull(secondPayload);
        Assert.Equal(firstPayload.Message.Id, secondPayload.Message.Id);
        Assert.True(secondPayload.Duplicate);
        Assert.Equal(firstPayload.Revision, secondPayload.Revision);

        await using var scope = Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ConversaDbContext>();

        var matching = await db.Messages
            .Where(m => m.ConversationId == "refund-r104" && m.ClientMessageId == "retry-1")
            .ToListAsync();
        Assert.Single(matching);

        var conversation = await db.Conversations.AsNoTracking().SingleAsync(c => c.Id == "refund-r104");
        Assert.Equal(2, conversation.Revision);
        Assert.Equal(2, conversation.UnreadForAgent);
    }

    [Fact]
    public async Task Concurrent_retries_with_the_same_id_still_create_one_row()
    {
        var body = new
        {
            clientMessageId = "retry-concurrent",
            role = "agent",
            text = "I am checking this with the payments team now."
        };

        var responses = await Task.WhenAll(
            Enumerable.Range(0, 6).Select(_ => Client.PostAsJsonAsync("/api/conversations/refund-r104/messages", body)));

        Assert.All(responses, response =>
            Assert.True(response.StatusCode is HttpStatusCode.Created or HttpStatusCode.OK));

        await using var scope = Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ConversaDbContext>();
        var count = await db.Messages.CountAsync(m =>
            m.ConversationId == "refund-r104" && m.ClientMessageId == "retry-concurrent");
        Assert.Equal(1, count);
    }
}


