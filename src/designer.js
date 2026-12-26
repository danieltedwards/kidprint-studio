// The kid-friendly 3D designer.
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { getViewer, makeStage, meshToGeometry } from './viewer.js';
import { SHAPES, PARAM_INFO } from './shapes.js';
import { shapeSolid, objectBounds, newObject, combine, layPiecesFlat } from './scene.js';
import { TEMPLATES, COLORS } from './templates.js';
import { h, toast, ask, modal } from './ui.js';
import { saveProject, saveMesh, getMesh } from './store.js';
import { readModelFile, partsToObjects } from './librarypage.js';
import { openGcodeFile, GCODE_RE } from './gcodepage.js';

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
  const undoBtn = h('button', { class: 'btn ghost', title: 'Undo (Ctrl+Z)', onclick: doUndo }, h('span', {}, '↶'), h('span', { class: 't' }, ' Undo'));
  const redoBtn = h('button', { class: 'btn ghost', title: 'Redo (Ctrl+Y)', onclick: doRedo }, h('span', {}, '↷'), h('span', { class: 't' }, ' Redo'));
  const modeMove = h('button', { class: 'tool on', title: 'Drag a shape to slide it around. Drag the blue arrow to lift it up.', onclick: () => setMode('translate') }, h('span', {}, '✋'), h('span', { class: 't' }, ' Move'));
  const modeSize = h('button', { class: 'tool', title: 'Drag the little cubes to make it bigger or smaller.', onclick: () => setMode('scale') }, h('span', {}, '⤢'), h('span', { class: 't' }, ' Size'));
  const modeTurn = h('button', { class: 'tool', title: 'Drag the rings to turn it.', onclick: () => setMode('rotate') }, h('span', {}, '⟳'), h('span', { class: 't' }, ' Turn'));
  // The hint fades by itself after a few seconds; tapping it hides hints for good on this device.
  let hintsOff = localStorage.getItem('kp-hints-off') === '1', hintTimer = 0;
  const hint = h('div', { class: 'view-hint', title: 'Tap to hide tips', onclick: () => { hintsOff = true; localStorage.setItem('kp-hints-off', '1'); hint.classList.add('gone'); toast('Tips hidden. Tips & parts are still in the panel.'); } });
  const designerEl = h('div', { class: 'designer' });
  const fullBtn = h('button', { class: 'tool full-btn', title: 'Show just the design', onclick: () => setFull(!designerEl.classList.contains('full')) }, h('span', {}, '⛶'), h('span', { class: 't' }, ' Full screen'));
  const panelBtn = h('button', { class: 'panel-btn', onclick: () => { designerEl.classList.toggle('side-min'); updateHint(); } });
  function setFull(on) {
    designerEl.classList.toggle('full', on);
    fullBtn.replaceChildren(h('span', {}, on ? '✕' : '⛶'), h('span', { class: 't' }, on ? ' Exit full screen' : ' Full screen'));
    try { if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch { /* not supported, e.g. iPad */ }
    V.redraw();
  }
  const onFsChange = () => { if (!document.fullscreenElement && designerEl.classList.contains('full')) setFull(false); };
  document.addEventListener('fullscreenchange', onFsChange);
  const phone = matchMedia('(max-width: 600px)');
  if (phone.matches) designerEl.classList.add('side-min');
  const sizeReadout = h('div', { class: 'size-readout' });
  const palette = h('div', { class: 'palette' },
    h('div', { class: 'pal-title' }, 'Add a shape'),
    h('div', { class: 'pal-grid' }, PALETTE.map(t => h('button', { class: 'pal', title: SHAPES[t].name, onclick: () => add(t) }, h('span', { class: 'pal-ico' }, SHAPES[t].icon), h('span', {}, SHAPES[t].name)))),
    h('button', { class: 'pal wide', onclick: () => add('box', true) }, h('span', { class: 'pal-ico' }, '🕳️'), h('span', {}, 'Hole')),
    h('label', { class: 'pal wide file' }, h('span', { class: 'pal-ico' }, '📥'), h('span', {}, 'Import STL/3MF'), h('input', { type: 'file', onchange: importSTL })),
  );
  root.replaceChildren(
    h(designerEl, {},
      h('header', { class: 'bar' },
        h('button', { class: 'btn ghost', title: 'My projects', onclick: () => nav('#/') }, h('span', {}, '⬅'), h('span', { class: 't' }, ' My projects')),
        nameEl, saveState, h('div', { class: 'grow' }), undoBtn, redoBtn,
        h('button', { class: 'btn ghost', onclick: () => lessonBox() , style: { display: lesson ? '' : 'none' } }, h('span', {}, '📘'), h('span', { class: 't' }, ' Lesson')),
        h('button', { class: 'btn ghost', title: 'Tell the AI helper what to change', onclick: async () => { dirty = true; await save(); nav('#/ai/' + project.id); } }, h('span', {}, '🪄'), h('span', { class: 't' }, ' Ask AI')),
        h('button', { class: 'btn big go', onclick: goPrint }, h('span', {}, '🖨️'), h('span', { class: 't2' }, ' Print it!'))),
      h('div', { class: 'work' }, palette,
        h('div', { class: 'view-wrap' }, viewport,
          h('div', { class: 'view-tools' }, modeMove, modeSize, modeTurn,
            h('button', { class: 'tool', onclick: () => V.view('iso', designSize()) }, h('span', {}, '🎥'), h('span', { class: 't' }, ' Reset view')),
            h('button', { class: 'tool', onclick: () => V.view('top', designSize()) }, h('span', {}, '⬇'), h('span', { class: 't' }, ' Top')),
            h('button', { class: 'tool', onclick: () => V.view('front', designSize()) }, h('span', {}, '👀'), h('span', { class: 't' }, ' Front')), fullBtn),
          sizeReadout, hint),
        h('div', { class: 'side-wrap' }, panelBtn, side))));

  V.mount(viewport, stage);
  const tc = new TransformControls(camera, renderer.domElement);
  tc.setTranslationSnap(1); tc.setRotationSnap(THREE.MathUtils.degToRad(15)); tc.setScaleSnap(0.05);
  tc.setSize(matchMedia('(pointer: coarse)').matches ? 1.5 : 1.1);
  // One arrow per direction is easier to understand than the default pairs pointing both ways.
  for (const set of ['translate', 'scale']) for (const part of [tc._gizmo.gizmo[set], tc._gizmo.picker[set]])
    for (const c of [...part.children]) {
      if (set === 'scale' && /^(XY|YZ|XZ)$/.test(c.name)) { part.remove(c); continue; }
      if (!/^[XYZ]$/.test(c.name)) continue;
      c.geometry.computeBoundingBox(); const m = c.geometry.boundingBox.getCenter(new THREE.Vector3());
      if (Math.min(m.x, m.y, m.z) < -0.01) part.remove(c);
    }
  const helper = tc.getHelper(); stage.add(helper);
  tc.addEventListener('change', () => V.redraw());
  let before = null;
  tc.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value;
    if (e.value) before = snap();
    else {
      if (tc.mode === 'scale') finishScale();
      if (before !== snap()) { undo.push(before); redo.length = 0; changed(); } renderSide();
    }
  });
  tc.addEventListener('objectChange', () => {
    const o = obj(selected); const m = tc.object; if (!o || !m) return;
    if (tc.mode === 'scale') { keepShape(o, m.scale); updateReadout(); showScaleSize(o, m.scale); return; }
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
    if (GCODE_RE.test(f.name)) { toast('G-code is a print file that is already sliced, so it opens on its own page.'); openGcodeFile(f, nav); return; }
    if (!/\.(stl|3mf)$/i.test(f.name)) { toast('Pick a file that ends in .stl or .3mf', 'bad'); return; }
    try {
      const parts = await readModelFile(f); if (!parts) return;
      const objs = await partsToObjects(parts, f.name.replace(/\.(stl|3mf)$/i, ''));
      for (const o of objs) meshes[o.params.meshId] = await getMesh(o.params.meshId);
      commit(() => {
        if (objs.length === 1 || objs[0].placeMe) for (const o of objs) { delete o.placeMe; placeInFreeSpot(o); project.objects.push(o); }
        else { // keep the parts together, as a group, in a free spot
          for (const o of objs) project.objects.push(o);
        }
        selected = objs[0].id;
      });
      toast('Imported ' + f.name + (objs.length > 1 ? ` (${objs.length} parts)` : ''));
    } catch (err) { console.error(err); toast('Sorry, that file could not be opened.', 'bad'); }
  }
  function select(id, quiet) {
    selected = id;
    for (const c of group.children) {
      const o = obj(c.userData.id); if (!o || o.hole) continue;
      c.material.emissive.setHex(c.userData.id === id ? 0x332200 : 0);
    }
    const sel = group.children.find(c => c.userData.id === id);
    if (sel) tc.attach(sel); else tc.detach();
    if (!quiet) { if (phone.matches) designerEl.classList.toggle('side-min', !id); renderSide(); updateHint(); }
    V.redraw();
  }
  function setMode(m) {
    tc.setMode(m);
    // Moving: shapes slide on the floor when you drag them, so the gizmo only shows the blue lift arrow.
    tc.showX = tc.showY = m !== 'translate'; tc.showZ = true;
    modeMove.classList.toggle('on', m === 'translate'); modeSize.classList.toggle('on', m === 'scale'); modeTurn.classList.toggle('on', m === 'rotate');
    updateHint(); V.redraw();
  }
  function updateHint(text) {
    const m = tc.mode;
    clearTimeout(hintTimer);
    panelBtn.textContent = designerEl.classList.contains('side-min') ? (selected ? '▴ Show shape settings' : '▴ Show tips & parts') : '▾ Hide panel';
    if (hintsOff && !text) { hint.textContent = ''; return; }
    hint.classList.remove('gone');
    if (!text) hintTimer = setTimeout(() => hint.classList.add('gone'), 5000);
    hint.textContent = text || (!selected ? 'Tap a shape to pick it. Drag empty space to look around.'
      : m === 'translate' ? 'Drag the shape to slide it. Drag the blue arrow to lift it up.'
      : m === 'scale' ? 'Drag a little cube to stretch it. The white one in the middle makes it all bigger.'
      : 'Drag a ring to turn the shape.');
  }

  // ---------- size handles ----------
  // Shapes are made from numbers (width, diameter...), so stretching changes those numbers when you let go.
  const ROUND = new Set(['cylinder', 'cone', 'tube', 'star', 'heart', 'pyramid', 'text', 'gear']);
  const SAME = new Set(['sphere', 'dome', 'torus', 'mesh']);
  const far = (...f) => f.reduce((a, b) => (Math.abs(Math.log(b)) > Math.abs(Math.log(a)) ? b : a), 1);
  function keepShape(o, s) { // round things stay round while you drag
    if (SAME.has(o.type)) { const k = far(s.x, s.y, s.z); s.set(k, k, k); }
    else if (ROUND.has(o.type)) { const k = far(s.x, s.y); s.x = s.y = k; }
  }
  function scaledParams(o, s) {
    const p = { ...o.params }, xy = far(s.x, s.y), z = s.z, all = far(s.x, s.y, s.z);
    const mul = (k, f) => { if (p[k] == null) return; const i = PARAM_INFO[k] || {}; const st = i.step || 0.1;
      p[k] = Math.min(i.max ?? 999, Math.max(i.min ?? 0, Math.round(p[k] * f / st) * st)); p[k] = +p[k].toFixed(2); };
    switch (o.type) {
      case 'box': case 'wedge': mul('w', s.x); mul('d', s.y); mul('h', z); break;
      case 'sphere': case 'dome': mul('dia', all); break;
      case 'torus': mul('dia', all); mul('thick', all); break;
      case 'mesh': mul('scale', all); break;
      case 'text': mul('size', xy); mul('h', z); break;
      case 'gear': mul('toothSize', xy); mul('hole', xy); mul('h', z); break;
      default: mul('dia', xy); mul('top', xy); mul('w', xy); mul('h', z);
    }
    return p;
  }
  function showScaleSize(o, s) {
    const p = scaledParams(o, s);
    updateHint(Object.entries(p).filter(([k]) => PARAM_INFO[k]?.unit === 'mm' && p[k] !== o.params[k]).map(([k, v]) => `${PARAM_INFO[k].label} ${v} mm`).join(' · ') || ' ');
  }
  function finishScale() {
    const o = obj(selected); const m = tc.object; if (!o || !m) return;
    const s = m.scale.clone(); m.scale.set(1, 1, 1);
    if (Math.abs(s.x - 1) + Math.abs(s.y - 1) + Math.abs(s.z - 1) < 1e-3) { updateHint(); return; }
    let onFloor = false; try { onFloor = Math.abs(objectBounds(o, meshes).min[2]) < 0.3; } catch { /* ignore */ }
    o.params = scaledParams(o, s);
    if (onFloor) dropToFloor(o);
    rebuild(); updateHint();
  }

  // ---------- pick and slide with the mouse or a finger ----------
  const ray = new THREE.Raycaster(); let down = null, slide = null;
  const ndc = (e) => { const r = renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('pointermove', onMove);
  renderer.domElement.addEventListener('pointerup', onUp);
  renderer.domElement.addEventListener('pointercancel', onUp);
  function onDown(e) {
    down = [e.clientX, e.clientY];
    if (slide) { endSlide(); return; } // a second finger means zoom, not slide
    if (tc.dragging || tc.axis || !e.isPrimary || e.button > 0) return;
    ray.setFromCamera(ndc(e), camera);
    const hit = ray.intersectObjects(group.children, false)[0];
    if (!hit || tc.mode === 'rotate' && hit.object.userData.id === selected) return;
    const o = obj(hit.object.userData.id); if (!o) return;
    if (selected !== o.id) select(o.id);
    if (tc.mode !== 'translate') return; // in Size/Turn mode a tap just picks
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -hit.point.z);
    slide = { o, mesh: hit.object, plane, off: [o.pos[0] - hit.point.x, o.pos[1] - hit.point.y], before: snap(), id: e.pointerId, moved: false };
    controls.enabled = false;
    renderer.domElement.setPointerCapture(e.pointerId);
    renderer.domElement.style.cursor = 'grabbing';
  }
  function onMove(e) {
    if (!slide) { // show a hand over shapes so it is clear they can be grabbed
      if (e.pointerType === 'mouse' && !tc.dragging && !tc.axis && tc.mode === 'translate') {
        ray.setFromCamera(ndc(e), camera);
        renderer.domElement.style.cursor = ray.intersectObjects(group.children, false).length ? 'grab' : '';
      }
      return;
    }
    if (e.pointerId !== slide.id) return;
    ray.setFromCamera(ndc(e), camera);
    const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(slide.plane, p)) return;
    const x = Math.round(p.x + slide.off[0]), y = Math.round(p.y + slide.off[1]);
    if (x === slide.o.pos[0] && y === slide.o.pos[1]) return;
    slide.o.pos[0] = Math.max(-150, Math.min(150, x)); slide.o.pos[1] = Math.max(-150, Math.min(150, y)); slide.moved = true;
    slide.mesh.position.set(...slide.o.pos); updateReadout(); V.redraw();
  }
  function endSlide() {
    const s = slide; slide = null; controls.enabled = true; renderer.domElement.style.cursor = '';
    if (s.moved && s.before !== snap()) { undo.push(s.before); redo.length = 0; changed(); renderSide(); }
    return s;
  }
  function onUp(e) {
    if (slide) { if (e.pointerId === slide.id) endSlide(); down = null; return; }
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || tc.dragging) return;
    ray.setFromCamera(ndc(e), camera);
    const hit = ray.intersectObjects(group.children, false)[0];
    if (!hit) select(null); else if (hit.object.userData.id !== selected) select(hit.object.userData.id);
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
    else if (e.key === 'm') setMode('translate'); else if (e.key === 's') setMode('scale'); else if (e.key === 'r' || e.key === 't') setMode('rotate');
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
    updateHint();
    const o = obj(selected);
    if (!o) {
      side.replaceChildren(
        h('h3', {}, 'Tips'),
        h('ul', { class: 'tips' },
          h('li', {}, 'Click a shape on the left to add it.'),
          h('li', {}, 'Drag a shape to slide it around. Drag the blue arrow to lift it up.'),
          h('li', {}, 'Press ⤢ Size and drag the little cubes to stretch a shape, or type exact sizes here.'),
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

  // models just added from the library go to a free spot on the bed
  const toPlace = project.objects.filter(o => o.placeMe);
  if (toPlace.length) {
    const rest = project.objects.filter(o => !o.placeMe); project.objects = rest;
    for (const o of toPlace) { delete o.placeMe; placeInFreeSpot(o); project.objects.push(o); }
    selected = toPlace[0].id; dirty = true;
  }
  // initial view
  rebuild(); renderSide(); setMode('translate'); undoBtn.disabled = redoBtn.disabled = true;
  V.view('iso', designSize());
  if (!project.thumb || toPlace.length) { dirty = true; setTimeout(save, 300); }

  return async () => {
    await save();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFsChange);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    renderer.domElement.removeEventListener('pointerdown', onDown);
    renderer.domElement.removeEventListener('pointerup', onUp);
    renderer.domElement.removeEventListener('pointermove', onMove);
    renderer.domElement.removeEventListener('pointercancel', onUp);
    renderer.domElement.style.cursor = '';
    tc.detach(); tc.dispose(); controls.enabled = true;
    for (const g of geoCache.values()) g.dispose();
    V.unmount();
  };
}

// Combine the whole design into one printable mesh.
// Pass a color to get only the solid pieces of that color (holes still cut them), for one-color-at-a-time printing.
export async function designMesh(project, color = null, { layFlat = false } = {}) {
  const meshes = {};
  const objects = color ? project.objects.filter(o => o.hole || o.color === color) : project.objects;
  for (const o of objects) if (o.type === 'mesh' && !meshes[o.params.meshId]) meshes[o.params.meshId] = await getMesh(o.params.meshId);
  let man = combine(objects, meshes);
  if (!man) return null;
  let moved = false;
  if (layFlat) ({ man, moved } = layPiecesFlat(man));
  const m = man.getMesh(); man.delete();
  return { verts: m.vertProperties.slice(), tris: m.triVerts.slice(), moved };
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
