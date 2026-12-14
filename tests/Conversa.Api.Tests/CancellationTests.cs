using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using Conversa.Api.Copilot;
using Conversa.Api.Data;
using Conversa.Api.Endpoints;
using Conversa.Api.Tests.Infrastructure;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Conversa.Api.Tests;

[Collection("api")]
public sealed class CancellationTests(ApiFactory factory) : ApiTestBase(factory)
{
    [Fact]
    public async Task Client_abort_reaches_the_provider_cancellation_token()
    {
        var probe = new CancellationProbeProvider();

        // Use real Kestrel: TestServer does not always surface a client disconnect as
        // HttpContext.RequestAborted, and this test is specifically about that wiring.
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:5311");
        builder.Services.AddDbContext<ConversaDbContext>(options =>
            options.UseNpgsql(ApiFactory.TestConnectionString));
        builder.Services.AddSingleton<ICopilotProvider>(probe);
        builder.Services.AddLogging(logging => logging.SetMinimumLevel(LogLevel.Warning));

        await using var app = builder.Build();
        app.MapCopilotEndpoints();
        await app.StartAsync();

        try
        {
            using var client = new HttpClient();
            using var abort = new CancellationTokenSource();
            using var request = new HttpRequestMessage(
                HttpMethod.Post,
                "http://127.0.0.1:5311/api/conversations/refund-r104/copilot/draft")
            {
                Content = JsonContent.Create(new { requestId = "cancel-1", revision = 1 })
            };

            using var response = await client.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                abort.Token);

            Assert.True(response.IsSuccessStatusCode);
            await using var stream = await response.Content.ReadAsStreamAsync(abort.Token);
            using var reader = new StreamReader(stream);

            var firstLine = await reader.ReadLineAsync(abort.Token);
            Assert.StartsWith("data:", firstLine);

            // Dispose the response to close the connection, then cancel the request token.
            await stream.DisposeAsync();
            response.Dispose();
            await abort.CancelAsync();

            var completed = await Task.WhenAny(
                probe.Cancelled.Task,
                Task.Delay(TimeSpan.FromSeconds(10)));
            Assert.True(
                completed == probe.Cancelled.Task,
                "The provider cancellation token was not cancelled after the client disconnected.");
            Assert.True(await probe.Cancelled.Task);
        }
        finally
        {
            await app.StopAsync();
        }
    }

    private sealed class CancellationProbeProvider : ICopilotProvider
    {
        public TaskCompletionSource<bool> Cancelled { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public string Name => "probe";

        public async IAsyncEnumerable<string> StreamDraftAsync(
            CopilotContext context,
            [EnumeratorCancellation] CancellationToken cancellationToken)
        {
            using var registration = cancellationToken.Register(() => Cancelled.TrySetResult(true));

            for (var index = 0; index < 1000; index++)
            {
                try
                {
                    // Keep a cancellable wait pending between chunks so a client abort is
                    // observed by the provider itself, not only during enumerator disposal.
                    await Task.Delay(100, cancellationToken);
                }
                catch (OperationCanceledException)
                {
                    Cancelled.TrySetResult(true);
                    throw;
                }

                yield return $"chunk {index} ";
            }
        }

        public Task<AnalysisResult> AnalyzeAsync(CopilotContext context, CancellationToken cancellationToken) =>
            Task.FromResult(new AnalysisResult("neutral", "probe", "probe", "probe"));
    }
}

