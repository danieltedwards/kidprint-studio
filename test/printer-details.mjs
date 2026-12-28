// Printer page "All the details" against a real OctoPrint (virtual printer). Needs KEY.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const O = process.env.OP || 'http://127.0.0.1:5055', KEY = process.env.KEY;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(O + '/plugin/kidprint/#/settings'); await page.waitForSelector('text=Wireless printing', { timeout: 30000 });
await page.fill('input[placeholder="OctoPrint application key"]', KEY); await page.click('section:has-text("Wireless printing") >> button:text-is("Save")');
await page.goto(O + '/plugin/kidprint/#/'); await page.waitForSelector('.hero');
const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero >> text=Import STL')]); await ch.setFiles(process.env.GC || '/mnt/project-files/kidprint-studio/prints/Longtail_Dog.gcode');
await page.waitForSelector('.stats', { timeout: 60000 }); await page.click('text=📡 Send to printer & start');
await page.waitForURL(/#\/printer/, { timeout: 30000 }); await page.waitForTimeout(3000);
console.log('summary visible, closed:', await page.locator('details.details-panel').evaluate(d => !d.open));
await page.click('details.details-panel > summary'); await page.waitForTimeout(12000);
const txt = (await page.locator('.details-body').textContent()).replace(/\s+/g, ' ');
console.log(txt.slice(0, 1500));
await page.locator('details.details-panel').screenshot({ path: '/tmp/gc/details.png' });
await page.reload(); await page.waitForTimeout(3000); console.log('stays open after reload:', await page.locator('details.details-panel').evaluate(d => d.open));
console.log('errors', errs); await browser.close();
