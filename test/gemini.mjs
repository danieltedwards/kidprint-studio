// Describe-it with a fake Gemini API: first model has no free quota, second answers.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const url = 'file://' + process.cwd() + '/dist/kidprint.html';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const design = { name: 'Rocket', fit: process.env.FIT || 'good', kid_message: 'Gemini built a rocket!', objects: [
  { type: 'cylinder', name: 'Body', params: [{ name: 'dia', value: 20 }, { name: 'h', value: 50 }], pos: { x: 0, y: 0, z: 25 }, rot: { x: 0, y: 0, z: 0 }, hole: false, color: 'white' },
  { type: 'cone', name: 'Nose', params: [{ name: 'dia', value: 20 }, { name: 'h', value: 18 }], pos: { x: 0, y: 0, z: 59 }, rot: { x: 0, y: 0, z: 0 }, hole: false, color: 'red' }] };
const log = [];
await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
  const u = route.request().url(); const cors = { 'access-control-allow-origin': '*' };
  if (route.request().method() === 'GET') { log.push('list'); return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ models: [
    { name: 'models/gemini-3.8-flash-tts', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }] }) }); }
  const body = JSON.parse(route.request().postData()); const model = u.match(/models\/([^:]+)/)[1];
  log.push(model + (body.generationConfig.responseJsonSchema ? '+schema' : '') + ' turns=' + body.contents.length + ' parts=' + body.contents[0].parts.map(p => p.inlineData ? p.inlineData.mimeType : 'text').join('+') + (/ONE spool/.test(body.systemInstruction.parts[0].text) ? ' oneSpool' : ''));
  if (model === 'gemini-3.8-flash') return route.fulfill({ status: 429, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { code: 429, message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 0, model: gemini-3.8-flash', status: 'RESOURCE_EXHAUSTED' } }) });
  return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'thinking', thought: true }, { text: JSON.stringify(design) }] }, finishReason: 'STOP' }] }) });
});
await page.goto(url + '#/settings'); await page.waitForSelector('text=AI helper');
await page.screenshot({ path: '/tmp/g0.png', fullPage: true });
await page.fill('input[placeholder^="AIza"]', 'AIzaTEST'); await page.click('section:has-text("AI helper") >> text=Test key');
await page.waitForSelector('text=The key works'); console.log('test ok');
await page.goto(url + '#/ai'); await page.waitForSelector('.ai-input');
const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("📷 Picture")')]); await ch.setFiles('/tmp/pic/rocket.png');
await page.waitForSelector('.ai-file img'); await page.click('button:has-text("✨ Build it")');
await page.waitForSelector('text=Gemini built a rocket', { timeout: 20000 });
await page.fill('.ai-input', 'taller'); await page.click('button:has-text("✨ Change it")'); await page.waitForTimeout(1500);
console.log(log.join(' | ')); console.log('banner visible', await page.locator('text=This is a simple toy version').isVisible()); console.log('errors', errs);
await page.screenshot({ path: '/tmp/g1.png' });
await browser.close();
