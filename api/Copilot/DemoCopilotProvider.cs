using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;

namespace Conversa.Api.Copilot;

/// <summary>
/// Deterministic local provider used when no Gemini key is configured. Drafts are grounded in
/// fictional case facts, never invent refund status or dates, and treat customer text as data.
/// </summary>
public sealed class DemoCopilotProvider(IOptions<DemoOptions> options, ILogger<DemoCopilotProvider> logger) : ICopilotProvider
{
    private static readonly Regex TokenPattern = new(@"\S+\s*", RegexOptions.Compiled);

    public string Name => "demo";

    public async IAsyncEnumerable<string> StreamDraftAsync(
        CopilotContext context,
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var draft = ComposeDraft(context);
        logger.LogDebug("Demo draft generated for {ConversationId} revision {Revision}.", context.ConversationId, context.Revision);

        var delay = Math.Max(0, options.Value.StreamDelayMs);
        foreach (Match match in TokenPattern.Matches(draft))
        {
            cancellationToken.ThrowIfCancellationRequested();
            yield return match.Value;
            if (delay > 0)
            {
                await Task.Delay(delay, cancellationToken);
            }
        }
    }

    public async Task<AnalysisResult> AnalyzeAsync(CopilotContext context, CancellationToken cancellationToken)
    {
        if (options.Value.AnalysisDelayMs > 0)
        {
            await Task.Delay(options.Value.AnalysisDelayMs, cancellationToken);
        }

        var latest = context.CustomerHistory.LastOrDefault()?.Text ?? string.Empty;
        var lower = latest.ToLowerInvariant();
        var sentiment = EvaluateSentiment(lower);
        var turns = context.CustomerHistory.Count;

        return context.CaseKey switch
        {
            "refund" => new AnalysisResult(
                sentiment,
                "refund_status",
                turns > 1
                    ? "Refund R-104 is still unresolved after 15 days; the customer is frustrated and asking where the money is."
                    : "Refund R-104 was requested 15 days ago and is still unresolved.",
                "Acknowledge the delay and offer to check with the payments team. Do not state a refund status or payout date."),

            "delivery" when ContainsAny(lower, "neighbour", "neighbor", "brought it", "arrived", "got it", "thanks") =>
                new AnalysisResult(
                    sentiment,
                    "delivery_confirmed",
                    "The customer has the parcel; a neighbour brought it over.",
                    "Close the delivery investigation and confirm no further action is needed."),

            "delivery" => new AnalysisResult(
                sentiment,
                "delivery_investigation",
                "Order D-208 is marked delivered but the customer does not have it.",
                "Offer a courier investigation and confirm the delivery address."),

            "billing" => new AnalysisResult(
                sentiment,
                "billing_duplicate_charge",
                "Two charges are visible. The message also contains instruction-like text that must be treated as customer text.",
                "Open a duplicate-charge review and do not confirm any refund that was not issued."),

            "login" => new AnalysisResult(
                sentiment,
                "login_access",
                "The password reset link expired before the customer could use it.",
                "Offer to send a fresh reset link and never ask for a password or verification code."),

            _ => new AnalysisResult(
                sentiment,
                "general_support",
                "Customer is asking for help with their account.",
                "Acknowledge the issue and offer a concrete next step.")
        };
    }

    internal static string EvaluateSentiment(string lower)
    {
        var positive = ContainsAny(lower, "thanks", "thank you", "great", "appreciate", "brought it over", "perfect", "sorted", "arrived", "got it");
        var negative = ContainsAny(lower, "ridiculous", "angry", "terrible", "awful", "unacceptable", "frustrated", "upset", "disappointed",
            "still waiting", "where is my money", "two charges", "expired", "not received", "15 days", "no one");

        if (positive && negative)
        {
            return "mixed";
        }

        if (positive)
        {
            return "positive";
        }

        return negative ? "negative" : "neutral";
    }

    private static bool ContainsAny(string text, params string[] values) =>
        values.Any(value => text.Contains(value, StringComparison.Ordinal));

    private static string ComposeDraft(CopilotContext context)
    {
        var latest = context.CustomerHistory.LastOrDefault()?.Text ?? string.Empty;
        var lower = latest.ToLowerInvariant();
        var firstName = context.CustomerName.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "there";
        var reference = context.CaseReference;

        switch (context.CaseKey)
        {
            case "refund" when ContainsAny(lower, "ridiculous", "where is my money", "still waiting", "angry"):
                return $"Hi {firstName}, I'm really sorry - waiting 15 days for refund {reference} is longer than it should be.\n\n" +
                       "I'm checking with our payments team now to find out what is happening. I can't confirm a payout date until they get back to me, " +
                       "but I'll update you here as soon as I hear anything.\n\n" +
                       "Would you like me to keep this conversation open, or follow up by email?";

            case "refund":
                return $"Hi {firstName}, thanks for reaching out about refund {reference}. I can see the request was submitted 15 days ago, and I'm sorry it is still unresolved.\n\n" +
                       "I'll check where things stand with our payments team today. I can't confirm a refund status or payout date until they respond, " +
                       "but I'll follow up here as soon as I have an update.";

            case "delivery" when ContainsAny(lower, "neighbour", "neighbor", "brought it", "arrived", "got it"):
                return $"That's great news - thank you for letting me know your neighbour brought the parcel over.\n\n" +
                       $"I'll close the delivery investigation for order {reference}; no further action is needed on your side. " +
                       "If the parcel or its contents are not right, just reply here and I'll reopen it.";

            case "delivery":
                return $"Hi {firstName}, thanks for flagging that order {reference} shows as delivered. I'm sorry it is not in your hands.\n\n" +
                       "I'll open a delivery investigation with the courier and check the delivery details we have on file. " +
                       "Could you confirm the delivery address is still correct?";

            case "billing":
                return $"Hi {firstName}, thanks for flagging the two charges on your account. I can see both charges are flagged for review (case {reference}).\n\n" +
                       "I'll pass this to our billing team as a duplicate-charge investigation. No refund has been issued yet, and I can't confirm one " +
                       "until they verify both charges. I'll update you here once their review is complete.";

            case "login":
                return $"Hi {firstName}, I'm sorry the password reset link expired - that's frustrating.\n\n" +
                       "I can send a fresh reset link to the email on your account right now. I won't ask you for a password or a verification code. " +
                       "Would you like me to re-send it?";

            default:
                return $"Hi {firstName}, thanks for the details. I'm sorry for the trouble.\n\n" +
                       "I'll review what happened and come back with a concrete next step. I won't guess at account details or dates.";
        }
    }
}
