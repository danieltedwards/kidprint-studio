// Build-time: turn the Lilita One TTF into flattened glyph outlines (ASCII only).
import opentype from 'opentype.js';
import fs from 'fs';
const b = fs.readFileSync(process.argv[2]); const font = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const upm = font.unitsPerEm;
const out = { asc: font.ascender / upm, glyphs: {} };
const r = v => Math.round(v * 1000) / 1000;
for (let c = 32; c < 127; c++) {
  const ch = String.fromCharCode(c);
  const g = font.charToGlyph(ch);
  const path = g.getPath(0, 0, 1); // 1 unit = em
  const contours = []; let cur = null, px = 0, py = 0;
  for (const cmd of path.commands) {
    if (cmd.type === 'M') { cur = [[r(cmd.x), r(-cmd.y)]]; contours.push(cur); px = cmd.x; py = cmd.y; }
    else if (cmd.type === 'L') { cur.push([r(cmd.x), r(-cmd.y)]); px = cmd.x; py = cmd.y; }
    else if (cmd.type === 'Q') {
      for (let i = 1; i <= 6; i++) { const t = i / 6, u = 1 - t;
        cur.push([r(u*u*px + 2*u*t*cmd.x1 + t*t*cmd.x), r(-(u*u*py + 2*u*t*cmd.y1 + t*t*cmd.y))]); }
      px = cmd.x; py = cmd.y;
    } else if (cmd.type === 'C') {
      for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t;
        cur.push([r(u*u*u*px + 3*u*u*t*cmd.x1 + 3*u*t*t*cmd.x2 + t*t*t*cmd.x), r(-(u*u*u*py + 3*u*u*t*cmd.y1 + 3*u*t*t*cmd.y2 + t*t*t*cmd.y))]); }
      px = cmd.x; py = cmd.y;
    }
  }
  out.glyphs[ch] = { a: r(g.advanceWidth / upm), c: contours.filter(c => c.length > 2) };
}
fs.writeFileSync(process.argv[3], 'export default ' + JSON.stringify(out) + ';\n');
