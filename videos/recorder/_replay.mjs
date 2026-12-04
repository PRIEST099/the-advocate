import { open, SITE } from './lib.mjs';
const { ctx, page } = await open();
await page.goto(`${SITE}/jira/settings/apps/2f229906-37a4-43bd-8f60-4980aec7405c/b8fd0a02-cc6b-4803-845b-8be122b58b19`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.getByRole('tab', { name: 'Terms' }).click({ timeout: 90000 });
await page.getByRole('button', { name: 'Replay the demo from the start', exact: true }).click({ timeout: 60000 });
await page.getByText('The demo starts again').first().waitFor({ timeout: 120000 });
console.log('replayed');
await ctx.close();
