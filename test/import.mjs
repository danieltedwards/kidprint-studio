import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const url = 'file://' + process.cwd() + '/dist/kidprint.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ipad = process.argv[2] === 'ipad';
const ctx = await browser.newContext(ipad ? { viewport: { width: 810, height: 1080 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(url); await page.waitForSelector('.hero', { timeout: 20000 });
await page.screenshot({ path: '/tmp/i0.png' });
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero >> text=Import STL')]);
await chooser.setFiles('/tmp/nasa/Wrench_Wrench.stl');
await page.waitForSelector('.modal >> text=Name your project');
console.log('suggested name', await page.locator('.modal input').inputValue());
await page.fill('.modal input', 'Space Wrench'); await page.click('.modal >> text=OK');
await page.waitForSelector('.designer canvas'); await page.waitForTimeout(1200);
console.log('project', await page.locator('.proj-name').first().textContent(), await page.locator('.size-readout').textContent());
await page.click('text=My projects'); await page.waitForSelector('.hero');
await page.click('.hero >> text=Find designs'); await page.waitForSelector('.lib-search');
await page.screenshot({ path: '/tmp/i1.png' });
await page.fill('.lib-search', 'flexi dragon');
for (const s of ['Printables', 'Thingiverse']) {
  const [pop] = await Promise.all([ctx.waitForEvent('page'), page.click('text=Search ' + s)]);
  console.log(s, pop.url()); await pop.close();
}
console.log('errors', errs); await browser.close();
