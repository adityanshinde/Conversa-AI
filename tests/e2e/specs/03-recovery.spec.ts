import { expect, test } from '@playwright/test';
import { analysisSection, draftSection, newAgentPage, openAgent } from './helpers';

async function currentDraftRequest(page: import('@playwright/test').Page, conversationId: string) {
  return page.route(`**/api/conversations/${conversationId}/copilot/draft`, async (route) => {
    const body = route.request().postDataJSON() as { requestId: string; revision: number };
    const delta = {
      type: 'delta',
      requestId: body.requestId,
      revision: body.revision,
      text: 'Partial suggestion that never finished.',
    };

    // A 200 response whose body ends without a done event = disconnected stream.
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
      body: `data: ${JSON.stringify(delta)}\n\n`,
    });
  });
}

test.describe('recovery paths', () => {
  test('stream interrupted before done keeps partial text with a warning', async ({ browser }) => {
    const agent = await newAgentPage(browser);
    const page = agent.page;

    await currentDraftRequest(page, 'refund-r104');
    await openAgent(page, 'refund-r104');

    await page.getByLabel('Reply to the customer').fill('Typed before the stream started.');
    await draftSection(page).getByRole('button', { name: 'Generate suggestion' }).click();

    await expect(draftSection(page)).toContainText('Interrupted', { timeout: 20_000 });
    await expect(draftSection(page)).toContainText('Partial suggestion that never finished.');
    await expect(draftSection(page)).toContainText('connection closed');
    await expect(page.getByLabel('Reply to the customer')).toHaveValue(
      'Typed before the stream started.',
    );

    await agent.context.close();
  });

  test('HTTP 429 on analysis keeps chat usable and preserves the reply', async ({ browser }) => {
    const agent = await newAgentPage(browser);
    const page = agent.page;

    await page.route('**/api/conversations/login-l411/copilot/analysis', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/problem+json',
        body: JSON.stringify({ title: 'Too many requests', status: 429, detail: 'Analysis rate limited' }),
      }),
    );

    await openAgent(page, 'login-l411');
    await expect(analysisSection(page)).toContainText('Analysis unavailable', { timeout: 20_000 });
    await expect(analysisSection(page)).toContainText('Chat and manual replies still work.');

    const composer = page.getByLabel('Reply to the customer');
    await composer.fill('You can request a fresh reset link here.');
    await page.getByRole('button', { name: 'Send reply' }).click();

    await expect(
      page.locator('li', { hasText: 'You can request a fresh reset link here.' }),
    ).toHaveCount(1, { timeout: 20_000 });

    await agent.context.close();
  });

  test('failed send retries with the same id and creates one row', async ({ browser }) => {
    const agent = await newAgentPage(browser);
    const page = agent.page;

    let attempts = 0;
    await page.route('**/api/conversations/login-l411/messages', async (route) => {
      if (route.request().method() === 'POST' && attempts++ === 0) {
        await route.fulfill({ status: 500, body: 'simulated outage' });
        return;
      }
      await route.continue();
    });

    await openAgent(page, 'login-l411');

    const text = `Retry test ${Date.now()}`;
    const composer = page.getByLabel('Reply to the customer');
    await composer.fill(text);
    await page.getByRole('button', { name: 'Send reply' }).click();

    const bubble = page.getByRole('log').locator('li', { hasText: text });
    await expect(bubble).toHaveCount(1);
    await expect(bubble).toContainText('Not delivered', { timeout: 20_000 });

    // Composer text is preserved on failure.
    await expect(composer).toHaveValue(text);

    await bubble.getByRole('button', { name: 'Retry delivery' }).click();
    await expect(bubble).not.toContainText('Not delivered', { timeout: 20_000 });

    // Wait until the retried send is persisted, then confirm it exists exactly once.
    await expect
      .poll(
        async () => {
          const response = await page.request.get('/api/conversations/login-l411/messages', {
            headers: { 'cache-control': 'no-store' },
          });
          const history = (await response.json()) as { messages: { text: string }[] };
          return history.messages.filter((message) => message.text === text).length;
        },
        { timeout: 20_000 },
      )
      .toBe(1);

    const response = await page.request.get('/api/conversations/login-l411/messages', {
      headers: { 'cache-control': 'no-store' },
    });
    const history = (await response.json()) as { messages: { text: string }[] };
    expect(history.messages.filter((message) => message.text === text)).toHaveLength(1);
    await expect(bubble).toHaveCount(1);

    await agent.context.close();
  });

  test('realtime reconnects after the browser goes offline', async ({ browser }) => {
    const agent = await newAgentPage(browser);
    const page = agent.page;

    await openAgent(page, 'billing-b302');
    const live = page.getByText('Live', { exact: true });
    await expect(live).toBeVisible({ timeout: 20_000 });

    await agent.context.setOffline(true);
    // The client detects the missing keep-alive and moves out of the live state.
    await expect(live).toBeHidden({ timeout: 45_000 });

    await agent.context.setOffline(false);
    await expect(live).toBeVisible({ timeout: 45_000 });

    // The workspace still sends and receives after reconnecting, without duplicates.
    const text = `Billing follow-up ${Date.now()}`;
    await page.getByLabel('Reply to the customer').fill(text);
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByRole('log').locator('li', { hasText: text })).toHaveCount(1, { timeout: 20_000 });

    await agent.context.close();
  });
});


