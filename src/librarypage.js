// "Find designs": search Printables and Thingiverse (opens their own search pages), then bring the
// downloaded .stl back with Import STL. Neither site offers an open way for apps to show results inside.
import { newObject } from './scene.js';
import { parseSTL } from './stl.js';
import { h, toast, ask } from './ui.js';
import * as S from './store.js';

const SITES = [
  { name: 'Printables', cls: 'printables', url: (q) => 'https://www.printables.com/search/models?q=' + encodeURIComponent(q) },
  { name: 'Thingiverse', cls: 'thingiverse', url: (q) => 'https://www.thingiverse.com/search?q=' + encodeURIComponent(q) + '&type=things&sort=relevant' },
];

export async function openLibrary(root, nav, topbar) {
  const search = h('input', { class: 'input lib-search', type: 'search', placeholder: 'What do you want to print?', enterkeyhint: 'search' });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(SITES[0]); });
  function go(site) {
    const q = search.value.trim();
    if (!q) { toast('Type what you are looking for first!', 'bad'); search.focus(); return; }
    window.open(site.url(q), '_blank', 'noopener');
  }
  root.replaceChildren(topbar('library'), h('main', { class: 'page narrow' },
    h('h1', {}, '🔎 Find designs'),
    h('div', { class: 'panel lib-panel' },
      search,
      h('div', { class: 'row lib-sites' }, SITES.map(s => h('button', { class: 'btn big site-' + s.cls, onclick: () => go(s) }, 'Search ' + s.name + ' ↗'))),
      h('p', { class: 'muted' }, 'These are big websites where lots of people share designs, so look together with a grown-up. Find a model you like, press Download, and pick the .stl file.')),
    h('div', { class: 'panel' }, h('h2', {}, 'Got the file?'),
      h('p', { class: 'muted' }, 'Bring it into KidPrint. On the iPad, downloads are in Files → Downloads.'),
      h('button', { class: 'btn big go', onclick: () => importToNewProject(nav) }, '📥 Import STL'))));
  setTimeout(() => search.focus(), 50);
  return null;
}

// Pick an .stl file, ask for a project name, and open it in the designer.
export function importToNewProject(nav) {
  const input = h('input', { type: 'file', style: { display: 'none' } }); // no accept filter: iPadOS greys out .stl files with one
  input.addEventListener('change', async () => {
    const f = input.files[0]; input.remove(); if (!f) return;
    if (!/\.stl$/i.test(f.name)) { toast('Pick a file that ends in .stl', 'bad'); return; }
    let m;
    try { m = parseSTL(await f.arrayBuffer()); if (!m.tris.length) throw new Error('empty'); }
    catch (e) { console.error(e); toast('Sorry, that STL file could not be opened.', 'bad'); return; }
    const guess = f.name.replace(/\.stl$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'My model';
    const name = await ask('Name your project', 'Project name', guess);
    if (name == null) return;
    const id = 'm' + Date.now().toString(36);
    await S.saveMesh(id, m);
    const o = newObject('mesh', { name: guess, params: { meshId: id, scale: 100 } }); o.placeMe = true;
    const p = { id: 'p' + Date.now().toString(36), name: name.trim() || guess, template: null, objects: [o], created: Date.now() };
    await S.saveProject(p);
    nav('#/design/' + p.id);
  });
  document.body.append(input); input.click();
}
