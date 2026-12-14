import { Browser, Page, expect } from '@playwright/test';

export function copilotPanel(page: Page) {
  return page.getByRole('complementary', { name: 'Copilot panel' });
}

export function draftSection(page: Page) {
  return copilotPanel(page).locator('section[aria-labelledby="draft-title"]');
}

export function analysisSection(page: Page) {
  return copilotPanel(page).locator('section[aria-labelledby="analysis-title"]');
}

export async function openAgent(page: Page, conversationId: string): Promise<void> {
  await page.goto(`/agent/${conversationId}`);
  await expect(copilotPanel(page)).toBeVisible();

  // A cold dev proxy can fail the first inbox request; the store retries once, and the
  // explicit retry button keeps the page recoverable either way.
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  if (await retry.isVisible().catch(() => false)) {
    await retry.click();
  }

  const inboxItem = page.getByRole('list', { name: 'Conversations' }).locator('li').first();
  await expect(inboxItem).toBeVisible({ timeout: 20_000 });
}

export async function sendCustomerMessage(page: Page, text: string): Promise<void> {
  const composer = page.getByLabel('Message support');
  await composer.fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(composer).toHaveValue('');
}

export async function sendAgentReply(page: Page, text: string): Promise<void> {
  const composer = page.getByLabel('Reply to the customer');
  await composer.fill(text);
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(composer).toHaveValue('');
}

export async function waitForFirstPartialDraft(page: Page, minLength = 20): Promise<void> {
  const draft = draftSection(page);
  await expect(draft.getByRole('button', { name: 'Stop' })).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(
      async () => {
        const text = await draft.locator('.prose').innerText().catch(() => '');
        return text.trim().length;
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(minLength);
}

export async function newAgentPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  return { context, page };
}

export async function newCustomerPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 960, height: 900 } });
  const page = await context.newPage();
  return { context, page };
}
