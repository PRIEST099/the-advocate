// Fair Outcomes on production 3.9.0, every tab: outcomes, clauses, backtest, wording changes, vulnerable customers,
// board pack. public/rec/adv-outcomes.mp4 (+ .json marks). Read-only: it only switches tabs. Run after walk steps 2 to 5
// (CLM-1 settled, CLM-2 declined), so the figures match the video and JUDGES.md:
//   REC_PORT=9444 REC_SITE=https://advocate-walk-dec9.atlassian.net REC_ENV=1a109a62-554e-4cac-a356-1167468c34b1 node record-outcomes.mjs
import { open, record, click, pause, SITE } from './lib.mjs';

const SHOT = process.env.SHOT_DIR || '/tmp';
const ENV = process.env.REC_ENV || 'b8fd0a02-cc6b-4803-845b-8be122b58b19';
const OUTCOMES = `${SITE}/jira/servicedesk/projects/CLM/apps/2f229906-37a4-43bd-8f60-4980aec7405c/${ENV}`;
const { ctx, page } = await open();
page.setDefaultTimeout(45000);
const tab = (name) => page.getByRole('tab', { name, exact: true }).first();
try {
  await page.goto(OUTCOMES, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const b = page.getByRole('button', { name: 'Collapse sidebar' });
  if (await b.count()) await b.first().click().catch(() => {});
  await tab('Backtest').waitFor({ timeout: 90000 });
  // Park the mouse over the page content, so the collapsed sidebar's hover flyout stays shut.
  await page.mouse.move(820, 330, { steps: 5 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await pause(3000);
  const rec = await record(ctx, page, 'adv-outcomes');
  rec.mark('outcomes');
  await pause(4000);
  await click(page, tab('Clauses'), { after: 3500 });
  rec.mark('backtest');
  await click(page, tab('Backtest'), { after: 1200 });
  await page.getByText(/overturned flagged/).first().waitFor({ timeout: 60000 });
  await pause(3500);
  rec.mark('wording');
  await click(page, tab('Wording changes'), { after: 1200 });
  await page.getByText(/Wording changes in home-plus/).first().waitFor({ timeout: 60000 });
  await pause(4500);
  rec.mark('vulnerable');
  await click(page, tab('Vulnerable customers'), { after: 1200 });
  await page.getByText(/Customers flagged as possibly vulnerable, and everyone else/).first().waitFor({ timeout: 60000 });
  await pause(5000);
  rec.mark('boardpack');
  await click(page, tab('Board pack'), { after: 3500 });
  rec.mark('end');
  await page.screenshot({ path: `${SHOT}/adv-outcomes-rec.png` });
  await rec.stop();
  console.log('DONE');
} catch (e) {
  console.error('FAILED:', e.message.split('\n')[0]);
  await page.screenshot({ path: `${SHOT}/adv-outcomes-fail.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await ctx.close();
}
