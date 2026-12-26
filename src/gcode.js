// Read a ready-made G-code file (from KidPrint or another slicer): the layers for the preview, how long it
// takes, how much plastic it uses, and safety checks for the Sovol SV06 (bed size, temperatures, and
// whether it was made for this printer at all).

export const BED = { x: 220, y: 220, z: 250 };

// line type from a slicer's ";TYPE:" / "; FEATURE:" comment -> preview colors (same numbers as the slicer)
function typeOf(name) {
  const n = name.toLowerCase();
  if (/support/.test(n)) return 6;
  if (/skirt|brim|prime|purge|wipe/.test(n)) return 4;
  if (/outer|external|overhang/.test(n)) return 1;
  if (/skin|solid|top|bottom|bridge|ironing/.test(n)) return 3;
  if (/fill|sparse|internal|gap/.test(n)) return 5;
  return 2; // walls / perimeters / anything else
}

// "1d 2h 3m 4s" -> minutes
function durMin(t) {
  let s = 0; const re = /(\d+(?:\.\d+)?)\s*([dhms])/g; let m, any = false;
  while ((m = re.exec(t))) { any = true; s += +m[1] * { d: 86400, h: 3600, m: 60, s: 1 }[m[2]]; }
  return any ? Math.round(s / 60) : null;
}

export function parseGcode(text) {
  const layers = []; let cur = null, curSegs = null;
  let x = 0, y = 0, z = 0, e = 0, f = 3000, absXY = true, absE = true, type = 2;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let extruded = 0, moveTime = 0, maxNozzle = 0, maxBed = 0, heatedBeforeExtrude = false, homed = false, extrudedYet = false;
  let toolChange = false, colorChanges = 0, lineCount = 0;
  const head = text.slice(0, 20000), tail = text.slice(-60000);
  const meta = head + '\n' + tail;

  const pushSeg = (x1, y1, x2, y2, t) => {
    if (!cur || Math.abs(cur.z - z) > 0.005) { cur = { z, segs: [] }; curSegs = cur.segs; layers.push(cur); }
    curSegs.push(x1, y1, x2, y2, t);
    if (x2 < lo[0]) lo[0] = x2; if (x2 > hi[0]) hi[0] = x2; if (y2 < lo[1]) lo[1] = y2; if (y2 > hi[1]) hi[1] = y2;
    if (x1 < lo[0]) lo[0] = x1; if (x1 > hi[0]) hi[0] = x1; if (y1 < lo[1]) lo[1] = y1; if (y1 > hi[1]) hi[1] = y1;
    if (z < lo[2]) lo[2] = z; if (z > hi[2]) hi[2] = z;
  };

  let pos = 0; const L = text.length;
  while (pos < L) {
    let end = text.indexOf('\n', pos); if (end < 0) end = L;
    let line = text.slice(pos, end); pos = end + 1; lineCount++;
    const sc = line.indexOf(';');
    if (sc >= 0) {
      const c = line.slice(sc + 1).trim();
      const tm = /^(?:TYPE|FEATURE)\s*:\s*(.+)/i.exec(c);
      if (tm) type = typeOf(tm[1]);
      line = line.slice(0, sc);
    }
    line = line.trim(); if (!line) continue;
    // words like "G1 X10.5 Y3 E0.02" (also "G1X10.5Y3")
    const words = line.toUpperCase().match(/[A-Z]\s*-?[\d.]+/g) || [];
    const cmd = words.length ? words[0].replace(/\s+/g, '').replace(/^([GMT])0*(\d)/, '$1$2').replace(/\.0+$/, '') : '';
    const vals = {}; for (let k = 1; k < words.length; k++) vals[words[k][0]] = parseFloat(words[k].slice(1));
    const num = (k) => (k in vals && !isNaN(vals[k]) ? vals[k] : null);
    if (cmd === 'G0' || cmd === 'G1' || cmd === 'G2' || cmd === 'G3') {
      const X = num('X'), Y = num('Y'), Z = num('Z'), E = num('E'), F = num('F');
      if (F != null && F > 0) f = F;
      const nx = X == null ? x : absXY ? X : x + X, ny = Y == null ? y : absXY ? Y : y + Y;
      if (Z != null) z = absXY ? Z : z + Z;
      let de = 0; if (E != null) { de = absE ? E - e : E; e = absE ? E : e + E; }
      const d = Math.hypot(nx - x, ny - y);
      moveTime += (d || Math.abs(de)) / (f / 60);
      if (de > 0 && d > 0) {
        extruded += de;
        if (!extrudedYet) { extrudedYet = true; heatedBeforeExtrude = maxNozzle >= 150; }
        if (cmd === 'G2' || cmd === 'G3') {
          // arc: centre at (I, J) from the start point, drawn as short lines
          const cx = x + (num('I') || 0), cy = y + (num('J') || 0), r = Math.hypot(x - cx, y - cy);
          let a0 = Math.atan2(y - cy, x - cx), a1 = Math.atan2(ny - cy, nx - cx);
          if (cmd === 'G2') { if (a1 >= a0) a1 -= 2 * Math.PI; } else if (a1 <= a0) a1 += 2 * Math.PI;
          const steps = Math.max(2, Math.min(64, Math.ceil(Math.abs(a1 - a0) * r)));
          let px = x, py = y;
          for (let k = 1; k <= steps; k++) { const a = a0 + (a1 - a0) * k / steps; const qx = k === steps ? nx : cx + r * Math.cos(a), qy = k === steps ? ny : cy + r * Math.sin(a); pushSeg(px, py, qx, qy, type); px = qx; py = qy; }
        } else pushSeg(x, y, nx, ny, type);
      }
      x = nx; y = ny;
    } else if (cmd === 'G90') { absXY = true; absE = absE && true; }
    else if (cmd === 'G91') absXY = false;
    else if (cmd === 'M82') absE = true;
    else if (cmd === 'M83') absE = false;
    else if (cmd === 'G92') { const E = num('E'); if (E != null) e = E; const X = num('X'); if (X != null) x = X; const Y = num('Y'); if (Y != null) y = Y; const Z = num('Z'); if (Z != null) z = Z; }
    else if (cmd === 'G28') homed = true;
    else if (cmd === 'M104' || cmd === 'M109') { const s = num('S') ?? num('R'); if (s != null) maxNozzle = Math.max(maxNozzle, s); }
    else if (cmd === 'M140' || cmd === 'M190') { const s = num('S') ?? num('R'); if (s != null) maxBed = Math.max(maxBed, s); }
    else if (/^T[1-9]$/.test(cmd)) toolChange = true;
    else if (cmd === 'M600') colorChanges++;
  }
  const finalLayers = layers.map(l => ({ z: l.z, segs: new Float32Array(l.segs) }));

  // ---- time and plastic: use the slicer's own numbers when it wrote them ----
  let minutes = null, meters = null, grams = null;
  let m;
  if ((m = /; estimated time (\d+) min, filament ([\d.]+) m \(([\d.]+) g\)/.exec(head))) { minutes = +m[1]; meters = +m[2]; grams = +m[3]; }
  if (minutes == null && (m = /;TIME:(\d+)/.exec(meta))) minutes = Math.round(+m[1] / 60);
  if (minutes == null && (m = /estimated printing time[^=\n]*=\s*([^\n]+)/i.exec(meta))) minutes = durMin(m[1]);
  if (minutes == null && (m = /total estimated time:\s*([^\n;]+)/i.exec(meta))) minutes = durMin(m[1]);
  if (meters == null && (m = /;Filament used:\s*([\d.]+)m/i.exec(meta))) meters = +m[1];
  if (meters == null && (m = /filament used \[mm\]\s*=\s*([\d.]+)/i.exec(meta))) meters = +m[1] / 1000;
  if (grams == null && (m = /filament used \[g\]\s*=\s*([\d.]+)/i.exec(meta))) grams = +m[1];
  if (meters == null) meters = extruded / 1000;
  if (grams == null) grams = meters * 1000 * Math.PI * 0.875 ** 2 * 1.24 / 1000;
  // Other slicers' times are for their own printer's speeds; the SV06 runs at what the file says, plus heating.
  if (minutes == null) minutes = Math.round(moveTime * 1.1 / 60 + 5);
  meters = +meters.toFixed(2); grams = +grams.toFixed(1);
  const layerHeight = finalLayers.length > 2 ? +(finalLayers[2].z - finalLayers[1].z).toFixed(2) : 0.2;

  // ---- which printer was it made for? ----
  const kidprint = /^; Made with KidPrint Studio for the Sovol SV06/.test(text);
  const nameM = /;\s*printer_model\s*=\s*([^\n]+)/i.exec(meta) || /;TARGET_MACHINE\.NAME:\s*([^\n]+)/i.exec(meta)
    || /;\s*printer_settings_id\s*=\s*([^\n]+)/i.exec(meta) || /;\s*printer_notes\s*=\s*([^\n]+)/i.exec(meta);
  const printerName = kidprint ? 'Sovol SV06' : nameM ? nameM[1].trim().replace(/^"|"$/g, '').slice(0, 60) : '';
  const bambu = /\bM62[01]\b|BambuStudio|;\s*printer_model\s*=\s*Bambu/i.test(meta) || /^M620\b/m.test(text.slice(0, 200000));
  const sv06 = kidprint || /sv\s*-?0?6|sovol/i.test(printerName);
  const slicer = kidprint ? 'KidPrint Studio' : (/;\s*generated by\s+([^\n]+)/i.exec(meta) || /;Generated with\s+([^\n]+)/i.exec(meta) || /^;\s*(Cura_SteamEngine[^\n]*|PrusaSlicer[^\n]*|OrcaSlicer[^\n]*|BambuStudio[^\n]*|SuperSlicer[^\n]*|Creality[^\n]*)/im.exec(meta) || [])[1]?.trim().slice(0, 60) || '';
  const nozzleM = /;\s*nozzle_diameter\s*=\s*([\d.]+)/i.exec(meta) || /;\s*machine_nozzle_size\s*=\s*([\d.]+)/i.exec(meta);

  // ---- safety checks ----
  const warnings = [];
  const err = (text) => warnings.push({ level: 'error', text }), warn = (text) => warnings.push({ level: 'warn', text });
  if (!finalLayers.length) err('This file has no printing moves in it.');
  if (bambu) err(`This file was made for a Bambu Lab printer${printerName ? ' (' + printerName + ')' : ''}. Its start-up commands are for that printer, not the SV06, so it is not safe to print. Import the STL or 3MF instead and let KidPrint make the print file.`);
  else if (!sv06 && printerName) warn(`This file says it was made for a “${printerName}”, not the Sovol SV06. Its start-up steps and size may not fit the SV06. A grown-up should check it, or import the STL or 3MF instead.`);
  else if (!sv06) warn('This file doesn’t say which printer it was made for. Only print it if it was made for a Sovol SV06. If you’re not sure, import the STL or 3MF instead.');
  const tol = 1;
  if (finalLayers.length && (lo[0] < -tol || lo[1] < -tol || hi[0] > BED.x + tol || hi[1] > BED.y + tol)) err(`Some moves go off the edge of the SV06’s bed (they reach ${lo[0].toFixed(0)} to ${hi[0].toFixed(0)} mm across and ${lo[1].toFixed(0)} to ${hi[1].toFixed(0)} mm front to back; the bed is 220 × 220 mm). It was probably made for a different printer.`);
  if (hi[2] > BED.z) err(`It is ${hi[2].toFixed(0)} mm tall, taller than the SV06 can print (250 mm).`);
  if (maxNozzle > 260) err(`It heats the nozzle to ${maxNozzle}°C. That is hotter than the SV06 should go.`);
  else if (maxNozzle >= 235) warn(`It heats the nozzle to ${maxNozzle}°C. That is for other plastics like PETG or ABS, not PLA. Make sure the right plastic is loaded.`);
  else if (maxNozzle > 0 && maxNozzle < 180 && finalLayers.length) warn(`It only heats the nozzle to ${maxNozzle}°C. That is too cool for PLA, so the plastic may not come out.`);
  if (maxBed > 100) err(`It heats the bed to ${maxBed}°C. That is hotter than the SV06 bed should go.`);
  else if (maxBed > 75) warn(`It heats the bed to ${maxBed}°C. That is for other plastics, not PLA (PLA likes about 60°C).`);
  if (finalLayers.length && !heatedBeforeExtrude) err('It doesn’t heat the nozzle before it starts printing.');
  if (finalLayers.length && !homed) err('It never homes the printer (G28) before printing, so the printer won’t know where the nozzle is.');
  if (toolChange) err('It switches between several nozzles or spools (made for a multi-color printer). The SV06 has one.');
  if (nozzleM && Math.abs(+nozzleM[1] - 0.4) > 0.01) warn(`It was made for a ${nozzleM[1]} mm nozzle. The SV06 has a 0.4 mm nozzle unless a grown-up changed it.`);
  if (colorChanges) warn(`It pauses ${colorChanges === 1 ? 'once' : colorChanges + ' times'} to change plastic (M600). Stay nearby to swap the spool when the printer beeps.`);

  return {
    layers: finalLayers, warnings,
    stats: { minutes, meters, grams, layers: finalLayers.length, layerHeight, cost: grams * 0.02 },
    info: { kidprint, sv06, printerName, slicer, bounds: { lo, hi }, maxNozzle, maxBed, lineCount },
  };
}
