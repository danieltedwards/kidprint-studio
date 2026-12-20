// "Find designs": a hand-picked, kid-safe library of free NASA models that load straight into the designer,
// plus links to bigger sites to browse together with a grown-up.
import { LIBRARY } from './library-data.js';
import { newObject } from './scene.js';
import { parseSTL } from './stl.js';
import { h, toast, modal } from './ui.js';
import * as S from './store.js';

const TOPICS = ['All', ...new Set(LIBRARY.map(l => l.topic))];
const MORE = [
  { name: 'NASA 3D Resources', url: 'https://science.nasa.gov/3d-resources/', note: 'Hundreds more NASA models: rockets, rovers, planets. Free and without copyright.' },
  { name: 'Smithsonian 3D (free to use)', url: 'https://3d.si.edu/cc0', note: 'Museum scans: fossils, animals, famous objects. These are free for anyone to use (CC0).' },
  { name: 'Thingiverse Education', url: 'https://www.thingiverse.com/education', note: 'Lessons and models made by teachers.' },
  { name: 'Printables', url: 'https://www.printables.com/', note: 'Huge, well-run model site. Search for things like "fidget", "planet" or "gear".' },
  { name: 'Tinkercad gallery', url: 'https://www.tinkercad.com/things', note: 'Simple designs made by kids and classes.' },
];

export async function openLibrary(root, nav, topbar, projectId) {
  const target = projectId ? await S.getProject(projectId) : null;
  let topic = 'All', query = '';
  const grid = h('div', { class: 'cards lib-cards' });
  const chips = h('div', { class: 'chips' });
  const search = h('input', { class: 'input lib-search', type: 'search', placeholder: '🔍 Search: moon, rover, hurricane…', oninput: () => { query = search.value.trim().toLowerCase(); draw(); } });

  root.replaceChildren(topbar('library'), h('main', { class: 'page' },
    target ? h('button', { class: 'link', onclick: () => nav('#/design/' + target.id) }, '⬅ Back to ' + target.name) : '',
    h('h1', {}, '🔭 Find designs'),
    h('p', { class: 'muted' }, 'Real NASA models, free for everyone. Tap one to see it, then ' + (target ? 'add it to "' + target.name + '".' : 'make it your own project.') + ' Easy ones print without any trouble.'),
    h('div', { class: 'row lib-filter' }, search), chips, grid,
    h('h2', {}, '🧑‍🤝‍🧑 Find more, with a grown-up'),
    h('p', { class: 'muted' }, 'These are big websites where lots of people share designs, so look together. Download a .stl file, then open a project and press 📥 Import STL. On the iPad, downloads go to Files → Downloads.'),
    h('div', { class: 'lib-links' }, MORE.map(m => h('a', { class: 'card lib-link', href: m.url, target: '_blank', rel: 'noopener noreferrer' }, h('b', {}, m.name + ' ↗'), h('small', {}, m.note)))),
    h('p', { class: 'muted small' }, 'Library models come from NASA 3D Resources (github.com/nasa/NASA-3D-Resources). NASA does not endorse KidPrint Studio.')));

  function draw() {
    chips.replaceChildren(...TOPICS.map(t => h('button', { class: 'chip' + (t === topic ? ' on' : ''), onclick: () => { topic = t; draw(); } }, t)));
    const items = LIBRARY.filter(l => (topic === 'All' || l.topic === topic) && (!query || (l.title + ' ' + l.blurb + ' ' + l.topic).toLowerCase().includes(query)));
    grid.replaceChildren(...(items.length ? items.map(card) : [h('p', { class: 'muted' }, 'Nothing found. Try another word!')]));
  }
  function card(l) {
    return h('button', { class: 'card lib', onclick: () => open(l) },
      h('div', { class: 'thumb' }, h('img', { src: l.thumb, alt: '' })),
      h('b', {}, l.emoji + ' ' + l.title),
      h('span', { class: 'badge lvl-' + l.level.toLowerCase() }, l.level === 'Easy' ? '⭐ Easy print' : '⭐⭐ Medium'),
      h('small', { class: 'muted' }, l.files.length > 1 ? l.files.length + ' parts' : sizeText(l.files[0].size)));
  }
  async function open(l) {
    const body = h('div', { class: 'lib-detail' },
      h('img', { src: l.thumb, alt: '' }),
      h('p', {}, l.blurb),
      h('ul', { class: 'muted' },
        l.files.map(f => h('li', {}, (l.files.length > 1 ? f.name + ': ' : 'Size: ') + sizeText(f.size))),
        h('li', {}, l.level === 'Easy' ? 'Easy print: flat bottom, no tricky overhangs.' : 'Medium: a few overhangs. Check the 🖨️ Print it! page for warnings.'),
        h('li', {}, 'Download: ' + (l.mb < 1 ? 'under 1' : l.mb) + ' MB')));
    const go = await modal(l.emoji + ' ' + l.title, body, [{ label: 'Not now', class: 'btn ghost', value: null }, { label: target ? '➕ Add to my project' : '🎨 Make it my project', class: 'btn go', value: 'go' }]);
    if (go !== 'go') return;
    await load(l);
  }
  async function load(l) {
    const msg = h('p', {}, 'Getting ' + l.title + '…'); const bar = h('div', { class: 'lib-progress' }, h('div', {}));
    const bg = h('div', { class: 'modal-bg' }, h('div', { class: 'modal' }, h('h2', {}, '🚀 Downloading'), msg, bar));
    document.body.append(bg);
    try {
      const total = l.files.length; const objs = [];
      for (const [i, f] of l.files.entries()) {
        const buf = await fetchWithProgress(f.url, (p) => { bar.firstChild.style.width = (100 * (i + p) / total).toFixed(0) + '%'; });
        const m = parseSTL(buf);
        for (let k = 0; k < m.verts.length; k++) m.verts[k] *= l.factor;
        const id = 'm' + Date.now().toString(36) + i;
        await S.saveMesh(id, m);
        const o = newObject('mesh', { name: l.files.length > 1 ? l.title.replace(/ \(.*\)$/, '') + ': ' + f.name : l.title, params: { meshId: id, scale: 100 } });
        o.placeMe = true; objs.push(o);
      }
      let p = target;
      if (p) p.objects.push(...objs);
      else p = { id: 'p' + Date.now().toString(36), name: l.title, template: null, objects: objs, created: Date.now(), source: 'NASA 3D Resources' };
      await S.saveProject(p);
      bg.remove(); nav('#/design/' + p.id);
    } catch (e) {
      console.error(e); bg.remove();
      toast(navigator.onLine ? 'Sorry, that model would not download. Try again in a bit.' : 'You need the internet to get library models.', 'bad');
    }
  }
  draw();
  return null;
}

const sizeText = (s) => `${s[0]} × ${s[1]} × ${s[2]} mm`;

async function fetchWithProgress(url, onProgress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const len = +r.headers.get('content-length') || 0;
  if (!r.body) { const b = await r.arrayBuffer(); onProgress(1); return b; }
  const reader = r.body.getReader(); const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    chunks.push(value); got += value.length; if (len) onProgress(Math.min(1, got / len));
  }
  const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  onProgress(1); return out.buffer;
}
