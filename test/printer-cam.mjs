// Printer page: big camera view and time-left estimate (OctoPrint mocked).
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ipad = process.argv[2] === 'ipad';
const ctx = await browser.newContext(ipad ? { viewport: { width: 810, height: 1080 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } });
const serve = (route, path) => { const f = 'dist/web/' + (path || 'index.html'); if (!fs.existsSync(f)) return route.fulfill({ status: 404 }); route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: f.endsWith('.html') ? 'text/html' : 'image/png' }); };
await ctx.route('http://octopi.local/**', async r => {
  const u = new URL(r.request().url());
  if (u.pathname.startsWith('/plugin/kidprint/data/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  if (u.pathname.startsWith('/plugin/kidprint')) return serve(r, u.pathname.replace(/^\/plugin\/kidprint\/?/, ''));
  if (u.pathname.startsWith('/webcam/')) return r.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync('/tmp/p-color.png') });
  if (u.pathname === '/api/job') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ state: 'Printing', progress: { completion: 0.4, printTimeLeft: 3120 }, job: { file: { name: 'Sweater_Dachshund.gcode' } } }) });
  if (u.pathname === '/api/printer') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"temperature":{"tool0":{"actual":120,"target":120},"bed":{"actual":60,"target":60}}}' });
  r.fulfill({ status: 404 });
});
const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('http://octopi.local/plugin/kidprint/#/settings'); await page.waitForSelector('text=Wireless printing');
await page.fill('input[placeholder="OctoPrint application key"]', 'K'); await page.click('section:has-text("Wireless printing") >> button:text-is("Save")');
await page.evaluate(() => new Promise(res => { const r = indexedDB.open('kidprint'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put({ 'Sweater_Dachshund.gcode': 281 }, 'printEstimates'); t.oncomplete = res; }; }));
await page.goto('http://octopi.local/plugin/kidprint/#/printer'); await page.waitForSelector('text=% done'); await page.waitForTimeout(800);
console.log('status:', await page.locator('p:has-text("% done")').textContent(), '| warm-up note', await page.locator('text=Warming up').count());
const box = await page.locator('.cam').boundingBox(); console.log('camera size', Math.round(box.width), 'x', Math.round(box.height));
await page.screenshot({ path: `/tmp/cam-${ipad ? 'ipad' : 'pc'}.png` });
await page.click('text=⛶ Big view'); await page.waitForTimeout(600);
const b2 = await page.locator('.cam').boundingBox(); console.log('big view', Math.round(b2.width), 'x', Math.round(b2.height));
await page.screenshot({ path: `/tmp/cam-${ipad ? 'ipad' : 'pc'}-big.png` });
await page.click('text=✕ Close'); await page.waitForTimeout(300); console.log('closed', !(await page.locator('.cam-wrap.big').count()));
console.log('errors', errs); await browser.close();
