import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const url = 'file://' + process.cwd() + '/dist/kidprint.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const touch = process.argv[2] === 'ipad';
const page = await browser.newPage(touch ? { viewport: { width: 1080, height: 810 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } : { viewport: { width: 1366, height: 768 } });
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(url);
await page.waitForSelector('.hero', { timeout: 20000 });
await page.click('.hero-btn'); await page.click('.modal >> text=OK');
await page.waitForSelector('.designer canvas');
await page.click('.pal >> nth=0');
await page.waitForTimeout(600);
const box = await page.locator('.viewport canvas').boundingBox();
const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
await page.screenshot({ path: '/tmp/u1.png' });
const pos = async () => [await page.locator('.xyz input.num >> nth=2').inputValue(),await page.locator('.xyz input.num >> nth=0').inputValue(), await page.locator('.xyz input.num >> nth=1').inputValue()];
console.log('pos before', await pos(), await page.locator('.view-hint').textContent());
// drag the block body (slightly below center to avoid the lift arrow)
await page.mouse.move(cx + 60, cy + 40); await page.waitForTimeout(100); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(cx + 60 + i * 12, cy + 40 + i * 4);
await page.mouse.up();
await page.waitForTimeout(300);
console.log('pos after drag', await pos());
await page.screenshot({ path: '/tmp/u2.png' });
await page.click('text=⤢ Size');
await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/u3.png' });
console.log('hint', await page.locator('.view-hint').textContent());
// find the blue (+Z) scale handle: scan up from center for the cube
const shot = async () => page.screenshot({ path: '/tmp/u4.png' });
const params = async () => Promise.all([0,1,2].map(i => page.locator('.side input.num >> nth=' + i).inputValue()));
console.log('params before', await params());
// drag white center cube outward (uniform)  -- center of block
await page.mouse.move(840, 441); await page.waitForTimeout(100); await page.mouse.down();
for (let i = 1; i <= 10; i++) { await page.mouse.move(840 + i * 6, 441 + i * 2); if (i === 5) await page.screenshot({ path: '/tmp/u5.png' }); }
console.log('hint while dragging', await page.locator('.view-hint').textContent());
await page.mouse.up(); await page.waitForTimeout(400);
console.log('params after', await params(), 'z', await page.locator('.xyz input.num >> nth=2').inputValue());
await page.screenshot({ path: '/tmp/u6.png' });
// cylinder: should stay round
await page.click('.pal >> nth=1'); await page.waitForTimeout(400); await page.click('text=⤢ Size'); await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/u7.png' });

console.log(errs.join('\n'));
await browser.close();
