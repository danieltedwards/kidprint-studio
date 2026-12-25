// Picture to 3D in the browser: PNG and PDF, all three kinds, save, print one color laid flat.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const url = 'file://' + process.cwd() + '/dist/kidprint.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ipad = process.argv[2] === 'ipad';
const ctx = await browser.newContext(ipad ? { viewport: { width: 810, height: 1080 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(url); await page.waitForSelector('.hero', { timeout: 20000 });
await page.click('.hero >> text=Picture to 3D'); await page.waitForSelector('text=Pick a picture');
const pickFile = async (sel, file) => { const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click(sel)]); await ch.setFiles(file); };
await pickFile('text=📷 Pick a picture', '/tmp/pic/rocket.pdf');
await page.waitForSelector('text=What should it be?', { timeout: 20000 }).catch(e => { console.log('ERRS', errs); throw e; });
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/p-pdf-flat.png' });
console.log('pdf opened');
for (const kind of ['Cut-out shape', 'Light picture', 'Color puzzle']) {
  await page.click('button.choice:has-text("' + kind + '")');
  const t0 = Date.now();
  await page.click('text=✨ Make it 3D'); await page.waitForSelector('text=Open in designer', { timeout: 30000 });
  await page.waitForTimeout(400);
  console.log(kind, Date.now() - t0, 'ms |', (await page.locator('.pic-done p').first().textContent()), '|', await page.locator('.pic-view').getAttribute('data-size'));
  await page.screenshot({ path: `/tmp/p-${kind.split(' ')[0].toLowerCase()}.png` });
}
await pickFile('text=Other picture', '/tmp/pic/rocket.png');
await page.waitForTimeout(300);
await page.click('text=✨ Make it 3D'); await page.waitForSelector('text=Print it!');
console.log('png puzzle |', await page.locator('.pic-done p').first().textContent());
await page.click('text=🖨️ Print it!'); await page.waitForSelector('.modal >> text=Name your project');
console.log('suggested', await page.locator('.modal input').inputValue());
await page.click('.modal >> text=OK');
await page.waitForSelector('text=Which pieces?', { timeout: 20000 }); await page.waitForTimeout(800);
const on = await page.locator('.color-pick .choice.on').textContent();
console.log('print page: default pick', on, '| flat note', await page.locator('text=set down flat').count(), '|', await page.locator('.print-side p.muted').nth(1).textContent());
await page.screenshot({ path: '/tmp/p-print.png' });
// pick a piece color (not the base) and slice
await page.locator('.color-pick .choice').nth(2).click(); await page.waitForTimeout(800);
console.log('picked', await page.locator('.color-pick .choice.on').textContent(), '| flat note', await page.locator('text=set down flat').count());
await page.click('button.go:has-text("print file")'); await page.waitForSelector('text=Save for SD card', { timeout: 60000 });
console.log('sliced:', await page.locator('.stats').textContent());
await page.screenshot({ path: '/tmp/p-sliced.png' });
console.log('errors', errs); await browser.close();
