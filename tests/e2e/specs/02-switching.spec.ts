import { expect, test } from '@playwright/test';
import {
  draftSection,
  newAgentPage,
  newCustomerPage,
  openAgent,
  sendCustomerMessage,
  waitForFirstPartialDraft,
} from './helpers';

test.describe('switching conversations mid-stream', () => {
  test('refund chunks never reach billing, and stop/regenerate keeps manual edits', async ({ browser }) => {
    const agent = await newAgentPage(browser);
    const page = agent.page;

    await openAgent(page, 'refund-r104');
    const customer = await newCustomerPage(browser);
    await customer.page.goto('/customer/refund-r104');
    await sendCustomerMessage(
      customer.page,
      'Still waiting. This is ridiculous, where is my money?',
    );
    await expect(page.getByRole('log')).toContainText('Still waiting. This is ridiculous');

    await waitForFirstPartialDraft(page);
    const refundPartial = await draftSection(page).locator('.prose').innerText();
    expect(refundPartial.length).toBeGreaterThan(10);

    // Navigate away while the refund stream is still running.
    await page.getByRole('button', { name: /Jonas Weber/ }).click();
    await expect(page.locator('h1')).toHaveText('Jonas Weber');

    // Let any delayed refund chunks arrive. They must never be applied to billing.
    await page.waitForTimeout(1500);
    const billingDraft = await draftSection(page).innerText();
    expect(billingDraft).not.toContain('R-104');
    expect(billingDraft.toLowerCase()).not.toContain('payments team');

    // Stop the billing draft if it is still streaming so the action buttons appear.
    const stopButton = draftSection(page).getByRole('button', { name: 'Stop' });
    if (await stopButton.isVisible().catch(() => false)) {
      await stopButton.click();
    }

    // Manual edits are preserved across regenerate and stop.
    const composer = page.getByLabel('Reply to the customer');
    const manual = 'Manual text the agent typed before regenerating.';
    await composer.fill(manual);

    await draftSection(page).getByRole('button', { name: 'Regenerate' }).click();
    await waitForFirstPartialDraft(page);
    await expect(composer).toHaveValue(manual);

    await draftSection(page).getByRole('button', { name: 'Stop' }).click();
    await expect(draftSection(page)).toContainText('Stopped');
    await expect(composer).toHaveValue(manual);

    // A fresh regenerate replaces the stopped draft, and Use reply asks before overwriting edits.
    await draftSection(page).getByRole('button', { name: 'Regenerate' }).click();
    await expect(draftSection(page)).toContainText('Complete', { timeout: 30_000 });
    await draftSection(page).getByRole('button', { name: 'Use reply' }).click();
    await expect(page.getByText('Replace it with this suggestion?')).toBeVisible();
    await page.getByRole('button', { name: 'Keep mine' }).click();
    await expect(composer).toHaveValue(manual);

    // Going back to refund shows the stream was stopped by navigation.
    await page.getByRole('button', { name: /Maya Chen/ }).click();
    await expect(page.locator('h1')).toHaveText('Maya Chen');
    await expect(draftSection(page)).toContainText('Stopped', { timeout: 15_000 });

    await customer.context.close();
    await agent.context.close();
  });
});
