// 3MF import: standard file (inch units, colors) and Bambu-style (parts in separate files, extruder colors).
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 800 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('file://' + process.cwd() + '/dist/kidprint.html'); await page.waitForSelector('.hero');
for (const f of (process.argv.slice(2).length ? process.argv.slice(2) : ['/tmp/3mf/simple.3mf', '/tmp/3mf/bambu.3mf'])) {
  await page.goto('file://' + process.cwd() + '/dist/kidprint.html#/'); await page.waitForSelector('.hero');
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero >> text=Import STL')]); await ch.setFiles(f);
  await page.waitForSelector('.modal >> text=Name your project', { timeout: 30000 }); await page.click('.modal >> text=OK');
  await page.waitForSelector('.designer canvas'); await page.waitForTimeout(1200);
  const info = await page.evaluate(async () => { const id = location.hash.split('/')[2]; return new Promise(res => { const r = indexedDB.open('kidprint'); r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').get(id); q.onsuccess = () => res(q.result.objects.map(o => `${o.name} ${o.color} pos ${o.pos.map(v => v.toFixed(1)).join(',')}`)); }; }); });
  console.log(f.split('/').pop(), '|', info.join(' | '), '|', await page.locator('.size-readout').textContent());
  await page.screenshot({ path: '/tmp/3mf/' + f.split('/').pop() + '.png' });
}
console.log('errors', errs); await browser.close();
