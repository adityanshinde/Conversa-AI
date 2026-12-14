import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../../../docs/screenshots');
fs.mkdirSync(out, { recursive: true });

const agentUrl = 'http://127.0.0.1:4200/agent/refund-r104';
const customerUrl = 'http://127.0.0.1:4200/customer/refund-r104';

const browser = await chromium.launch();

const agentContext = await browser.newContext({ viewport: { width: 1440, height: 960 } });
const agent = await agentContext.newPage();
await agent.goto(agentUrl);
await agent.getByRole('complementary', { name: 'Copilot panel' }).waitFor();
await agent
  .locator('section[aria-labelledby="draft-title"]')
  .getByText('Complete')
  .waitFor({ timeout: 90_000 });
await agent.waitForTimeout(600);
await agent.screenshot({ path: path.join(out, 'agent-workspace.png') });

const timing = await agent
  .locator('section[aria-labelledby="draft-title"]')
  .innerText()
  .then((text) =>
    text
      .split('\n')
      .filter((line) => line.includes('first token'))
      .join(' ')
      .trim(),
  );

const mode = await agent.locator('header').first().innerText();

const customerContext = await browser.newContext({ viewport: { width: 960, height: 900 } });
const customer = await customerContext.newPage();
await customer.goto(customerUrl);
await customer.getByRole('log').waitFor();
await customer.waitForTimeout(600);
await customer.screenshot({ path: path.join(out, 'customer-view.png') });

const narrowContext = await browser.newContext({ viewport: { width: 414, height: 896 } });
const narrow = await narrowContext.newPage();
await narrow.goto(agentUrl);
await narrow.getByRole('region', { name: 'Conversation' }).waitFor();
await narrow.waitForTimeout(800);
await narrow.screenshot({ path: path.join(out, 'agent-narrow.png') });

console.log(JSON.stringify({ timing, mode: mode.replace(/\n/g, ' | ') }, null, 2));
await browser.close();
