import { expect, test } from '@playwright/test';
import {
  analysisSection,
  draftSection,
  newAgentPage,
  newCustomerPage,
  openAgent,
  sendCustomerMessage,
  waitForFirstPartialDraft,
} from './helpers';

test.describe('approved replies only', () => {
  test('partial draft, manual edit, single send, customer sees approved text once', async ({ browser }) => {
    const agent = await newAgentPage(browser);
    const customer = await newCustomerPage(browser);

    await openAgent(agent.page, 'refund-r104');
    await customer.page.goto('/customer/refund-r104');

    // Customer sends the frustrated follow-up from a separate browser session.
    await sendCustomerMessage(customer.page, 'This is ridiculous. Where is my money?');

    // The agent receives it live through SignalR and the copilot starts streaming.
    await expect(agent.page.locator('ol').first()).toContainText(
      'This is ridiculous. Where is my money?',
      { timeout: 20_000 },
    );
    await expect(analysisSection(agent.page)).toContainText('Negative', { timeout: 20_000 });

    // Real incremental output: a partial draft exists before completion.
    await waitForFirstPartialDraft(agent.page);
    const partial = await draftSection(agent.page).locator('.prose').innerText();
    expect(partial.length).toBeGreaterThan(10);
    await expect(draftSection(agent.page)).toContainText('Streaming');

    // Stop keeps the partial text, and Use reply copies it into the editable composer.
    await draftSection(agent.page).getByRole('button', { name: 'Stop' }).click();
    await expect(draftSection(agent.page)).toContainText('Stopped');
    const stopped = await draftSection(agent.page).locator('.prose').innerText();
    expect(stopped.length).toBeGreaterThan(10);

    await draftSection(agent.page).getByRole('button', { name: 'Use reply' }).click();
    const composer = agent.page.getByLabel('Reply to the customer');
    await expect(composer).not.toHaveValue('');

    const edited = `${stopped}\n\nApproved by the human agent.`;
    await composer.fill(edited);
    await agent.page.getByRole('button', { name: 'Send reply' }).click();
    await expect(composer).toHaveValue('');

    // Exactly one delivery in the agent timeline.
    const agentReplies = agent.page.getByRole('log').locator('li', { hasText: 'Approved by the human agent.' });
    await expect(agentReplies).toHaveCount(1, { timeout: 20_000 });

    // The customer sees only the approved text, exactly once, and never the private draft.
    await expect(
      customer.page.getByText('Approved by the human agent.', { exact: false }),
    ).toHaveCount(1, { timeout: 20_000 });
    await customer.page.reload();
    await expect(
      customer.page.getByText('Approved by the human agent.', { exact: false }),
    ).toHaveCount(1, { timeout: 20_000 });

    const approvedBubble = customer.page.locator('li', { hasText: 'Approved by the human agent.' });
    await expect(approvedBubble).toHaveCount(1);
    await expect(approvedBubble).toContainText(stopped.slice(0, 40));

    const customerText = await customer.page.locator('main').innerText();
    expect(customerText).not.toContain('Streaming');
    expect(customerText).not.toContain('Copilot');
    expect(customerText).not.toContain('Suggested reply');

    await agent.context.close();
    await customer.context.close();
  });
});

