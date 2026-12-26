// G-code import: open print files from the home Import button, preview, warnings, save.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 850 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['/tmp/gc/cura.gcode', '/tmp/gc/bambu.gcode'];
for (const f of files) {
  await page.goto('file://' + process.cwd() + '/dist/kidprint.html#/'); await page.waitForSelector('.hero');
  const t = Date.now();
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero >> text=Import STL')]); await ch.setFiles(f);
  await page.waitForSelector('.stats', { timeout: 120000 });
  const name = f.split('/').pop();
  console.log(name, Date.now() - t + 'ms', '|', (await page.locator('.print-side h3').textContent()), '|', await page.locator('.warn-box').allTextContents().then(a => a.map(s => s.slice(0, 60))), '|', (await page.locator('.stats').textContent()).replace(/\s+/g, ' '), '| SD disabled:', await page.locator('text=Save for SD card').isDisabled(), '|', await page.locator('.layer-lbl').textContent());
  await page.screenshot({ path: '/tmp/gc/' + name + '.png' });
}
console.log('errors', errs); await browser.close();
