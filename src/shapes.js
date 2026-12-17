// Shape library: every shape the designer offers, with its kid-friendly
// controls and a builder that turns it into a solid (Manifold) centred on 0,0,0.
import FONT from './font-data.js';

export const SHAPES = {
  box:      { name: 'Block',    icon: '🟦', params: { w: 20, d: 20, h: 20, round: 0 } },
  cylinder: { name: 'Cylinder', icon: '🥫', params: { dia: 20, h: 20, sides: 0 } },
  cone:     { name: 'Cone',     icon: '🍦', params: { dia: 20, top: 0, h: 20 } },
  sphere:   { name: 'Ball',     icon: '⚽', params: { dia: 20 } },
  dome:     { name: 'Dome',     icon: '🌓', params: { dia: 20 } },
  torus:    { name: 'Donut',    icon: '🍩', params: { dia: 30, thick: 8 } },
  tube:     { name: 'Tube',     icon: '⭕', params: { dia: 20, wall: 2, h: 20 } },
  wedge:    { name: 'Ramp',     icon: '📐', params: { w: 20, d: 20, h: 20 } },
  pyramid:  { name: 'Pyramid',  icon: '🔺', params: { w: 20, h: 20 } },
  star:     { name: 'Star',     icon: '⭐', params: { dia: 30, h: 5, points: 5, pointy: 50 } },
  heart:    { name: 'Heart',    icon: '❤️', params: { w: 30, h: 5 } },
  text:     { name: 'Letters',  icon: '🔤', params: { text: 'HI', size: 12, h: 4 } },
  gear:     { name: 'Gear',     icon: '⚙️', params: { teeth: 12, toothSize: 2, h: 6, hole: 5 } },
  mesh:     { name: 'Imported', icon: '📦', params: { scale: 100 } },
};

// Friendly labels, ranges and lessons for every control the panel shows.
export const PARAM_INFO = {
  w: { label: 'Width', min: 1, max: 220, unit: 'mm' },
  d: { label: 'Depth', min: 1, max: 220, unit: 'mm' },
  h: { label: 'Height', min: 0.4, max: 200, unit: 'mm' },
  dia: { label: 'Diameter', min: 1, max: 220, unit: 'mm', tip: 'Diameter is the distance straight across a circle, through the middle.' },
  top: { label: 'Top diameter', min: 0, max: 220, unit: 'mm' },
  round: { label: 'Rounded edges', min: 0, max: 10, unit: 'mm' },
  sides: { label: 'Sides (0 = round)', min: 0, max: 12, step: 1, unit: '', tip: '3 sides is a triangle, 6 is a hexagon like a honeycomb!' },
  thick: { label: 'Thickness', min: 1, max: 100, unit: 'mm' },
  wall: { label: 'Wall', min: 0.8, max: 50, unit: 'mm', tip: 'Walls thinner than 0.8 mm are too thin for the nozzle to draw.' },
  points: { label: 'Points', min: 3, max: 12, step: 1, unit: '' },
  pointy: { label: 'Pointiness', min: 10, max: 90, step: 1, unit: '%' },
  size: { label: 'Letter size', min: 4, max: 100, unit: 'mm' },
  teeth: { label: 'Teeth', min: 6, max: 60, step: 1, unit: '', tip: 'Two gears with 10 and 20 teeth: the small one spins 2 times for every 1 turn of the big one. That is a 2:1 gear ratio!' },
  toothSize: { label: 'Tooth size', min: 1, max: 5, step: 0.5, unit: 'mm', tip: 'Gears only mesh (fit together) when their tooth size is the same.' },
  hole: { label: 'Middle hole', min: 0, max: 100, unit: 'mm' },
  scale: { label: 'Scale', min: 1, max: 1000, step: 1, unit: '%' },
};

let M; // the manifold-3d module, set by initShapes
export function initShapes(wasm) { M = wasm; }

const circ = (r, n) => { const p = []; for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; p.push([r * Math.cos(a), r * Math.sin(a)]); } return p; };
const segs = (r) => Math.max(24, Math.min(96, Math.round(r * 4)));
// Polygons must wind counter-clockwise for Manifold; flip any that don't.
function ccw(pts) {
  let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return a > 0 ? pts.slice().reverse() : pts; // shoelace variant: positive here means clockwise
}
const pos = (v, min = 0.2) => Math.max(min, Number(v) || 0);

// 2D outline of an involute spur gear (module m, z teeth, 20° pressure angle).
export function gearOutline(z, m) {
  const pa = 20 * Math.PI / 180;
  const r = m * z / 2, rb = r * Math.cos(pa), ra = r + m, rf = Math.max(r - 1.25 * m, 0.5);
  const inv = (a) => Math.tan(a) - a;
  const halfTooth = Math.PI / (2 * z) + inv(pa); // half-angle of the tooth at the base circle
  const pts = [];
  const steps = 6;
  for (let i = 0; i < z; i++) {
    const c = 2 * Math.PI * i / z;
    const flank = [];
    const rStart = Math.max(rb, rf);
    for (let s = 0; s <= steps; s++) {
      const rr = rStart + (ra - rStart) * s / steps;
      const phi = Math.acos(Math.min(1, rb / rr));
      flank.push([rr, halfTooth - inv(phi)]);
    }
    // root on the leading side, then rising flank, tip, falling flank
    pts.push([rf * Math.cos(c - halfTooth - 0.02), rf * Math.sin(c - halfTooth - 0.02)]);
    for (const [rr, a] of flank) pts.push([rr * Math.cos(c - a), rr * Math.sin(c - a)]);
    for (let k = flank.length - 1; k >= 0; k--) { const [rr, a] = flank[k]; pts.push([rr * Math.cos(c + a), rr * Math.sin(c + a)]); }
    pts.push([rf * Math.cos(c + halfTooth + 0.02), rf * Math.sin(c + halfTooth + 0.02)]);
  }
  return pts;
}

export function textContours(str, size) {
  const contours = []; let x = 0;
  for (const ch of String(str || ' ')) {
    const g = FONT.glyphs[ch] || FONT.glyphs['?'];
    for (const c of g.c) contours.push(c.map(([a, b]) => [(a + x) * size, b * size]));
    x += g.a;
  }
  return contours;
}

function centered(man) {
  const b = man.boundingBox();
  const t = man.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -(b.min[2] + b.max[2]) / 2]);
  man.delete();
  return t;
}

function extrudeCentered(cs, h) {
  const m = cs.extrude(h); cs.delete();
  return centered(m);
}

// Build one shape as a Manifold, centred at the origin. `meshes` holds imported meshes.
export function buildShape(type, p, meshes) {
  const { Manifold, CrossSection } = M;
  switch (type) {
    case 'box': {
      const w = pos(p.w), d = pos(p.d), h = pos(p.h);
      const rr = Math.min(Number(p.round) || 0, w / 2 - 0.01, d / 2 - 0.01);
      if (rr > 0.05) {
        const cs = CrossSection.square([w - 2 * rr, d - 2 * rr], true);
        const rounded = cs.offset(rr, 'Round', 2, segs(rr)); cs.delete();
        return extrudeCentered(rounded, h);
      }
      return Manifold.cube([w, d, h], true);
    }
    case 'cylinder': {
      const r = pos(p.dia) / 2, h = pos(p.h), n = Math.round(p.sides) >= 3 ? Math.round(p.sides) : segs(r);
      return Manifold.cylinder(h, r, r, n, true);
    }
    case 'cone': {
      const r = pos(p.dia) / 2, h = pos(p.h), rt = Math.max(0, Number(p.top) || 0) / 2;
      return Manifold.cylinder(h, r, rt, segs(Math.max(r, rt)), true);
    }
    case 'sphere': return Manifold.sphere(pos(p.dia) / 2, segs(pos(p.dia) / 2));
    case 'dome': {
      const r = pos(p.dia) / 2;
      const s = Manifold.sphere(r, segs(r));
      const half = s.trimByPlane([0, 0, 1], 0); s.delete();
      return centered(half);
    }
    case 'torus': {
      const t = Math.min(pos(p.thick), pos(p.dia) / 2), R = pos(p.dia) / 2 - t / 2;
      const c = CrossSection.circle(t / 2, segs(t / 2)).translate([Math.max(R, t / 2 + 0.01), 0]);
      const m = c.revolve(segs(R + t)); c.delete();
      return centered(m);
    }
    case 'tube': {
      const r = pos(p.dia) / 2, h = pos(p.h), wall = Math.min(pos(p.wall, 0.4), r - 0.2);
      const o = Manifold.cylinder(h, r, r, segs(r), true), i = Manifold.cylinder(h + 2, r - wall, r - wall, segs(r), true);
      const t = o.subtract(i); o.delete(); i.delete(); return t;
    }
    case 'wedge': {
      const w = pos(p.w), d = pos(p.d), h = pos(p.h);
      const cs = new CrossSection(ccw([[0, 0], [d, 0], [0, h]])); // side profile in (y,z)
      const m = cs.extrude(w); cs.delete();
      const r = m.rotate([90, 0, 90]); m.delete();
      return centered(r);
    }
    case 'pyramid': {
      const w = pos(p.w), h = pos(p.h);
      const c = Manifold.cylinder(h, w / Math.SQRT2, 0, 4, true);
      const r = c.rotate([0, 0, 45]); c.delete(); return r;
    }
    case 'star': {
      const R = pos(p.dia) / 2, n = Math.max(3, Math.round(p.points) || 5), ri = R * (1 - (Number(p.pointy) || 50) / 100);
      const pts = [];
      for (let i = 0; i < n * 2; i++) { const a = Math.PI / 2 + Math.PI * i / n, rr = i % 2 ? Math.max(ri, 0.5) : R; pts.push([rr * Math.cos(a), rr * Math.sin(a)]); }
      return extrudeCentered(new CrossSection(ccw(pts)), pos(p.h));
    }
    case 'heart': {
      const pts = [];
      for (let i = 0; i < 96; i++) {
        const t = 2 * Math.PI * i / 96;
        pts.push([16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]);
      }
      const s = pos(p.w) / 32;
      return extrudeCentered(new CrossSection(ccw(pts.map(([x, y]) => [x * s, y * s]))), pos(p.h));
    }
    case 'text': {
      const cont = textContours(p.text, pos(p.size, 1));
      if (!cont.length) return Manifold.cube([1, 1, pos(p.h)], true);
      return extrudeCentered(CrossSection.nonZero(cont), pos(p.h));
    }
    case 'gear': {
      const z = Math.max(6, Math.round(p.teeth) || 12), m = pos(p.toothSize, 0.5);
      let cs = new CrossSection(ccw(gearOutline(z, m)));
      const hole = Number(p.hole) || 0;
      if (hole > 0.2 && hole < m * z - 2.5 * m) {
        const c = CrossSection.circle(hole / 2, segs(hole / 2)); const d = cs.subtract(c); cs.delete(); c.delete(); cs = d;
      }
      return extrudeCentered(cs, pos(p.h));
    }
    case 'mesh': {
      const src = meshes && meshes[p.meshId];
      if (!src) return Manifold.cube([5, 5, 5], true);
      const mesh = new M.Mesh({ numProp: 3, vertProperties: src.verts, triVerts: src.tris });
      const man = new Manifold(mesh.merge(1e-5));
      const s = (Number(p.scale) || 100) / 100;
      const sc = man.scale([s, s, s]); man.delete();
      return centered(sc);
    }
  }
  return Manifold.cube([10, 10, 10], true);
}

// Pitch diameter for a gear: centres of two meshing gears sit (d1 + d2) / 2 apart.
export const gearPitch = (teeth, toothSize) => teeth * toothSize;
