import { detailsPanel } from './details.js';
import { openGcode } from './gcodepage.js';
import './style.css';
import Module from 'manifold-3d/manifold.js';
import wasmBinary from 'manifold-3d/manifold.wasm';
import workerSource from 'worker-source';
import { initShapes } from './shapes.js';
import { initScene, newObject } from './scene.js';
import { TEMPLATES } from './templates.js';
import { openDesigner, renderThumb } from './designer.js';
import { openPrint } from './printpage.js';
import { openAI } from './aipage.js';
import { openPicture } from './picturepage.js';
import { receivePage, needsHandoff, piAppUrl } from './handoff.js';
import { initPicture } from './picture.js';
import { openLibrary, importToNewProject } from './librarypage.js';
import { MODEL as AI_MODEL, geminiModels } from './ai.js';
import { LEARN } from './learn.js';
import { h, toast, modal, download, fmtDate, ask } from './ui.js';
import * as S from './store.js';
import * as OP from './octoprint.js';
import { defaultSettings, MATERIALS } from './slicer.js';

const app = document.getElementById('app');
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
// stop pinch-zooming the whole page on iPad (the 3D view has its own pinch zoom)
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => { if (!e.target.closest('input,textarea')) e.preventDefault(); }, { passive: false });
let cleanup = null;

// ---------- slicing worker ----------
let worker, jobId = 0; const jobs = {};
function getWorker() {
  if (worker) return worker;
  worker = new Worker(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })));
  worker.postMessage({ type: 'init', wasmBinary: wasmBinary.slice() });
  worker.onmessage = (e) => {
    const j = jobs[e.data.id]; if (!j) return;
    if (e.data.progress != null) j.progress(e.data.progress);
    else { delete jobs[e.data.id]; e.data.error ? j.reject(new Error(e.data.error)) : j.resolve(e.data.result); }
  };
  return worker;
}
function sliceInWorker(mesh, settings, progress) {
  return new Promise((resolve, reject) => {
    const id = ++jobId; jobs[id] = { resolve, reject, progress };
    getWorker().postMessage({ type: 'slice', id, mesh, settings });
  });
}

// ---------- pages ----------
function nav(hash) { if (location.hash === hash) route(); else location.hash = hash; }

async function route() {
  if (cleanup) { const c = cleanup; cleanup = null; await c(); }
  const [, page, id] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  try {
    if ((page === 'design' || page === 'print' || page === 'ai' || page === 'picture') && !hasWebGL) { noWebGL(); return; }
    if (page === 'ai') { cleanup = await openAI(app, nav, id); return; }
    if (page === 'picture') { cleanup = await openPicture(app, nav); return; }
    if (page === 'receive') { cleanup = receivePage(app, nav); return; }
    if (page === 'gcode') { if (!hasWebGL) { noWebGL(); return; } cleanup = await openGcode(app, nav); return; }
    if (page === 'design') { const p = await S.getProject(id); if (!p) return nav('#/'); cleanup = await openDesigner(app, p, nav); }
    else if (page === 'print') { const p = await S.getProject(id); if (!p) return nav('#/'); cleanup = await openPrint(app, p, nav, sliceInWorker); }
    else if (page === 'library') cleanup = await openLibrary(app, nav, topbar);
    else if (page === 'learn') learnPage(id);
    else if (page === 'settings') await settingsPage();
    else if (page === 'printer') cleanup = await printerPage();
    else { await dashboard(); fillTemplateThumbs(); }
  } catch (e) { console.error(e); app.replaceChildren(h('div', { class: 'page' }, h('h2', {}, 'Oops, something went wrong.'), h('pre', {}, String(e.stack || e)), h('button', { class: 'btn', onclick: () => nav('#/') }, 'Home'))); }
}

function topbar(active) {
  const link = (hash, label, key) => h('a', { href: hash, class: 'nav' + (active === key ? ' on' : '') }, label);
  return h('header', { class: 'top' }, h('div', { class: 'logo' }, '🧊 KidPrint Studio'),
    h('nav', {}, link('#/', '🏠 Home', 'home'), link('#/library', '🔎 Find designs', 'library'), link('#/learn', '📘 Learn', 'learn'), link('#/printer', '🖨️ Printer', 'printer'), link('#/settings', '⚙ Grown-ups', 'settings')));
}

async function createProject(name, template) {
  const t = TEMPLATES.find(x => x.id === template);
  const p = { id: 'p' + Date.now().toString(36), name, template: t?.id || null, objects: t ? t.build() : [], created: Date.now() };
  await S.saveProject(p); nav('#/design/' + p.id);
}

async function dashboard() {
  const projects = await S.listProjects();
  const maker = (await S.getKV('makerName')) || '';
  const hello = h('h1', {}, maker ? `Hi, ${maker}! What will you make today?` : 'Hi, Maker! What will you make today?');
  const card = (p) => h('div', { class: 'card proj' },
    h('button', { class: 'thumb', onclick: () => nav('#/design/' + p.id) }, p.thumb ? h('img', { src: p.thumb, alt: '' }) : h('span', { class: 'ph' }, '🧊')),
    h('div', { class: 'card-body' }, h('b', {}, p.name), h('small', {}, 'Changed ' + fmtDate(p.updated)),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => nav('#/design/' + p.id) }, 'Open'),
        h('button', { class: 'btn small ghost', title: 'Make a copy', onclick: async () => { const c = { ...structuredClone(p), id: 'p' + Date.now().toString(36), name: p.name + ' copy' }; await S.saveProject(c); route(); } }, '⧉'),
        h('button', { class: 'btn small ghost', title: 'Delete', onclick: async () => { if ((await modal('Delete "' + p.name + '"?', h('p', {}, 'This cannot be undone.'), [{ label: 'Keep it', class: 'btn ghost', value: 0 }, { label: 'Delete', class: 'btn danger', value: 1 }])) === 1) { await S.deleteProject(p.id); route(); } } }, '🗑'))));
  app.replaceChildren(topbar('home'), h('main', { class: 'page' },
    h('div', { class: 'hero' }, hello,
      h('div', { class: 'row' },
        h('button', { class: 'btn big hero-btn', onclick: async () => { const n = await ask('New project', 'What are you making?', 'My Invention'); if (n) createProject(n, null); } }, '🎨 Start a new 3D design'),
        h('button', { class: 'btn big ai-btn', onclick: () => nav('#/ai') }, '🪄 Describe it'),
        h('button', { class: 'btn big pic-btn', onclick: () => nav('#/picture') }, '📷 Picture to 3D'),
        h('button', { class: 'btn big lib-btn', onclick: () => importToNewProject(nav) }, '📥 Import STL / 3MF / G-code'),
        h('button', { class: 'btn big lib-btn2', onclick: () => nav('#/library') }, '🔎 Find designs'),
        h('button', { class: 'link', onclick: async () => { const n = await ask('What is your name?', 'Your name', maker); if (n != null) { await S.setKV('makerName', n.trim()); route(); } } }, maker ? 'Change name' : 'Tell me your name'))),
    (S.onPi && !(await S.piSyncReady())) ? h('div', { class: 'warn-box warn' }, '👋 Grown-ups: open ', h('a', { href: '#/settings' }, '⚙ Grown-ups'), ' and paste the OctoPrint API key, so projects are saved on the Pi and prints can be sent.') : '',
    (isIOS && !standalone) ? h('div', { class: 'warn-box' }, '📱 Tip: tap the Share button, then "Add to Home Screen". KidPrint opens like an app, and iPadOS keeps its saved projects.') : '',
    h('h2', {}, '📁 My projects'),
    h('div', { class: 'cards' },
      h('button', { class: 'card new', onclick: async () => { const n = await ask('New project', 'What are you making?', 'My Invention'); if (n) createProject(n, null); } }, h('span', { class: 'plus' }, '+'), h('b', {}, 'Start from scratch')),
      projects.map(card)),
    h('h2', {}, '🔬 STEM projects to try'),
    h('p', { class: 'muted' }, 'Tap one to open it in the 3D designer. Change it however you like, then press 🖨️ Print it! to see every layer before it prints.'),

    h('div', { class: 'cards' }, TEMPLATES.map(t => h('button', { class: 'card tpl', onclick: () => createProject(t.title, t.id) },
      h('div', { class: 'thumb tpl-thumb', 'data-tpl': t.id }, h('span', { class: 'ph' }, t.emoji)), h('b', {}, t.emoji + ' ' + t.title), h('span', { class: 'badge ' + t.subject.toLowerCase() }, t.subject),
      h('small', {}, t.blurb), h('small', { class: 'muted' }, '⏱ about ' + t.time + ' to print', ' · ', '★'.repeat(t.level))))),
    h('h2', {}, '📘 Learn'),
    h('div', { class: 'cards' }, Object.entries(LEARN).map(([k, l]) => h('a', { class: 'card learn', href: '#/learn/' + k }, h('div', { class: 'tpl-ico' }, l.emoji), h('b', {}, l.title), h('small', {}, l.blurb))))));
}

const tplThumbs = {};
async function fillTemplateThumbs() {
  if (!hasWebGL) return;
  for (const el of document.querySelectorAll('[data-tpl]')) {
    const id = el.dataset.tpl;
    try {
      if (!tplThumbs[id]) tplThumbs[id] = await renderThumb(TEMPLATES.find(t => t.id === id).build());
      if (tplThumbs[id] && el.isConnected) el.replaceChildren(h('img', { src: tplThumbs[id], alt: '' }));
    } catch (e) { console.warn('thumbnail failed', id, e); }
    await new Promise(r => setTimeout(r, 0));
  }
}

function learnPage(id) {
  const l = LEARN[id];
  if (!l) {
    app.replaceChildren(topbar('learn'), h('main', { class: 'page' }, h('h1', {}, '📘 Learn'),
      h('div', { class: 'cards' }, Object.entries(LEARN).map(([k, x]) => h('a', { class: 'card learn', href: '#/learn/' + k }, h('div', { class: 'tpl-ico' }, x.emoji), h('b', {}, x.title), h('small', {}, x.blurb))))));
    return;
  }
  app.replaceChildren(topbar('learn'), h('main', { class: 'page article' }, h('a', { href: '#/learn', class: 'link' }, '⬅ All lessons'), h('h1', {}, l.emoji + ' ' + l.title), h('div', { html: l.html })));
}

async function settingsPage() {
  const s = { ...defaultSettings(), ...(await S.getKV('printSettings')) };
  const op = (await S.getKV('octoprint')) || { url: S.onPi ? location.origin : 'http://octopi.local', apiKey: '' };
  const num = (k, label, unit) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label, h('small', {}, ' ' + unit)), h('input', { class: 'input', type: 'number', value: s[k], onchange: (e) => (s[k] = +e.target.value) }));
  const status = h('div', { class: 'muted' });
  const url = h('input', { class: 'input', value: op.url, placeholder: 'http://octopi.local' });
  const key = h('input', { class: 'input', value: op.apiKey, type: 'password', placeholder: 'OctoPrint application key' });
  const fileIn = h('input', { type: 'file', accept: '.json', style: { display: 'none' }, onchange: importBackup });
  const colorsAtOnce = (await S.getKV('colorsAtOnce')) || 1;
  app.replaceChildren(topbar('settings'), h('main', { class: 'page narrow' },
    h('h1', {}, '⚙ Grown-up settings'),
    h('section', { class: 'panel' }, h('h2', {}, 'Printer: Sovol SV06'),
      h('p', { class: 'muted' }, 'Defaults are for Matte PLA on the SV06 (220 × 220 × 250 mm bed, 0.4 mm nozzle, direct drive). Picking a plastic fills in its temperatures; you can still fine-tune them.'),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Plastic'), h('select', { class: 'input', onchange: async (e) => { Object.assign(s, { material: e.target.value }, MATERIALS[e.target.value]); await S.setKV('printSettings', s); settingsPage(); } },
        Object.entries(MATERIALS).map(([k, m]) => h('option', { value: k, selected: s.material === k }, `${m.label} (${m.nozzleTemp}°C nozzle, ${m.bedTemp}°C bed)`)))),
      h('div', { class: 'grid2' }, num('nozzleTemp', 'Nozzle temperature', '°C'), num('firstLayerNozzle', 'First layer nozzle', '°C'), num('bedTemp', 'Bed temperature', '°C'), num('filamentCostPerKg', 'Filament cost', '$ per kg'),
        num('speedOuter', 'Outer wall speed', 'mm/s'), num('speedWall', 'Inner wall speed', 'mm/s'), num('speedInfill', 'Infill speed', 'mm/s'), num('speedFirst', 'First layer speed', 'mm/s')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.levelEachPrint, onchange: (e) => (s.levelEachPrint = e.target.checked) }),
        ' Probe the bed before every print (G29). Turn off to use the mesh saved on the printer (M420 S1) and start faster.'),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Colors it can print at once'),
        h('select', { class: 'input', onchange: async (e) => { await S.setKV('colorsAtOnce', +e.target.value); toast('Saved', 'good'); } },
          [[1, '1 color (one spool, like the stock SV06)'], [2, '2 colors (multi-color add-on)'], [3, '3 colors'], [4, '4 colors']].map(([v, l]) => h('option', { value: v, selected: colorsAtOnce === v }, l)))),
      h('p', { class: 'muted small' }, 'With 1 color, the AI helper builds each color as its own piece that prints flat and fits onto the others, and the Print page prints one color at a time, laying each piece flat on the bed.'),
      h('button', { class: 'btn', onclick: async () => { await S.setKV('printSettings', s); toast('Saved printer settings', 'good'); } }, 'Save printer settings')),
    h('section', { class: 'panel' }, h('h2', {}, 'Wireless printing (Raspberry Pi + OctoPrint)'),
      h('p', { class: 'muted' }, 'Not set up yet? Follow the ', h('a', { href: '#/learn/pi' }, 'Raspberry Pi project guide'), ' together. Until then, use "Save for SD card".'),
      location.protocol === 'https:' ? h('p', { class: 'muted' }, 'On this website copy, 📡 Send to printer opens KidPrint on the Pi in a new tab and passes the print to it (websites can\u2019t talk to the Pi directly). The Pi needs the KidPrint plugin installed. If you fill in the API key here, the Pi copy gets it automatically.') : '',
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'OctoPrint address'), url),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'API key'), key),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: async () => { await S.setKV('octoprint', { url: url.value.trim(), apiKey: key.value.trim() }); toast('Saved', 'good'); if (S.onPi) S.listProjects(); } }, 'Save'),
        h('button', { class: 'btn ghost', onclick: async () => {
          if (needsHandoff({ url: url.value })) { window.open(piAppUrl({ url: url.value }), 'kidprint-pi'); status.textContent = 'Opened KidPrint on the Pi in a new tab. If it loads, sending will work.'; return; }
          status.textContent = 'Checking…';
          try { const v = await OP.version({ url: url.value, apiKey: key.value }); status.textContent = '✅ Connected to OctoPrint ' + (v.server || ''); }
          catch (e) { status.textContent = '❌ Could not connect (' + e.message + '). Check the address and the API key. If this app is not opened from the Pi, "Allow Cross Origin (CORS)" must be on in OctoPrint\u2019s API settings.'; }
        } }, 'Test connection')), status),
    await aiPanel(),
    h('section', { class: 'panel' }, h('h2', {}, 'Backup'),
      h('p', { class: 'muted' }, S.onPi ? 'Projects are saved on this iPad and copied to the Raspberry Pi whenever the API key above is filled in. You can also download a backup file.' : 'Projects are saved inside this browser on this device. Make a backup file now and then. Restoring it on the Pi copy of the app moves the projects there.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: exportBackup }, '⬇ Download backup'), h('button', { class: 'btn ghost', onclick: () => fileIn.click() }, '⬆ Restore backup'), fileIn))));
}

async function aiPanel() {
  let provider = (await S.getKV('aiProvider')) || ((await S.getKV('geminiKey')) || !(await S.getKV('anthropicKey')) ? 'gemini' : 'claude');
  const gKey = h('input', { class: 'input', type: 'password', value: (await S.getKV('geminiKey')) || '', placeholder: 'AIza…', autocomplete: 'off' });
  const cKey = h('input', { class: 'input', type: 'password', value: (await S.getKV('anthropicKey')) || '', placeholder: 'sk-ant-…', autocomplete: 'off' });
  const status = h('div', { class: 'muted' });
  const gBox = h('div', {},
    h('p', { class: 'muted' }, 'Free: get a Gemini API key at ', h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener' }, 'aistudio.google.com/apikey'),
      ' (sign in with a Google account, press Create API key, no card needed). Free use has daily limits that Google changes now and then.'),
    h('div', { class: 'warn-box' }, '🔒 On Google\u2019s free tier, what she types or says to the AI helper may be read by Google to improve its products. Remind her not to put names, addresses or other personal details in her ideas.'),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Gemini API key'), gKey));
  const cBox = h('div', {},
    h('p', { class: 'muted' }, 'Paid: a Claude API key from ', h('a', { href: 'https://console.anthropic.com/settings/keys', target: '_blank', rel: 'noopener' }, 'console.anthropic.com'),
      '. Set a monthly spend limit there. Each design or change costs roughly 5 to 15 cents.'),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Claude API key'), cKey));
  const show = () => { gBox.style.display = provider === 'gemini' ? '' : 'none'; cBox.style.display = provider === 'claude' ? '' : 'none'; status.textContent = ''; };
  const pick = h('select', { class: 'input', onchange: (e) => { provider = e.target.value; show(); } },
    h('option', { value: 'gemini', selected: provider === 'gemini' }, 'Google Gemini (free)'),
    h('option', { value: 'claude', selected: provider === 'claude' }, 'Anthropic Claude (paid)'));
  async function saveAll() {
    await S.setKV('aiProvider', provider); await S.setKV('geminiKey', gKey.value.trim()); await S.setKV('anthropicKey', cKey.value.trim());
  }
  async function test() {
    await saveAll(); status.textContent = 'Checking…';
    try {
      if (provider === 'gemini') {
        if (!gKey.value.trim()) { status.textContent = 'Paste a Gemini key first.'; return; }
        const models = await geminiModels(gKey.value.trim());
        status.textContent = models.length ? '✅ The key works.' : '❌ The key works, but no Gemini model is available to it.';
      } else {
        const r = await fetch('https://api.anthropic.com/v1/models/' + AI_MODEL, { headers: { 'x-api-key': cKey.value.trim(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
        status.textContent = r.ok ? '✅ The key works.' : r.status === 401 ? '❌ That key was not accepted.' : '❌ Claude answered with error ' + r.status + '.';
      }
    } catch (e) { status.textContent = '❌ ' + (e.message || 'Could not check the key. Is the internet on?'); }
  }
  show();
  return h('section', { class: 'panel' }, h('h2', {}, '🪄 AI helper'),
    h('p', { class: 'muted' }, 'The 🪄 Describe it button sends what she says or types to an AI, which builds a design from KidPrint\u2019s shapes. Keys are kept only on this device, in this copy of the app (the Pi copy and the web copy each need it once).'),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Which AI'), pick),
    gBox, cBox,
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: async () => { await saveAll(); toast('Saved. 🪄 Describe it is ready!', 'good'); } }, 'Save'),
      h('button', { class: 'btn ghost', onclick: test }, 'Test key')), status);
}

async function exportBackup() {
  const projects = await S.listProjects();
  const meshIds = new Set(projects.flatMap(p => p.objects.filter(o => o.type === 'mesh').map(o => o.params.meshId)));
  const meshes = {};
  for (const id of meshIds) { const m = await S.getMesh(id); if (m) meshes[id] = { verts: Array.from(m.verts), tris: Array.from(m.tris) }; }
  download('kidprint-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({ app: 'kidprint', version: 1, projects, meshes }), 'application/json');
}
async function importBackup(e) {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    for (const [id, m] of Object.entries(data.meshes || {})) await S.saveMesh(id, { verts: new Float32Array(m.verts), tris: new Uint32Array(m.tris) });
    for (const p of data.projects || []) await S.saveProject(p);
    toast(`Restored ${data.projects.length} projects`, 'good');
  } catch (err) { toast('That file is not a KidPrint backup', 'bad'); }
}

async function printerPage() {
  const op = (await S.getKV('octoprint')) || {};
  if (S.onPi && !op.url) op.url = location.origin;
  const box = h('div', {});
  app.replaceChildren(topbar('printer'), h('main', { class: 'page' }, h('h1', {}, '🖨️ Printer'), box));
  if (needsHandoff(op)) {
    box.append(h('div', { class: 'panel' }, h('h2', {}, '📺 Watch the printer'),
      h('p', {}, 'The camera and printer status live on the Raspberry Pi. This opens KidPrint on the Pi in a new tab.'),
      h('button', { class: 'btn big go', onclick: () => window.open(piAppUrl(op, 'printer'), 'kidprint-pi') }, '🖨️ Open the printer page')));
    return null;
  }
  if (!op.url || !op.apiKey) {
    box.append(h('div', { class: 'panel' }, h('h2', {}, 'Printing with the SD card'),
      h('ol', { class: 'big-list' }, h('li', {}, 'Open your project and press 🖨️ Print it!'), h('li', {}, 'Press ✨ Make print file, then 💾 Save for SD card.'), h('li', {}, 'Open Files → Downloads and copy the .gcode file onto the microSD card. On this iPad, plug in a Lightning to SD card reader with the microSD in an SD adapter.'), h('li', {}, 'Put the card in the printer, turn the knob to pick your file, and press it to start.')),
      h('p', {}, 'Want to print without the SD card and watch with a camera? Build the ', h('a', { href: '#/learn/pi' }, 'Raspberry Pi printer helper'), ' together!')));
    return null;
  }
  const cam = h('img', { class: 'cam', src: OP.webcamUrl(op), alt: 'Printer camera', title: 'Tap for a big view', onerror: (e) => { camWrap.replaceWith(h('div', { class: 'cam none' }, '📷 No camera found')); } });
  // Big view: real full screen where the browser allows it (computers, Android); on iPad a full-window view.
  const camWrap = h('div', { class: 'cam-wrap' }, cam, h('button', { class: 'btn small cam-big', onclick: (e) => { e.stopPropagation(); toggleBig(); } }, '⛶ Big view'));
  function toggleBig() {
    const big = !camWrap.classList.contains('big');
    camWrap.classList.toggle('big', big);
    camWrap.querySelector('.cam-big').textContent = big ? '✕ Close' : '⛶ Big view';
    if (big && camWrap.requestFullscreen) camWrap.requestFullscreen().catch(() => {});
    else if (!big && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  const onFs = () => { if (!document.fullscreenElement && camWrap.classList.contains('big')) toggleBig(); };
  document.addEventListener('fullscreenchange', onFs);
  cam.addEventListener('click', toggleBig);
  const info = h('div', { class: 'panel' }, 'Connecting…');
  const estimates = (await S.getKV('printEstimates')) || {};
  const details = await detailsPanel(op);
  box.append(h('div', { class: 'printer-grid' }, camWrap, info), details.el);
  let stop = false, timer = 0;
  async function tick() {
    if (stop) return;
    try {
      const [p, j] = await Promise.all([OP.printer(op).catch(() => null), OP.job(op)]);
      const t = p?.temperature || {};
      const prog = j.progress?.completion || 0;
      // OctoPrint's own guess is way off at the start, so use KidPrint's slicer estimate until it has real data.
      const ours = estimates[j.job?.file?.name];
      let left = j.progress?.printTimeLeft;
      if (ours && (prog < 10 || !left)) left = Math.max(0, ours * 60 * (1 - prog / 100));
      info.replaceChildren(
        h('h2', {}, j.state || 'Unknown'),
        j.job?.file?.name ? h('p', {}, '📄 ', j.job.file.name) : '',
        h('div', { class: 'progress big' }, h('div', { class: 'fill', style: { width: prog.toFixed(1) + '%' } })),
        h('p', {}, `${prog.toFixed(0)}% done` + (left ? ` · about ${left >= 3600 ? Math.floor(left / 3600) + ' h ' : ''}${Math.round(left % 3600 / 60)} min left` : '')),
        /Printing/.test(j.state || '') && (t.tool0?.target ?? 0) > 0 && (t.tool0?.target ?? 0) < 170 ? h('p', { class: 'muted small' }, '🔎 Warming up and checking the bed is level. The nozzle heats up the rest of the way after that.') : '',
        h('div', { class: 'stats' },
          h('div', { class: 'stat' }, h('div', { class: 'ico' }, '🔥'), h('b', {}, `${Math.round(t.tool0?.actual ?? 0)}°C`), h('small', {}, `nozzle (target ${Math.round(t.tool0?.target ?? 0)}°C)`)),
          h('div', { class: 'stat' }, h('div', { class: 'ico' }, '🟫'), h('b', {}, `${Math.round(t.bed?.actual ?? 0)}°C`), h('small', {}, `bed (target ${Math.round(t.bed?.target ?? 0)}°C)`))),
        h('p', { class: 'muted small' }, 'Science fact: PLA plastic melts at about 180°C. Water boils at 100°C, so the nozzle is about twice as hot as boiling water. Never touch it!'),
        h('div', { class: 'row' },
          /Offline|Closed/i.test(j.state || '') ? h('button', { class: 'btn', onclick: () => OP.connect(op).then(tick) }, '🔌 Connect to printer') : '',
          /Printing|Paused|Pausing/.test(j.state || '') ? h('button', { class: 'btn ghost', onclick: () => OP.pause(op).then(tick) }, /Paused/.test(j.state) ? '▶ Resume' : '⏸ Pause') : '',
          /Printing|Paused/.test(j.state || '') ? h('button', { class: 'btn danger', onclick: async () => { if ((await modal('Stop this print?', h('p', {}, 'The print cannot be continued after stopping.'), [{ label: 'Keep printing', class: 'btn ghost', value: 0 }, { label: 'Stop', class: 'btn danger', value: 1 }])) === 1) OP.cancel(op).then(tick); } }, '⏹ Stop') : ''));
    } catch (e) {
      info.replaceChildren(h('h2', {}, '😴 Can\u2019t reach the printer helper'), h('p', { class: 'muted' }, 'Is the Raspberry Pi turned on and on the same Wi-Fi? (' + e.message + ')'));
    }
    details.refresh();
    timer = setTimeout(tick, 3000);
  }
  tick();
  return () => { stop = true; clearTimeout(timer); cam.src = ''; document.removeEventListener('fullscreenchange', onFs); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
}

// ---------- 3D support check ----------
const hasWebGL = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })();
function noWebGL() {
  app.replaceChildren(topbar(''), h('main', { class: 'page narrow' }, h('h1', {}, '😕 This browser can\u2019t show 3D'),
    h('p', {}, 'The designer needs WebGL, which this browser has turned off. Open KidPrint in Safari on the iPad, or in Chrome or Edge on a computer. On a computer, check that "Use graphics acceleration" is turned on in the browser settings.'),
    h('button', { class: 'btn', onclick: () => nav('#/') }, 'Home')));
}

// ---------- start ----------
(async () => {
  app.replaceChildren(h('div', { class: 'loading' }, '🧊 Loading KidPrint Studio…'));
  const wasm = await Module({ wasmBinary: wasmBinary.slice() });
  wasm.setup(); initShapes(wasm); initScene(wasm); initPicture(wasm);
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  window.addEventListener('hashchange', route);
  route();
})();
