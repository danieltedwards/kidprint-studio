// A small, dependable slicer for the Sovol SV06. It cuts the solid into layers,
// draws walls, top/bottom skins and infill, and writes Marlin G-code.
// Runs in a Web Worker (and in Node for tests).

export const SV06 = {
  name: 'Sovol SV06',
  bedX: 220, bedY: 220, maxZ: 250,
  nozzle: 0.4, filament: 1.75,
  retract: 0.8, retractSpeed: 40, // direct drive extruder: short retractions
  travelSpeed: 150,
};

export const QUALITY = {
  draft:  { label: 'Fast (thick layers)', layer: 0.28 },
  normal: { label: 'Normal', layer: 0.2 },
  fine:   { label: 'Fine (thin layers, slow)', layer: 0.12 },
};

// Filament presets. Matte PLA (3DHoJor) recommends 215 °C nozzle, 45–60 °C bed.
export const MATERIALS = {
  matte: { label: 'Matte PLA', nozzleTemp: 215, firstLayerNozzle: 220, bedTemp: 60 },
  pla:   { label: 'Regular PLA', nozzleTemp: 205, firstLayerNozzle: 210, bedTemp: 60 },
};

export function defaultSettings() {
  return {
    quality: 'normal', infill: 15, walls: 2, brim: false, skirt: true, material: 'matte',
    ...MATERIALS.matte,
    speedWall: 40, speedOuter: 30, speedInfill: 70, speedSkin: 45, speedFirst: 20,
    levelEachPrint: true, filamentCostPerKg: 20, supports: true,
  };
}

const PI = Math.PI;

function startGcode(s, M = SV06) {
  return [
    '; --- start: Sovol SV06 (Marlin) ---',
    'M140 S' + s.bedTemp + ' ; start heating bed',
    'M104 S150 ; warm nozzle (not hot enough to ooze while probing)',
    'G90 ; absolute positions',
    'M83 ; relative extrusion',
    'M190 S' + s.bedTemp + ' ; wait for bed',
    'G28 ; home all axes',
    s.levelEachPrint ? 'G29 ; probe the bed (auto bed leveling)' : 'M420 S1 ; use the saved bed mesh',
    'M109 S' + s.firstLayerNozzle + ' ; wait for nozzle',
    'G92 E0',
    'G1 Z2 F3000',
    'G1 X3 Y20 F6000',
    'G1 Z0.28 F1200',
    'G1 X3 Y190 E15 F1500 ; purge line',
    'G1 X3.5 Y190 F6000',
    'G1 X3.5 Y20 E15 F1500 ; second purge line',
    'G1 E-' + M.retract + ' F' + M.retractSpeed * 60,
    'G1 Z2 F3000',
    '; --- end of start ---',
  ];
}

function endGcode() {
  return [
    '; --- end ---',
    'G91 ; relative positions',
    'G1 E-2 F2400 ; pull filament back',
    'G1 Z10 F600 ; lift nozzle away from the print',
    'G90',
    'G1 X10 Y200 F4000 ; present the print',
    'M106 S0 ; fan off',
    'M104 S0 ; nozzle off',
    'M140 S0 ; bed off',
    'M84 X Y E ; motors off (keep Z)',
    'M300 S440 P200 ; beep',
  ];
}

// ---- 2D helpers ---------------------------------------------------------
function polyArea(p) { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return a / 2; }
function polyLen(p, closed = true) { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (closed && p.length > 1) l += Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]); return l; }

// Parallel lines at `angle` with `spacing`, clipped to the polygons (even-odd).
function hatch(polys, spacing, angleDeg, phase = 0) {
  if (!polys.length) return [];
  const a = angleDeg * PI / 180, c = Math.cos(a), s = Math.sin(a);
  const rot = polys.map(p => p.map(([x, y]) => [x * c + y * s, -x * s + y * c]));
  let minY = Infinity, maxY = -Infinity;
  for (const p of rot) for (const [, y] of p) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const lines = [];
  const start = Math.ceil((minY - phase) / spacing) * spacing + phase;
  for (let y = start; y <= maxY; y += spacing) {
    const xs = [];
    for (const p of rot) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [x1, y1] = p[j], [x2, y2] = p[i];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1));
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] - xs[k] < 0.3) continue;
      lines.push([[xs[k] * c - y * s, xs[k] * s + y * c], [xs[k + 1] * c - y * s, xs[k + 1] * s + y * c]]);
    }
  }
  return lines;
}

// Greedy ordering of line segments to keep travel short.
function orderLines(lines, from) {
  const out = []; const used = new Uint8Array(lines.length); let cur = from;
  for (let n = 0; n < lines.length; n++) {
    let best = -1, bestD = Infinity, flip = false;
    for (let i = 0; i < lines.length; i++) {
      if (used[i]) continue;
      const [p, q] = lines[i];
      const d1 = (p[0] - cur[0]) ** 2 + (p[1] - cur[1]) ** 2, d2 = (q[0] - cur[0]) ** 2 + (q[1] - cur[1]) ** 2;
      if (d1 < bestD) { bestD = d1; best = i; flip = false; }
      if (d2 < bestD) { bestD = d2; best = i; flip = true; }
    }
    used[best] = 1;
    const l = flip ? [lines[best][1], lines[best][0]] : lines[best];
    out.push(l); cur = l[1];
  }
  return out;
}

// Start each loop at its back-most point so the seam lines up neatly.
function seamStart(p) {
  let bi = 0; for (let i = 1; i < p.length; i++) if (p[i][1] > p[bi][1] + 1e-6 || (Math.abs(p[i][1] - p[bi][1]) < 1e-6 && p[i][0] < p[bi][0])) bi = i;
  return p.slice(bi).concat(p.slice(0, bi));
}

// ---- main ---------------------------------------------------------------
// wasm: manifold-3d module; mesh: {verts, tris}; returns {gcode, layers, stats, warnings}
export function slice(wasm, mesh, userSettings = {}, onProgress = () => {}) {
  const s = { ...defaultSettings(), ...userSettings };
  const P = SV06;
  const { Manifold, CrossSection } = wasm;
  const tmp = [];
  const keep = (x) => { tmp.push(x); return x; };

  let man = keep(new Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.verts, triVerts: mesh.tris }).merge(1e-5)));
  const bb0 = man.boundingBox();
  // Centre on the bed, sitting on the build plate.
  man = keep(man.translate([P.bedX / 2 - (bb0.min[0] + bb0.max[0]) / 2, P.bedY / 2 - (bb0.min[1] + bb0.max[1]) / 2, -bb0.min[2]]));
  const bb = man.boundingBox();
  const size = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  const warnings = [];
  if (size[0] > P.bedX - 10 || size[1] > P.bedY - 10) warnings.push({ level: 'error', text: `Too big for the printer bed! It is ${size[0].toFixed(0)} × ${size[1].toFixed(0)} mm, and the bed is ${P.bedX} × ${P.bedY} mm.` });
  if (size[2] > P.maxZ) warnings.push({ level: 'error', text: `Too tall! ${size[2].toFixed(0)} mm is taller than the printer can reach (${P.maxZ} mm).` });

  const lh = QUALITY[s.quality]?.layer || 0.2;
  const firstH = Math.max(lh, 0.24);
  const w = 0.42, wFirst = 0.5;
  const fil = PI * (P.filament / 2) ** 2;
  const zs = []; { let z = firstH; zs.push(z); while (z + lh <= size[2] + 1e-6) { z += lh; zs.push(+z.toFixed(3)); } }
  const n = zs.length;
  const topN = Math.max(3, Math.ceil(0.8 / lh)), botN = Math.max(3, Math.ceil(0.7 / lh));

  // 1) cut every layer
  const sections = [];
  for (let i = 0; i < n; i++) {
    const h = i === 0 ? firstH : lh;
    const zMid = zs[i] - h / 2;
    const cs = man.slice(zMid);
    const clean = cs.simplify(0.01); cs.delete();
    sections.push(clean);
  }
  onProgress(0.15);

  // 2) walls + the inside area left for infill
  const walls = [], inner = [];
  for (let i = 0; i < n; i++) {
    const lw = i === 0 ? wFirst : w;
    const loops = [];
    let last = null;
    for (let k = 0; k < s.walls; k++) {
      const o = sections[i].offset(-(lw / 2 + k * lw), 'Miter', 2);
      if (o.isEmpty()) { o.delete(); break; }
      loops.push(...o.toPolygons().filter(p => Math.abs(polyArea(p)) > 0.05).map(p => ({ p, outer: k === 0 })));
      if (last) last.delete(); last = o;
    }
    walls.push(loops.reverse()); // inner walls first, outer wall last
    const ins = last ? last.offset(-lw / 2 + 0.15 * lw, 'Miter', 2) : new CrossSection([]);
    if (last) last.delete();
    inner.push(ins);
  }
  onProgress(0.35);

  // 3) solid skins where there is air within a few layers above or below
  const solid = [], sparse = [];
  for (let i = 0; i < n; i++) {
    let sol;
    if (i < botN || i >= n - topN) sol = inner[i].offset(0);
    else {
      const above = CrossSection.intersection(inner.slice(i + 1, i + 1 + topN));
      const below = CrossSection.intersection(inner.slice(i - botN, i));
      const both = above.intersect(below); above.delete(); below.delete();
      const raw = inner[i].subtract(both); both.delete();
      // grow skins a little into the infill so they anchor, but keep inside the walls
      const grown = raw.offset(1.0, 'Miter', 2); raw.delete();
      sol = grown.intersect(inner[i]); grown.delete();
    }
    if (s.infill >= 99) { sol.delete(); sol = inner[i].offset(0); }
    solid.push(sol);
    sparse.push(inner[i].subtract(sol));
  }
  onProgress(0.55);

  // 4) overhang check: parts printed in mid-air
  let floatingArea = 0, overhangLayers = 0;
  for (let i = 1; i < n; i++) {
    const support = sections[i - 1].offset(w * 1.2, 'Round', 2);
    const unsupported = sections[i].subtract(support); support.delete();
    const a = unsupported.area(); unsupported.delete();
    if (a > 4) { floatingArea += a; overhangLayers++; }
  }
  // 4b) supports: thin breakaway scaffolding under anything that would be printed on air.
  // Worked out from the top down: each layer's support = (support above + overhangs two layers up)
  // minus the model (with a small side gap), and never directly on top of the model (one-layer air gap),
  // so it snaps off.
  const support = new Array(n).fill(null), iface = new Array(n).fill(null);
  let supportLayers = 0;
  if (s.supports) {
    const xyGap = 0.7, minArea = 1.5;
    const over = new Array(n).fill(null);
    for (let i = 1; i < n; i++) {
      if (zs[i] < 1.2) continue; // rounded bottom edges right at the bed print fine without help
      const g = sections[i - 1].offset(lh * 1.2, 'Round', 2); const o0 = sections[i].subtract(g); g.delete();
      const o1 = o0.offset(-0.15, 'Round', 2); o0.delete(); const o2 = o1.offset(0.15, 'Round', 2); o1.delete(); // drop hairline slivers
      // Overhangs that stay within a few mm of the layer below can be bridged (small holes, narrow gaps): no support.
      // Only pieces reaching further out than that get support.
      const reach = sections[i - 1].offset(3, 'Round', 2); const far = o2.subtract(reach); reach.delete();
      const kept = [];
      for (const q of o2.decompose()) { const t = q.intersect(far); if (t.area() > 0.05) kept.push(q); else q.delete(); t.delete(); }
      far.delete(); o2.delete();
      let o = kept.length ? CrossSection.union(kept) : new CrossSection([]); kept.forEach(q => q.delete());
      // A brand-new island (nothing at all under it, e.g. the round tip of a hat) needs support however small it starts.
      const nearBelow = sections[i - 1].offset(0.6, 'Round', 2); // same reach as the final check below
      for (const isl of sections[i].decompose()) {
        // right at the edge of something below, it can grow out sideways like any overhang; otherwise it truly floats
        const t = isl.intersect(nearBelow); const touching = t.area() > 0.01; t.delete();
        if (!touching && isl.area() > 0.3) { const wide = isl.offset(1.0, 'Round', 2); const u = o.add(wide); o.delete(); wide.delete(); o = u; }
        isl.delete();
      }
      nearBelow.delete();
      if (o.area() > 0.05) over[i] = o; else o.delete();
    }
    // Tiny bits of support are made wider (so the column can stand up) instead of being dropped.
    const clean = (c) => {
      const parts = c.decompose(); c.delete();
      const keep2 = [];
      for (const q of parts) { if (q.area() < 0.02) { q.delete(); continue; } if (q.area() < minArea) { keep2.push(q.offset(0.9, 'Round', 2)); q.delete(); } else keep2.push(q); }
      if (!keep2.length) return null;
      const u = CrossSection.union(keep2); keep2.forEach(q => q.delete()); const sm = u.simplify(0.05); u.delete(); return sm;
    };
    for (let i = n - 3; i >= 0; i--) {
      const parts = [support[i + 1], over[i + 2]].filter(Boolean);
      if (!parts.length) continue;
      let need = CrossSection.union(parts);
      const g = sections[i].offset(xyGap, 'Round', 2); let t = need.subtract(g); g.delete(); need.delete();
      if (i > 0) { const g2 = sections[i - 1].offset(xyGap, 'Round', 2); const t2 = t.subtract(g2); g2.delete(); t.delete(); t = t2; }
      support[i] = clean(t);
      if (support[i]) { const g3 = sections[i].offset(xyGap * 0.6, 'Round', 2); const t3 = support[i].subtract(g3); g3.delete(); support[i].delete(); support[i] = t3.area() > 0.02 ? t3 : (t3.delete(), null); }
      if (support[i] && over[i + 2]) { const f = support[i].intersect(over[i + 2]); if (f.area() > 0.5) iface[i] = f; else f.delete(); }
      if (support[i]) supportLayers++;
    }
    over.forEach(o => o && o.delete());
  }
  // Print-in-place joints: gaps thinner than about 0.26 mm melt shut with a 0.4 mm nozzle (often after shrinking a model).
  { let fused = 0, checked = 0, bodies = 0, lost = 0;
    for (let i = 2; i < n; i += 3) {
      const parts = sections[i].decompose(); const cnt = parts.filter(q => q.area() > 0.5).length; parts.forEach(q => q.delete());
      if (cnt < 2) continue; checked++; bodies += cnt;
      const g = sections[i].offset(0.13, 'Round', 2); const p2 = g.decompose(); const cnt2 = p2.filter(q => q.area() > 0.5).length; p2.forEach(q => q.delete()); g.delete();
      if (cnt2 < cnt) { fused++; lost += cnt - cnt2; }
    }
    if (fused >= 2 && lost >= bodies * 0.05) warnings.push({ level: 'warn', text: 'Some gaps between parts are thinner than about a quarter of a millimeter, so they will probably melt together. If parts are meant to move or twist (print-in-place), print it bigger, closer to the size it was designed at.' }); }
  // Every island must have the model or support under it (support stops one layer short, so look two down).
  let unheld = 0;
  for (let i = 1; i < n; i++) {
    const under = [sections[i - 1], support[i - 1], i > 1 ? support[i - 2] : null, i > 1 ? sections[i - 2] : null].filter(Boolean);
    const below = CrossSection.union(under); const g = below.offset(w * 1.5, 'Round', 2); below.delete();
    for (const isl of sections[i].decompose()) { const t = isl.intersect(g); if (t.area() < 0.01 && isl.area() > 0.3) unheld++; t.delete(); isl.delete(); }
    g.delete();
  }
  if (unheld) warnings.push({ level: 'error', text: `${unheld} small part${unheld > 1 ? 's start' : ' starts'} in mid-air with nothing under it. Make it touch the rest of the design or turn on Supports.` });
  // Pieces that never join the rest: supports hold them up, but they fall off when the supports come away.
  { const pieces = man.decompose(); const boxes = pieces.map(q => q.boundingBox());
    const near = (a, b) => [0, 1, 2].every(k => a.min[k] <= b.max[k] + 0.3 && b.min[k] <= a.max[k] + 0.3);
    const loose = boxes.filter((b, i) => b.min[2] > firstH && pieces[i].volume() > 1 && !boxes.some((o, j) => j !== i && near(b, o) && o.min[2] < b.min[2])).length;
    pieces.forEach(q => q.delete());
    if (loose) warnings.push({ level: 'warn', text: `${loose === 1 ? 'One piece doesn\u2019t' : loose + ' pieces don\u2019t'} touch the rest of the design. ${loose === 1 ? 'It' : 'They'} will print on supports, but come loose when the supports are snapped off. In the designer, slide ${loose === 1 ? 'it' : 'them'} so ${loose === 1 ? 'it overlaps' : 'they overlap'} the body, or glue ${loose === 1 ? 'it' : 'them'} on after.` }); }
  if (supportLayers > 0) warnings.push({ level: 'warn', text: `Some parts hang over air, so the printer will build thin breakaway supports under them (like scaffolding). When the print is done, a grown-up can snap or peel them off with pliers.` });
  else if (overhangLayers > 0 && !s.supports) warnings.push({ level: floatingArea > 400 ? 'error' : 'warn', text: `Some parts hang over air on ${overhangLayers} layer${overhangLayers > 1 ? 's' : ''}. The printer can't print on nothing! Turn on Supports, turn it so a flat side is down, or add a block underneath to hold it up.` });
  if (sections[0].isEmpty() || sections[0].area() < 1) warnings.push({ level: 'error', text: 'Nothing touches the bed! Use "Drop to floor" so your design sits on the build plate.' });
  else if (sections[0].area() < 25 && size[2] > 15) warnings.push({ level: 'warn', text: 'Only a tiny part touches the bed, so it might fall over. Try turning on "Brim" to give it a wider foot.' });

  // 5) toolpaths -> G-code
  const out = [];
  out.push('; Made with KidPrint Studio for the ' + P.name);
  out.push(`; ${MATERIALS[s.material]?.label || 'PLA'} ${s.nozzleTemp}/${s.bedTemp} C, layer height ${lh} mm, infill ${s.infill}%, walls ${s.walls}, supports ${supportLayers ? 'on (' + supportLayers + ' layers)' : 'none needed'}`);
  out.push(...startGcode(s, P));
  const layers = []; // preview: per layer Float32Array [x1,y1,x2,y2,type,...]
  let x = 0, y = 0, z = 2, e = 0, dist = 0, time = 0, retracted = true;
  const feed = { cur: 0 }; let curType = 0;
  const TYPE_NAMES = { 1: 'WALL-OUTER', 2: 'WALL-INNER', 3: 'SKIN', 4: 'SKIRT', 5: 'FILL', 6: 'SUPPORT' };
  const move = (nx, ny, speed, ext, h, wd, prev, type) => {
    const d = Math.hypot(nx - x, ny - y);
    if (d < 0.01) return;
    if (ext) {
      if (retracted) { out.push(`G1 E${P.retract} F${P.retractSpeed * 60}`); retracted = false; time += P.retract / P.retractSpeed; }
      if (type !== curType) { out.push(';TYPE:' + TYPE_NAMES[type]); curType = type; } // lets previews (KidPrint, OctoPrint) color the lines
      const de = d * wd * h / fil * (ext === true ? 1 : ext);
      e += de;
      out.push(`G1 X${nx.toFixed(3)} Y${ny.toFixed(3)} E${de.toFixed(5)}` + (feed.cur !== speed ? ` F${speed * 60}` : ''));
      prev.push(x, y, nx, ny, type);
    } else {
      if (d > 1.5 && !retracted) { out.push(`G1 E-${P.retract} F${P.retractSpeed * 60}`); retracted = true; time += P.retract / P.retractSpeed; }
      out.push(`G0 X${nx.toFixed(3)} Y${ny.toFixed(3)}` + (feed.cur !== speed ? ` F${speed * 60}` : ''));
      prev.push(x, y, nx, ny, 0);
    }
    feed.cur = speed;
    time += d / speed * 1.25 + 0.01; dist += ext ? d : 0;
    x = nx; y = ny;
  };
  const loop = (p, speed, h, wd, prev, type) => {
    p = seamStart(p);
    move(p[0][0], p[0][1], P.travelSpeed, false, h, wd, prev);
    for (let i = 1; i < p.length; i++) move(p[i][0], p[i][1], speed, true, h, wd, prev, type);
    move(p[0][0], p[0][1], speed, true, h, wd, prev, type);
  };
  const lines = (ls, speed, h, wd, prev, type) => {
    for (const [a, b] of orderLines(ls, [x, y])) {
      const near = Math.hypot(a[0] - x, a[1] - y) < 2 * w + 0.5;
      if (near) move(a[0], a[1], speed, true, h, wd, prev, type); // short connecting line
      else move(a[0], a[1], P.travelSpeed, false, h, wd, prev);
      move(b[0], b[1], speed, true, h, wd, prev, type);
    }
  };

  for (let i = 0; i < n; i++) {
    const h = i === 0 ? firstH : lh, wd = i === 0 ? wFirst : w;
    const prev = [];
    out.push(`;LAYER:${i}`);
    out.push(`M117 Layer ${i + 1}/${n}`);
    if (!retracted) { out.push(`G1 E-${P.retract} F${P.retractSpeed * 60}`); retracted = true; }
    out.push(`G0 Z${zs[i].toFixed(3)} F600`); z = zs[i];
    if (i === 1) out.push('M104 S' + s.nozzleTemp);
    if (i === 1) out.push('M106 S128 ; fan half');
    if (i === 2) out.push('M106 S255 ; fan full');
    const sp = (v) => (i === 0 ? s.speedFirst : v);

    if (i === 0 && (s.skirt || s.brim)) {
      if (s.brim) {
        for (let k = 8; k >= 1; k--) { const o = sections[0].offset(k * wd - wd / 2, 'Round', 2); for (const p of o.toPolygons()) if (polyArea(p) > 0) loop(p, sp(25), h, wd, prev, 4); o.delete(); }
      } else {
        const hull = sections[0].hull(); const o = hull.offset(5, 'Round', 2); hull.delete();
        for (const p of o.toPolygons()) loop(p, sp(25), h, wd, prev, 4); o.delete();
      }
    }
    if (support[i]) {
      // support first (while the model is lower), straight lines that stack on the layer below; dense just under the part
      const sp3 = support[i].toPolygons();
      for (const p of sp3) if (Math.abs(polyArea(p)) < 25) loop(p, sp(40), h, wd, prev, 6); // small columns get an outline so they stand up
      const ip = iface[i] ? iface[i].toPolygons() : [];
      const rest = iface[i] ? support[i].subtract(iface[i]) : null;
      lines(hatch(rest ? rest.toPolygons() : sp3, 2.0, 0), sp(50), h, wd, prev, 6);
      if (rest) rest.delete();
      if (ip.length) lines(hatch(ip, 0.9, 90), sp(40), h, wd, prev, 6);
    }
    for (const { p, outer } of walls[i]) loop(p, sp(outer ? s.speedOuter : s.speedWall), h, wd, prev, outer ? 1 : 2);
    const solidPolys = solid[i].toPolygons();
    if (solidPolys.length) lines(hatch(solidPolys, wd, i % 2 ? 45 : -45), sp(s.speedSkin), h, wd, prev, 3);
    if (s.infill > 0 && s.infill < 99) {
      const sp2 = sparse[i].toPolygons();
      if (sp2.length) lines(hatch(sp2, w / (s.infill / 100), i % 2 ? 45 : 135, 0), sp(s.speedInfill), h, wd, prev, 5);
    }
    layers.push({ z: zs[i], segs: new Float32Array(prev) });
    if (i % 10 === 0) onProgress(0.55 + 0.45 * i / n);
  }
  out.push(...endGcode());

  for (const a of [sections, inner, solid, sparse]) a.forEach(c => c.delete());
  support.forEach(c => c && c.delete()); iface.forEach(c => c && c.delete());
  tmp.forEach(t => t.delete());

  const grams = e * fil / 1000 * 1.24; // PLA ≈ 1.24 g/cm³
  const stats = {
    layers: n, layerHeight: lh, minutes: Math.round(time / 60 + (s.levelEachPrint ? 3 : 0.5) + 2),
    meters: +(e / 1000).toFixed(2), grams: +grams.toFixed(1),
    cost: +(grams / 1000 * s.filamentCostPerKg).toFixed(2),
    size: size.map(v => +v.toFixed(1)),
  };
  out.splice(2, 0, `; estimated time ${stats.minutes} min, filament ${stats.meters} m (${stats.grams} g)`);
  return { gcode: out.join('\n') + '\n', layers, stats, warnings };
}
