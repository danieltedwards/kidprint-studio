// Describe-it flow with a fake Claude answer (no real API call).
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const url = 'file://' + process.cwd() + '/dist/kidprint.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const portrait = process.argv[2] === 'ipad';
const page = await browser.newPage(portrait ? { viewport: { width: 810, height: 1080 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
const rocket = { name: 'Rocket', kid_message: 'Here is your rocket! Three fins spread out make it stand steady, like a tripod.', objects: [
  { type: 'cylinder', name: 'Body', params: [{ name: 'dia', value: 20 }, { name: 'h', value: 50 }], pos: { x: 0, y: 0, z: 30 }, rot: { x: 0, y: 0, z: 0 }, hole: false, color: 'white' },
  { type: 'cone', name: 'Nose', params: [{ name: 'dia', value: 20 }, { name: 'h', value: 18 }], pos: { x: 0, y: 0, z: 64 }, rot: { x: 0, y: 0, z: 0 }, hole: false, color: 'red' },
  ...[0, 120, 240].map(a => ({ type: 'box', name: 'Fin', params: [{ name: 'w', value: 14 }, { name: 'd', value: 2 }, { name: 'h', value: 20 }], pos: { x: 14 * Math.cos(a * Math.PI / 180), y: 14 * Math.sin(a * Math.PI / 180), z: 10 }, rot: { x: 0, y: 0, z: a }, hole: false, color: 'blue' })),
  { type: 'cylinder', name: 'Window', params: [{ name: 'dia', value: 8 }, { name: 'h', value: 4 }], pos: { x: 0, y: -10, z: 40 }, rot: { x: 90, y: 0, z: 0 }, hole: true, color: 'gray' },
  { type: 'banana', name: 'Bad', params: [], pos: { x: 0, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 }, hole: false, color: 'red' }] };
let calls = 0, lastBody;
await page.route('https://api.anthropic.com/**', async (route) => {
  calls++; lastBody = JSON.parse(route.request().postData());
  const d = calls === 1 ? rocket : { ...rocket, kid_message: 'Now it is purple!', objects: rocket.objects.map(o => ({ ...o, color: o.color === 'white' ? 'purple' : o.color })) };
  await new Promise(r => setTimeout(r, 500));
  await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(d) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
});
await page.goto(url); await page.waitForSelector('.hero', { timeout: 20000 });
await page.click('.ai-btn'); await page.waitForSelector('.ai-page');
await page.screenshot({ path: '/tmp/a0.png' });
console.log('no key:', await page.locator('.warn-box').count());
await page.goto(url + '#/settings'); await page.waitForSelector('text=AI helper');
await page.selectOption('select:has(option[value=claude])', 'claude'); await page.fill('input[placeholder^="sk-ant"]', 'sk-ant-test'); await page.click('section:has(input[placeholder^="sk-ant"]) >> button:text-is("Save")'); await page.waitForSelector('text=Describe it is ready');
await page.goto(url + '#/ai'); await page.waitForSelector('.ai-input');
await page.fill('.ai-input', 'a rocket with three fins'); await page.click('button:has-text("✨ Build it")'); await page.waitForTimeout(4000); console.log('bubble', await page.locator('.ai-bubble').textContent(), calls, errs);
await page.waitForSelector('text=Here is your rocket', { timeout: 20000 }); await page.waitForTimeout(500);
await page.screenshot({ path: '/tmp/a1.png' });
console.log('req model', lastBody.model, 'fallbacks', lastBody.fallbacks, 'effort', lastBody.output_config?.effort, 'msgs', lastBody.messages.length);
await page.fill('.ai-input', 'make it purple'); await page.click('button:has-text("✨ Change it")');
await page.waitForSelector('text=Now it is purple', { timeout: 20000 }); await page.waitForTimeout(400);
console.log('second request msgs', lastBody.messages.length, lastBody.messages.map(m => m.role).join(','));
await page.screenshot({ path: '/tmp/a2.png' });
await page.click('text=🎨 Open in designer'); await page.waitForSelector('.designer canvas'); await page.waitForTimeout(800);
console.log('parts', await page.locator('.part').count(), await page.locator('.save-state').textContent());
await page.click('text=🪄 Ask AI'); await page.waitForSelector('.ai-input'); await page.waitForTimeout(600);
await page.screenshot({ path: '/tmp/a3.png' });
await page.fill('.ai-input', 'taller'); await page.click('button:has-text("✨ Change it")'); await page.waitForSelector('text=Now it is purple', { timeout: 20000 });
console.log('edit first msg starts', lastBody.messages[0].content.slice(0, 40));
await page.click('button:has-text("🖨️ Print it!")'); await page.waitForSelector('button.go:has-text("print file")', { timeout: 20000 });
await page.click('button.go:has-text("print file")'); await page.waitForSelector('text=Save for SD card', { timeout: 120000 });
console.log('sliced ok'); console.log('errors:', errs);
await browser.close();
