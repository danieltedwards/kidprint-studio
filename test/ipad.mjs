import { chromium, devices } from '/opt/node-tools/node_modules/playwright/index.mjs';
const KEY = (await import('fs')).readFileSync('/tmp/apikey', 'utf8').trim();
const base = 'http://127.0.0.1:5055/plugin/kidprint/';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
async function run(orient) {
  const dev = { ...devices['iPad (gen 7)'] };
  dev.viewport = orient === 'portrait' ? { width: 810, height: 1080 } : { width: 1080, height: 810 };
  const ctx = await browser.newContext({ ...dev, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(orient + ' pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(orient + ' ' + m.text()); });
  await page.goto(base); await page.waitForSelector('.hero');
  await page.screenshot({ path: `/tmp/ip-${orient}-home.png` });
  await page.tap('.top >> text=Grown-ups'); await page.waitForSelector('text=Wireless printing');
  await page.fill('input[type=password]', KEY);
  await page.tap('button:text-is("Save")'); await page.waitForTimeout(500);
  await page.tap('text=Test connection'); await page.waitForTimeout(1500);
  console.log(orient, 'test:', await page.locator('.panel >> nth=1 >> .muted >> nth=-1').textContent());
  await page.tap('.top >> text=Home'); await page.waitForSelector('.hero');
  await page.tap('.card.tpl >> text=Floating Boat'); await page.waitForSelector('.designer canvas'); await page.waitForTimeout(800);
  await page.tap('.pal[title=Star]'); await page.waitForTimeout(500);
  await page.screenshot({ path: `/tmp/ip-${orient}-design.png` });
  // tap on empty canvas to deselect
  const box = await page.locator('.viewport canvas').boundingBox();
  await page.touchscreen.tap(box.x + 30, box.y + box.height - 120); await page.waitForTimeout(300);
  await page.tap('text=Print it!'); await page.waitForSelector('button.go:has-text("print file")');
  await page.tap('button.go:has-text("print file")'); await page.waitForSelector('text=Save for SD card', { timeout: 60000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/tmp/ip-${orient}-print.png` });
  await page.tap('text=Send to printer, start later'); await page.waitForTimeout(2000);
  console.log(orient, 'toast:', await page.locator('#toast').textContent());
  await ctx.close();
}
await run('landscape'); await run('portrait');
console.log(errs.join('\n'));
await browser.close();
