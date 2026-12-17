// The kid-friendly 3D designer.
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { getViewer, makeStage, meshToGeometry } from './viewer.js';
import { SHAPES, PARAM_INFO } from './shapes.js';
import { shapeSolid, objectBounds, newObject, combine } from './scene.js';
import { TEMPLATES, COLORS } from './templates.js';
import { h, toast, ask, modal } from './ui.js';
import { saveProject, saveMesh, getMesh } from './store.js';
import { parseSTL } from './stl.js';

const PALETTE = ['box', 'cylinder', 'cone', 'sphere', 'dome', 'torus', 'tube', 'wedge', 'pyramid', 'star', 'heart', 'text', 'gear'];

export async function openDesigner(root, project, nav) {
  const V = getViewer(); const { THREE, camera, renderer, controls } = V;
  const stage = makeStage(THREE);
  const group = new THREE.Group(); stage.add(group);
  const meshes = {}; // imported meshes by id
  for (const o of project.objects) if (o.type === 'mesh' && !meshes[o.params.meshId]) meshes[o.params.meshId] = await getMesh(o.params.meshId);

  let selected = null; // object id
  const undo = [], redo = [];
  const snap = () => JSON.stringify(project.objects);
  let dirty = false, saveTimer = 0;
  const lesson = TEMPLATES.find(t => t.id === project.template);

  // ---------- layout ----------
  const viewport = h('div', { class: 'viewport' });
  const side = h('div', { class: 'side' });
  const nameEl = h('button', { class: 'proj-name', title: 'Rename', onclick: rename }, project.name);
  const saveState = h('span', { class: 'save-state' }, 'Saved');
  const undoBtn = h('button', { class: 'btn ghost', title: 'Undo (Ctrl+Z)', onclick: doUndo }, '↶ Undo');
  const redoBtn = h('button', { class: 'btn ghost', title: 'Redo (Ctrl+Y)', onclick: doRedo }, '↷ Redo');
  const modeMove = h('button', { class: 'tool on', onclick: () => setMode('translate') }, '✥ Move');
  const modeTurn = h('button', { class: 'tool', onclick: () => setMode('rotate') }, '⟳ Turn');
  const sizeReadout = h('div', { class: 'size-readout' });
  const palette = h('div', { class: 'palette' },
    h('div', { class: 'pal-title' }, 'Add a shape'),
    h('div', { class: 'pal-grid' }, PALETTE.map(t => h('button', { class: 'pal', title: SHAPES[t].name, onclick: () => add(t) }, h('span', { class: 'pal-ico' }, SHAPES[t].icon), h('span', {}, SHAPES[t].name)))),
    h('button', { class: 'pal wide', onclick: () => add('box', true) }, h('span', { class: 'pal-ico' }, '🕳️'), h('span', {}, 'Hole')),
    h('label', { class: 'pal wide file' }, h('span', { class: 'pal-ico' }, '📥'), h('span', {}, 'Import STL'), h('input', { type: 'file', onchange: importSTL })),
  );
  root.replaceChildren(
    h('div', { class: 'designer' },
      h('header', { class: 'bar' },
        h('button', { class: 'btn ghost', onclick: () => nav('#/') }, '⬅ My projects'),
        nameEl, saveState, h('div', { class: 'grow' }), undoBtn, redoBtn,
        h('button', { class: 'btn ghost', onclick: () => lessonBox() , style: { display: lesson ? '' : 'none' } }, '📘 Lesson'),
        h('button', { class: 'btn big go', onclick: goPrint }, '🖨️ Print it!')),
      h('div', { class: 'work' }, palette,
        h('div', { class: 'view-wrap' }, viewport,
          h('div', { class: 'view-tools' }, modeMove, modeTurn,
            h('button', { class: 'tool', onclick: () => V.view('iso', designSize()) }, '🎥 Reset view'),
            h('button', { class: 'tool', onclick: () => V.view('top', designSize()) }, '⬇ Top'),
            h('button', { class: 'tool', onclick: () => V.view('front', designSize()) }, '👀 Front')),
          sizeReadout),
        side)));

  V.mount(viewport, stage);
  const tc = new TransformControls(camera, renderer.domElement);
  tc.setTranslationSnap(1); tc.setRotationSnap(THREE.MathUtils.degToRad(15)); tc.setSize(matchMedia('(pointer: coarse)').matches ? 1.6 : 1.1);
  const helper = tc.getHelper(); stage.add(helper);
  tc.addEventListener('change', () => V.redraw());
  let before = null;
  tc.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value;
    if (e.value) before = snap();
    else { if (before !== snap()) { undo.push(before); redo.length = 0; changed(); } renderSide(); }
  });
  tc.addEventListener('objectChange', () => {
    const o = obj(selected); const m = tc.object; if (!o || !m) return;
    o.pos = [m.position.x, m.position.y, m.position.z].map(v => +v.toFixed(2));
    o.rot = [m.rotation.x, m.rotation.y, m.rotation.z].map(v => +THREE.MathUtils.radToDeg(v).toFixed(1));
    updateReadout();
  });

  // ---------- objects ----------
  const geoCache = new Map();
  function geometryFor(o) {
    const key = o.type + JSON.stringify(o.params);
    if (!geoCache.has(key)) geoCache.set(key, meshToGeometry(THREE, shapeSolid(o, meshes).getMesh()));
    return geoCache.get(key);
  }
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b5, transparent: true, opacity: 0.45, depthWrite: false, flatShading: true });
  function rebuild() {
    for (const c of [...group.children]) { group.remove(c); if (c.material !== holeMat) c.material.dispose(); }
    for (const o of project.objects) {
      let g; try { g = geometryFor(o); } catch (e) { console.warn(e); continue; }
      const mat = o.hole ? holeMat : new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.55, flatShading: true, emissive: o.id === selected ? 0x332200 : 0 });
      const m = new THREE.Mesh(g, mat); m.userData.id = o.id;
      m.position.set(...o.pos); m.rotation.set(...o.rot.map(d => THREE.MathUtils.degToRad(d)));
      if (o.hole) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0x55606f })); m.add(e); }
      group.add(m);
    }
    const sel = group.children.find(c => c.userData.id === selected);
    if (sel) tc.attach(sel); else tc.detach();
    if (geoCache.size > 80) { // forget shapes from old slider positions
      const used = new Set(project.objects.map(o => o.type + JSON.stringify(o.params)));
      for (const [k, g] of geoCache) if (!used.has(k)) { g.dispose(); geoCache.delete(k); }
    }
    updateReadout(); V.redraw();
  }
  const obj = (id) => project.objects.find(o => o.id === id);

  function designSize() {
    const b = new THREE.Box3();
    for (const c of group.children) if (!obj(c.userData.id)?.hole) b.expandByObject(c);
    if (b.isEmpty()) return 60;
    const s = b.getSize(new THREE.Vector3()); return Math.max(s.x, s.y, s.z);
  }
  function updateReadout() {
    const b = new THREE.Box3();
    for (const c of group.children) if (!obj(c.userData.id)?.hole) b.expandByObject(c);
    if (b.isEmpty()) { sizeReadout.textContent = 'Add a shape to start!'; return; }
    const s = b.getSize(new THREE.Vector3());
    const warn = b.min.z < -0.3 ? ' ⚠️ part is under the floor' : (b.min.z > 0.3 ? ' ⚠️ floating above the floor' : '');
    const big = (s.x > 210 || s.y > 210 || s.z > 250) ? ' ⚠️ too big for the printer' : '';
    sizeReadout.textContent = `Design size: ${s.x.toFixed(0)} × ${s.y.toFixed(0)} × ${s.z.toFixed(0)} mm` + warn + big;
    sizeReadout.classList.toggle('warn', !!(warn || big));
  }

  function changed() {
    dirty = true; saveState.textContent = 'Saving…';
    undoBtn.disabled = !undo.length; redoBtn.disabled = !redo.length;
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 800);
  }
  async function save() {
    clearTimeout(saveTimer);
    if (!dirty) return;
    const was = selected; tc.detach(); select(null, true);
    project.thumb = V.snapshot();
    select(was, true);
    await saveProject(project); dirty = false; saveState.textContent = 'Saved ✓';
  }
  function commit(fn) { undo.push(snap()); redo.length = 0; fn(); rebuild(); renderSide(); changed(); }
  function doUndo() { if (!undo.length) return; redo.push(snap()); project.objects = JSON.parse(undo.pop()); if (!obj(selected)) selected = null; rebuild(); renderSide(); changed(); }
  function doRedo() { if (!redo.length) return; undo.push(snap()); project.objects = JSON.parse(redo.pop()); if (!obj(selected)) selected = null; rebuild(); renderSide(); changed(); }

  function dropToFloor(o) {
    try { const b = objectBounds(o, meshes); o.pos[2] = +(o.pos[2] - b.min[2]).toFixed(2); } catch (e) { /* ignore */ }
  }
  function add(type, hole = false, extra = {}) {
    const o = newObject(type, { hole, color: COLORS[project.objects.length % 8], ...extra });
    commit(() => { placeInFreeSpot(o); project.objects.push(o); selected = o.id; });
  }
  // New shapes go to the nearest empty spot on the bed, so they don't hide inside others.
  function placeInFreeSpot(o) {
    dropToFloor(o);
    const boxes = project.objects.filter(x => !x.hole).map(x => { try { return objectBounds(x, meshes); } catch { return null; } }).filter(Boolean);
    let mine; try { mine = objectBounds(o, meshes); } catch { return; }
    const hw = (mine.max[0] - mine.min[0]) / 2 + 3, hd = (mine.max[1] - mine.min[1]) / 2 + 3;
    const free = (x, y) => boxes.every(b => x + hw < b.min[0] || x - hw > b.max[0] || y + hd < b.min[1] || y - hd > b.max[1]);
    for (let r = 0; r <= 100; r += 5) {
      const steps = r === 0 ? 1 : Math.ceil(2 * Math.PI * r / 10);
      for (let k = 0; k < steps; k++) {
        const a = 2 * Math.PI * k / steps, x = Math.round(r * Math.cos(a)), y = Math.round(r * Math.sin(a));
        if (Math.abs(x) + hw < 110 && Math.abs(y) + hd < 110 && free(x, y)) { o.pos[0] = x; o.pos[1] = y; return; }
      }
    }
  }
  async function importSTL(e) {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (!/\.stl$/i.test(f.name)) { toast('Pick a file that ends in .stl', 'bad'); return; }
    try {
      const m = parseSTL(await f.arrayBuffer());
      const id = 'm' + Date.now().toString(36);
      meshes[id] = m; await saveMesh(id, m);
      add('mesh', false, { name: f.name.replace(/\.stl$/i, ''), params: { meshId: id, scale: 100 } });
      toast('Imported ' + f.name);
    } catch (err) { console.error(err); delete meshes[e.target.dataset?.id]; toast('Sorry, that STL file could not be opened. It might have gaps in it.', 'bad'); }
  }
  function select(id, quiet) {
    selected = id;
    for (const c of group.children) {
      const o = obj(c.userData.id); if (!o || o.hole) continue;
      c.material.emissive.setHex(c.userData.id === id ? 0x332200 : 0);
    }
    const sel = group.children.find(c => c.userData.id === id);
    if (sel) tc.attach(sel); else tc.detach();
    if (!quiet) renderSide();
    V.redraw();
  }
  function setMode(m) { tc.setMode(m); modeMove.classList.toggle('on', m === 'translate'); modeTurn.classList.toggle('on', m === 'rotate'); }

  // click to select
  const ray = new THREE.Raycaster(); let down = null;
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('pointerup', onUp);
  function onDown(e) { down = [e.clientX, e.clientY]; }
  function onUp(e) {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || tc.dragging) return;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(group.children, false)[0];
    select(hit ? hit.object.userData.id : null);
  }
  function onKey(e) {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const o = obj(selected);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && o) { e.preventDefault(); duplicate(o); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && o) { e.preventDefault(); remove(o); }
    else if (o && e.key.startsWith('Arrow')) {
      e.preventDefault(); const s = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
      commit(() => { o.pos[0] += d[0]; o.pos[1] += d[1]; });
    } else if (e.key === 'Escape') select(null);
    else if (e.key === 'm') setMode('translate'); else if (e.key === 'r' || e.key === 't') setMode('rotate');
  }
  document.addEventListener('keydown', onKey);

  function duplicate(o) { const c = JSON.parse(JSON.stringify(o)); c.id = Math.random().toString(36).slice(2, 9); c.pos[0] += 10; c.pos[1] += 10; commit(() => { project.objects.push(c); selected = c.id; }); }
  function remove(o) { commit(() => { project.objects = project.objects.filter(x => x !== o); selected = null; }); }

  // ---------- side panel ----------
  function numField(label, value, onSet, info = {}) {
    const inp = h('input', { type: 'number', class: 'num', value: +(+value).toFixed(2), step: info.step || 1, min: info.min, max: info.max });
    const range = info.min != null ? h('input', { type: 'range', class: 'range', min: info.min, max: Math.min(info.max, Math.max(+value * 3, 50)), step: info.step || 0.5, value }) : null;
    let start = null;
    const set = (v, final) => {
      v = Math.max(info.min ?? -999, Math.min(info.max ?? 999, +v)); if (!isFinite(v)) return;
      if (start === null) start = snap();
      onSet(v); rebuild();
      if (final) { if (start !== snap()) { undo.push(start); redo.length = 0; changed(); } start = null; inp.value = +(+v).toFixed(2); }
    };
    inp.addEventListener('change', () => set(inp.value, true));
    if (range) { range.addEventListener('input', () => { inp.value = range.value; set(range.value, false); }); range.addEventListener('change', () => set(range.value, true)); }
    return h('label', { class: 'field' }, h('span', { class: 'lbl' }, label, info.unit ? h('small', {}, ' ' + info.unit) : '',
      info.tip ? h('button', { class: 'tip', title: info.tip, onclick: (e) => { e.preventDefault(); toast(info.tip); } }, '?') : ''), h('div', { class: 'row' }, range, inp));
  }

  function renderSide() {
    const o = obj(selected);
    if (!o) {
      side.replaceChildren(
        h('h3', {}, 'Tips'),
        h('ul', { class: 'tips' },
          h('li', {}, 'Click a shape on the left to add it.'),
          h('li', {}, 'Click a shape in your design to pick it. Drag the arrows to move it.'),
          h('li', {}, 'Holes cut away from solid shapes, like a cookie cutter. A hole cuts the shapes that are above it in the parts list.'),
          h('li', {}, 'Drag on empty space to look around. Scroll to zoom in and out.'),
          h('li', {}, 'Each grid square is 10 mm. That is 1 centimeter!')),
        lesson ? lessonCard(lesson) : '',
        h('h3', {}, 'Parts in this design'),
        h('div', { class: 'parts' }, project.objects.map(p => h('button', { class: 'part', onclick: () => select(p.id) },
          h('span', { class: 'dot', style: { background: p.hole ? 'repeating-linear-gradient(45deg,#9aa4b5 0 3px,#fff 3px 6px)' : p.color } }), p.name))));
      return;
    }
    const info = SHAPES[o.type];
    const fields = [];
    for (const [k, v] of Object.entries(o.params)) {
      if (k === 'meshId') continue;
      if (k === 'text') {
        const inp = h('input', { class: 'input', value: v, maxlength: 24 });
        inp.addEventListener('input', () => { o.params.text = inp.value || ' '; rebuild(); });
        inp.addEventListener('change', () => { changed(); });
        inp.addEventListener('focus', () => { undo.push(snap()); redo.length = 0; });
        fields.push(h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Words'), inp));
        continue;
      }
      fields.push(numField(PARAM_INFO[k]?.label || k, v, (nv) => { o.params[k] = nv; }, PARAM_INFO[k] || {}));
    }
    side.replaceChildren(
      h('div', { class: 'row' }, h('span', { class: 'big-ico' }, info.icon), h('input', { class: 'input name', value: o.name, onchange: (e) => { o.name = e.target.value; changed(); } })),
      h('div', { class: 'seg' },
        h('button', { class: 'seg-btn' + (o.hole ? '' : ' on'), onclick: () => commit(() => (o.hole = false)) }, '🧱 Solid'),
        h('button', { class: 'seg-btn' + (o.hole ? ' on' : ''), onclick: () => commit(() => (o.hole = true)) }, '🕳️ Hole')),
      o.hole ? '' : h('div', { class: 'swatches' }, COLORS.map(c => h('button', { class: 'sw' + (c === o.color ? ' on' : ''), style: { background: c }, title: 'Color', onclick: () => commit(() => (o.color = c)) }))),
      h('h4', {}, 'Size'), ...fields,
      h('h4', {}, 'Position'),
      h('div', { class: 'xyz' },
        numField('X ↔', o.pos[0], (v) => (o.pos[0] = v), { step: 1 }),
        numField('Y ↕', o.pos[1], (v) => (o.pos[1] = v), { step: 1 }),
        numField('Z ⬆', o.pos[2], (v) => (o.pos[2] = v), { step: 0.5 })),
      h('h4', {}, 'Turn it'),
      h('div', { class: 'turns' },
        h('button', { class: 'btn ghost', onclick: () => commit(() => { o.rot[2] = (o.rot[2] + 90) % 360; }) }, '↻ Spin'),
        h('button', { class: 'btn ghost', onclick: () => commit(() => { o.rot[0] = (o.rot[0] + 90) % 360; dropToFloor(o); }) }, '⤵ Tip forward'),
        h('button', { class: 'btn ghost', onclick: () => commit(() => { o.rot[1] = (o.rot[1] + 90) % 360; dropToFloor(o); }) }, '⤸ Roll'),
        h('button', { class: 'btn ghost', onclick: () => commit(() => { o.rot = [0, 0, 0]; dropToFloor(o); }) }, 'Straighten')),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => commit(() => dropToFloor(o)) }, '⬇ Drop to floor'),
        h('button', { class: 'btn', onclick: () => duplicate(o) }, '⧉ Copy'),
        h('button', { class: 'btn danger', onclick: () => remove(o) }, '🗑 Delete')),
      h('button', { class: 'btn ghost full', onclick: () => select(null) }, 'Done'));
  }

  function lessonCard(t) {
    return h('div', { class: 'lesson' }, h('h3', {}, t.emoji + ' ' + t.title),
      h('div', { class: 'lbl' }, 'What you will learn'), h('ul', {}, t.learn.map(l => h('li', {}, l))),
      h('div', { class: 'lbl' }, 'Steps'), h('ol', {}, t.steps.map(l => h('li', {}, l))),
      h('div', { class: 'challenge' }, h('b', {}, '🏆 Challenge: '), t.challenge));
  }
  function lessonBox() { modal(lesson.emoji + ' ' + lesson.title, lessonCard(lesson)); }

  async function rename() {
    const n = await ask('Rename project', 'Project name', project.name);
    if (n) { project.name = n.trim() || project.name; nameEl.textContent = project.name; dirty = true; save(); }
  }
  async function goPrint() {
    if (!project.objects.some(o => !o.hole)) { toast('Add a shape first!', 'bad'); return; }
    dirty = true; await save(); nav('#/print/' + project.id);
  }

  // initial view
  rebuild(); renderSide(); undoBtn.disabled = redoBtn.disabled = true;
  V.view('iso', designSize());
  if (!project.thumb) { dirty = true; setTimeout(save, 300); }

  return async () => {
    await save();
    document.removeEventListener('keydown', onKey);
    renderer.domElement.removeEventListener('pointerdown', onDown);
    renderer.domElement.removeEventListener('pointerup', onUp);
    tc.detach(); tc.dispose(); controls.enabled = true;
    for (const g of geoCache.values()) g.dispose();
    V.unmount();
  };
}

// Combine the whole design into one printable mesh.
export async function designMesh(project) {
  const meshes = {};
  for (const o of project.objects) if (o.type === 'mesh' && !meshes[o.params.meshId]) meshes[o.params.meshId] = await getMesh(o.params.meshId);
  const man = combine(project.objects, meshes);
  if (!man) return null;
  const m = man.getMesh(); man.delete();
  return { verts: m.vertProperties.slice(), tris: m.triVerts.slice() };
}

// Render a picture of a design (used for the STEM project cards on the dashboard).
export async function renderThumb(objects, w = 320, hgt = 240) {
  const V = getViewer(); const { THREE } = V;
  const project = { objects };
  const m = await designMesh(project);
  if (!m) return null;
  const stage = makeStage(THREE);
  const geo = meshToGeometry(THREE, { vertProperties: m.verts, triVerts: m.tris, numProp: 3 });
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: objects.find(o => !o.hole)?.color || '#4f8cff', flatShading: true, roughness: 0.55 }));
  stage.add(mesh);
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: w + 'px', height: hgt + 'px' });
  document.body.append(host);
  V.mount(host, stage);
  geo.computeBoundingBox(); const s = geo.boundingBox.getSize(new THREE.Vector3());
  const size = Math.max(s.x, s.y, s.z);
  const c = geo.boundingBox.getCenter(new THREE.Vector3());
  V.camera.position.set(c.x + size * 0.3, c.y - size * 0.95, c.z + size * 0.75);
  V.controls.target.copy(c); V.controls.update();
  const url = V.snapshot(w, hgt);
  V.unmount(); host.remove(); geo.dispose();
  return url;
}
