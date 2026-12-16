// Records the public repo's proof for the sealed tests: round 3's RESULTS.md (the strictest round), its results table,
// all three rounds together, then the per-case list. public/rec/adv-proof.mp4. Run: REC_PORT=9444 node record-github.mjs
// Signed out of GitHub, and the recording starts below the file's latest-commit bar, so no account or author line is shown.
import { open, record, pause } from './lib.mjs';

const REPO = 'https://github.com/PRIEST099/the-advocate';
const SHOT = process.env.SHOT_DIR || '/tmp';
const { ctx, page } = await open({ site: false });
page.setDefaultTimeout(45000);
const smooth = (y) => page.evaluate((v) => window.scrollTo({ top: v, behavior: 'smooth' }), y);
const topOf = (loc, off = 120) => loc.evaluate((el, o) => el.getBoundingClientRect().top + window.scrollY - o, off);
try {
  await page.goto(`${REPO}/blob/main/apps/advocate/evaluation/fos3/RESULTS.md`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const results = page.getByRole('heading', { name: 'Results', exact: true }).first();
  await results.waitFor({ timeout: 60000 });
  if (await page.getByRole('link', { name: 'Sign in' }).count() === 0) throw new Error('GitHub looks signed in; not recording');
  await pause(2500);
  // Start on the opening paragraph, below the latest-commit bar.
  const h1 = page.getByRole('heading', { name: /Sealed outside test 3/ }).first();
  await page.evaluate((v) => window.scrollTo(0, v), await topOf(h1, 90));
  await pause(1200);
  const rec = await record(ctx, page, 'adv-proof');
  rec.mark('intro');
  await pause(3500);
  rec.mark('results');
  await smooth(await topOf(results));
  await pause(5000);
  rec.mark('together');
  await smooth(await topOf(page.getByRole('heading', { name: 'All three sealed tests together' }).first()));
  await pause(5500);
  rec.mark('cases');
  await smooth(await topOf(page.getByRole('heading', { name: 'Every case' }).first()));
  await pause(4500);
  rec.mark('end');
  await page.screenshot({ path: `${SHOT}/adv-proof.png` });
  await rec.stop();
  console.log('DONE');
} catch (e) {
  console.error('FAILED:', e.message.split('\n')[0]);
  await page.screenshot({ path: `${SHOT}/adv-proof-fail.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await ctx.close();
}
