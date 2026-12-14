using Microsoft.AspNetCore.SignalR;

namespace Conversa.Api.Hubs;

public sealed class ChatHub : Hub
{
    // Server-push only: the agent inbox and the customer viewer listen for events.
}
