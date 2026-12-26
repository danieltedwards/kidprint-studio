// Website copy (https, GitHub Pages) -> Pi copy (http) hand-off, with OctoPrint mocked.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const errs = [], log = [];
const serve = (route, path) => { const f = 'dist/web/' + (path || 'index.html'); if (!fs.existsSync(f)) return route.fulfill({ status: 404 }); route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: f.endsWith('.html') ? 'text/html' : f.endsWith('.png') ? 'image/png' : 'application/json' }); };
await ctx.route('https://danieltedwards.github.io/kidprint-studio/**', r => serve(r, new URL(r.request().url()).pathname.replace('/kidprint-studio/', '')));
await ctx.route('http://octopi.local/**', async r => {
  const u = new URL(r.request().url()), m = r.request().method();
  if (u.pathname.startsWith('/plugin/kidprint/data/')) { log.push(m + ' ' + u.pathname.split('/').slice(4, 5).join('') + ' key=' + r.request().headers()['x-api-key']); return r.fulfill({ status: 200, contentType: 'application/json', body: m === 'GET' ? '[]' : '{}' }); }
  if (u.pathname.startsWith('/plugin/kidprint')) return serve(r, u.pathname.replace(/^\/plugin\/kidprint\/?/, ''));
  if (u.pathname === '/api/files/local') { const b = r.request().postData() || ''; log.push('UPLOAD key=' + r.request().headers()['x-api-key'] + ' print=' + /name="print"\r\n\r\ntrue/.test(b) + ' file=' + (b.match(/filename="([^"]+)"/) || [])[1] + ' bytes=' + b.length); return r.fulfill({ status: 201, contentType: 'application/json', body: '{"done":true}' }); }
  if (u.pathname === '/api/connection') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"current":{"state":"Operational"}}' });
  if (u.pathname === '/api/job') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ state: 'Printing', progress: { completion: 1 }, job: { file: { name: 'x' } } }) });
  if (u.pathname === '/api/printer') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"temperature":{"tool0":{"actual":200,"target":215}}}' });
  r.fulfill({ status: 404 });
});
const page = await ctx.newPage();
page.on('pageerror', e => errs.push('site: ' + e.message));
ctx.on('page', p => p.on('pageerror', e => errs.push('pi: ' + e.message)));
await page.goto('https://danieltedwards.github.io/kidprint-studio/#/settings'); await page.waitForSelector('text=Wireless printing');
console.log('site note shown', await page.locator('text=opens KidPrint on the Pi in a new tab').count());
await page.fill('input[placeholder="OctoPrint application key"]', 'KEY123'); await page.click('section:has-text("Wireless printing") >> button:text-is("Save")');
await page.goto('https://danieltedwards.github.io/kidprint-studio/#/'); await page.waitForSelector('.hero');
await page.click('text=Gear Ratio Machine'); await page.waitForSelector('.designer canvas'); await page.waitForTimeout(800);
await page.click('text=Print it!'); await page.waitForSelector('button.go:has-text("print file")', { timeout: 20000 });
await page.click('button.go:has-text("print file")'); await page.waitForSelector('text=Save for SD card', { timeout: 120000 });
const [pi] = await Promise.all([ctx.waitForEvent('page'), page.click('text=📡 Send to printer & start')]);
await page.waitForSelector('#toast:has-text("Printing")', { timeout: 40000 }).catch(() => {});
console.log('site toast:', await page.locator('#toast').textContent());
await pi.waitForURL(/#\/printer/, { timeout: 15000 }).catch(() => {});
await pi.waitForTimeout(1500);
console.log('pi tab:', pi.url(), '|', (await pi.locator('main').textContent()).slice(0, 80));
await pi.screenshot({ path: '/tmp/h-pi.png' });
console.log(log.join('\n'));
// the Pi copy now has the project and the key
await pi.goto('http://octopi.local/plugin/kidprint/#/'); await pi.waitForSelector('.hero');
console.log('pi projects:', await pi.locator('.proj .name, .card h3').allTextContents().catch(() => []));
console.log('errors', errs); await browser.close();
