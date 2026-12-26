// The "🪄 Describe it" page: talk or type an idea, see it in 3D, ask for a change or two, then design or print it.
import { getViewer, makeStage, meshToGeometry } from './viewer.js';
import { previewParts } from './scene.js';
import { askAI, toObjects, fromObjects, getAISetup, AIError } from './ai.js';
import { designMesh } from './designer.js';
import { toSTL } from './stl.js';
import { h, toast, download, safeName } from './ui.js';
import * as S from './store.js';
import { importToNewProject } from './librarypage.js';

const IDEAS = ['a rocket ship with three fins', 'a name tag that says MIA with a star', 'a little house with a pointy roof and a door', 'a pencil holder shaped like a castle', 'a spinning top', 'a turtle'];
const MAX_CHANGES = 3;

export async function openAI(root, nav, projectId) {
  const setup = await getAISetup(); const key = setup.key;
  const existing = projectId ? await S.getProject(projectId) : null;
  const V = getViewer(); const { THREE } = V;
  let stage = null, mounted = false, busy = false, gone = false;
  let convo = [];        // messages sent to Claude
  let objects = existing ? structuredClone(existing.objects) : null;
  let name = existing?.name || '', changes = 0;
  // Imported STL parts can't be described in words, so they stay exactly as they are.
  const meshes = {}, kept = (existing?.objects || []).filter(o => o.type === 'mesh');
  for (const o of kept) meshes[o.params.meshId] ||= await S.getMesh(o.params.meshId);

  const view = h('div', { class: 'ai-view' }, h('div', { class: 'ai-empty' }, existing ? '🧊' : '🪄'));
  const bubble = h('div', { class: 'ai-bubble' }, existing ? `Tell me what to change about "${existing.name}".` : 'Tell me what you want to make! Say it or type it, then press ✨ Build it.');
  const input = h('textarea', { class: 'input ai-input', rows: 3, placeholder: existing ? 'Like: make it twice as tall, or add a handle' : 'Like: ' + IDEAS[Math.floor(Math.random() * IDEAS.length)] });
  const mic = micButton(input);
  let attached = null; // { mime, data, name, thumb } sent with the next message
  const chip = h('div', { class: 'ai-file', style: { display: 'none' } });
  const picBtn = h('button', { class: 'btn ghost', title: 'Show the AI helper a picture or PDF', onclick: attach }, '📷 Picture');
  const go = h('button', { class: 'btn big go', onclick: build }, existing ? '✨ Change it' : '✨ Build it');
  const askRow = h('div', { class: 'ai-ask' }, chip, input, h('div', { class: 'row' }, mic, picBtn, go));
  const doneRow = h('div', { class: 'ai-done row', style: { display: 'none' } },
    h('button', { class: 'btn big', onclick: () => finish('design') }, existing ? '✅ Keep it' : '🎨 Open in designer'),
    h('button', { class: 'btn big go', onclick: () => finish('print') }, '🖨️ Print it!'),
    h('button', { class: 'btn ghost small', title: 'For grown-ups: download a 3D model file', onclick: stl }, '⬇ STL'));
  const counter = h('small', { class: 'muted' });
  // Realistic characters and detailed props can't be made well from basic shapes: say so and point to real models.
  const tooDetailed = h('div', { class: 'warn-box', style: { display: 'none' } },
    h('b', {}, '🧩 This is a simple toy version. '),
    'Realistic, detailed things (characters, helmets, animals, vehicles) need a real 3D model. Find one made by other makers, then bring it in:',
    h('div', { class: 'row', style: { marginTop: '8px', gap: '8px', flexWrap: 'wrap' } },
      h('button', { class: 'btn small', onclick: () => nav('#/library') }, '🔎 Find designs'),
      h('button', { class: 'btn small ghost', onclick: () => importToNewProject(nav) }, '📥 Import STL / 3MF')));

  root.replaceChildren(h('div', { class: 'ai-page' },
    h('header', { class: 'bar' },
      h('button', { class: 'btn ghost', onclick: () => nav(existing ? '#/design/' + existing.id : '#/') }, existing ? '⬅ Back to designer' : '⬅ My projects'),
      h('b', { class: 'proj-name' }, '🪄 Describe it'), h('div', { class: 'grow' })),
    h('div', { class: 'ai-work' },
      view,
      h('div', { class: 'ai-side' }, bubble, tooDetailed, key ? askRow : needKey(), doneRow, counter))));

  if (existing) { showPreview(); }

  async function build() {
    const said = input.value.trim() || (attached ? 'Make the thing in this picture.' : '');
    if (!said) { toast('Say or type your idea first!', 'bad'); input.focus(); return; }
    if (busy) return; busy = true; mic.stop?.();
    go.disabled = true; go.textContent = '🧠 Thinking…';
    bubble.textContent = thinkingLine(); const tick = setInterval(() => (bubble.textContent = thinkingLine()), 6000);
    view.classList.add('busy');
    const turn = objects && !convo.length
      ? `Here is my design right now:\n${JSON.stringify({ name, objects: fromObjects(objects) })}\n\nPlease change it: ${said}`
      : convo.length ? `Please change it: ${said}` : `Please build: ${said}`;
    try {
      const msg = { role: 'user', content: turn, ...(attached ? { files: [{ mime: attached.mime, data: attached.data }] } : {}) };
      const design = await askAI([...convo, msg], setup);
      const objs = [...kept, ...toObjects(design, { recenter: !existing })];
      if (!objs.some(o => !o.hole && o.type !== 'mesh') && !kept.length) throw new AIError('The AI helper came back empty-handed. Try saying it another way!');
      convo.push(msg, { role: 'assistant', content: JSON.stringify(design) });
      attached = null; chip.style.display = 'none';
      objects = objs; name = existing?.name || design.name || 'My AI design';
      if (gone) return;
      bubble.textContent = design.kid_message || 'Here it is!';
      tooDetailed.style.display = design.fit === 'too_detailed' ? '' : 'none';
      input.value = ''; changes++;
      showPreview();
      doneRow.style.display = '';
      if (changes > MAX_CHANGES) { askRow.style.display = 'none'; counter.textContent = 'Great job! Open it in the designer to keep tinkering by hand.'; }
      else { go.textContent = '✨ Change it'; input.placeholder = 'Want a change? Like: make it bigger, or make it purple'; counter.textContent = 'Not quite right? Ask for a change, or open it in the designer.'; }
    } catch (e) {
      console.error(e);
      if (!gone) bubble.textContent = e instanceof AIError ? e.message : 'Oops, something went wrong. Try again!';
      go.textContent = convo.length || existing ? '✨ Change it' : '✨ Build it';
    } finally { clearInterval(tick); busy = false; go.disabled = false; view.classList.remove('busy'); }
  }

  // Pick a picture or PDF for the AI helper to look at. Photos are shrunk first so they send quickly.
  function attach() {
    const fi = h('input', { type: 'file', accept: 'image/*,application/pdf,.pdf', style: { display: 'none' } });
    fi.addEventListener('change', async () => {
      const f = fi.files[0]; fi.remove(); if (!f) return;
      try { attached = await readForAI(f); }
      catch (e) { console.error(e); toast(e.message || 'Sorry, that file could not be opened.', 'bad'); return; }
      chip.replaceChildren(attached.thumb ? h('img', { src: attached.thumb, alt: '' }) : h('span', {}, '📄'), h('span', { class: 'grow' }, f.name.slice(0, 40)),
        h('button', { class: 'btn ghost small', title: 'Remove', onclick: () => { attached = null; chip.style.display = 'none'; } }, '✕'));
      chip.style.display = '';
      if (!input.value.trim()) input.placeholder = 'Say what to make from it, or just press ✨ Build it';
    });
    document.body.append(fi); fi.click();
  }

  function showPreview() {
    if (!stage) stage = makeStage(THREE);
    const group = stage.getObjectByName('design'); if (group) { stage.remove(group); group.traverse(c => { c.geometry?.dispose(); c.material?.dispose(); }); }
    const g = new THREE.Group(); g.name = 'design';
    for (const p of previewParts(objects, meshes)) g.add(new THREE.Mesh(meshToGeometry(THREE, p.mesh), new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.55, flatShading: true })));
    stage.add(g);
    if (!mounted) { view.replaceChildren(); V.mount(view, stage); mounted = true; }
    const b = new THREE.Box3().setFromObject(g); const s = b.getSize(new THREE.Vector3()); const c = b.getCenter(new THREE.Vector3());
    const size = Math.max(s.x, s.y, s.z, 20);
    V.camera.position.set(c.x + size * 0.6, c.y - size * 1.5, c.z + size * 1.1);
    V.controls.target.copy(c); V.controls.update(); V.redraw();
    view.dataset.size = `${s.x.toFixed(0)} × ${s.y.toFixed(0)} × ${s.z.toFixed(0)} mm`;
  }

  async function save() {
    const p = existing || { id: 'p' + Date.now().toString(36), template: null, created: Date.now() };
    p.name = name; p.objects = objects;
    p.thumb = V.snapshot();
    await S.saveProject(p); return p;
  }
  async function finish(where) {
    if (!objects || busy) return;
    const p = await save();
    nav((where === 'print' ? '#/print/' : '#/design/') + p.id);
  }
  async function stl() {
    const m = await designMesh({ objects });  // loads any imported parts itself
    if (m) download(safeName(name) + '.stl', toSTL(m.verts, m.tris, name), 'model/stl');
  }

  return async () => { gone = true; mic.stop?.(); if (mounted) V.unmount(); };
}

function needKey() {
  return h('div', { class: 'warn-box warn' }, '👋 A grown-up needs to turn on the AI helper first: open ',
    h('a', { href: '#/settings' }, '⚙ Grown-ups'), ' and paste a free Gemini key (or a Claude key).');
}

const LINES = ['Picking the shapes…', 'Measuring in millimetres…', 'Making sure it sits flat on the bed…', 'Checking it will print without falling over…', 'Choosing colours…', 'Almost there…'];
let li = 0;
function thinkingLine() { return '🧠 ' + LINES[li++ % LINES.length]; }

// A talk button using the browser's speech recognition (Safari on iPad and Chrome have it).
function micButton(input) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    const b = h('button', { class: 'btn ghost', onclick: () => { input.focus(); toast('Tap the 🎤 on the keyboard to talk.'); } }, '🎤 Talk');
    return b;
  }
  let rec = null, base = '';
  const b = h('button', { class: 'btn ghost mic', onclick: () => (rec ? stop() : start()) }, '🎤 Talk');
  function start() {
    rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = true;
    base = input.value ? input.value.trim() + ' ' : '';
    rec.onresult = (e) => { let t = ''; for (const r of e.results) t += r[0].transcript; input.value = base + t; };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Talking is turned off. On iPad: Settings → Siri → turn on Siri, then allow the microphone.', 'bad'); stop(); };
    rec.onend = () => stop();
    try { rec.start(); b.classList.add('on'); b.textContent = '🔴 Listening… tap to stop'; } catch { stop(); }
  }
  function stop() { if (rec) { const r = rec; rec = null; try { r.stop(); } catch { /* ignore */ } } b.classList.remove('on'); b.textContent = '🎤 Talk'; }
  b.stop = stop;
  return b;
}

async function readForAI(f) {
  const b64 = (buf) => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
    if (f.size > 15e6) throw new Error('That PDF is too big. Try one under 15 MB.');
    return { mime: 'application/pdf', data: b64(await f.arrayBuffer()), name: f.name };
  }
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Sorry, that picture could not be opened. Try a JPG or PNG.')); i.src = url; });
    const s = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const jpg = c.toDataURL('image/jpeg', 0.85);
    return { mime: 'image/jpeg', data: jpg.split(',')[1], name: f.name, thumb: jpg };
  } finally { URL.revokeObjectURL(url); }
}
