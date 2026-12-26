# 🧊 KidPrint Studio

A kid-friendly 3D design studio and slicer for the **Sovol SV06**, made for an iPad.
Design with shapes, letters and gears, try STEM projects with mini lessons, turn designs into
print files right in the browser, then print from an SD card or send them over Wi-Fi to OctoPrint on a Raspberry Pi.

**Live page:** https://danieltedwards.github.io/kidprint-studio/

## Two ways to run it
| | Live page (GitHub Pages) | On the Raspberry Pi (OctoPrint plugin) |
|---|---|---|
| Address | `danieltedwards.github.io/kidprint-studio` | `http://octopi.local/plugin/kidprint/` |
| Design + make print files | ✅ | ✅ |
| Save for SD card | ✅ | ✅ |
| Send to printer over Wi-Fi | ❌ (https pages can't reach the Pi) | ✅ |
| Projects copied to the Pi | ❌ | ✅ |

Projects are kept separately by each copy. Use **Grown-ups → Download backup / Restore backup** to move them.

**Install on the Pi:** download [`kidprint-octoprint-plugin.zip`](https://danieltedwards.github.io/kidprint-studio/kidprint-octoprint-plugin.zip) (or build it), then
in OctoPrint go to Settings → Plugin Manager → Get More → *…from an uploaded archive*.

## What's inside
- `src/` the app: three.js designer, [manifold-3d](https://github.com/elalish/manifold) for solid geometry, a small SV06 slicer (`src/slicer.js`) that writes Marlin G-code in a Web Worker
- `plugin/` the OctoPrint plugin that serves the app and stores projects on the Pi
- `docs/` the built site served by GitHub Pages
- `test/` slicer tests and browser tests

## Build
```
npm install
node build.mjs        # -> dist/kidprint.html, dist/web/, dist/kidprint-octoprint-plugin.zip
node test/templates.test.mjs
cp dist/web/* dist/kidprint-octoprint-plugin.zip docs/   # update the live page
```

SV06 defaults: PLA 205 °C / 60 °C bed, 0.4 mm nozzle, 220 × 220 × 250 mm, bed probing (G29) before every print.

Font: Lilita One (SIL Open Font License, `vendor/OFL.txt`).

## Find designs and Import STL

`🔎 Find designs` is a search box that opens Printables or Thingiverse search results in a new tab (neither site has an open API an app can show results from). After downloading a model, `📥 Import STL` on the home screen (or on that page) asks for a project name and opens it in the designer.

## Picture to 3D, and colors at once

- **📷 Picture to 3D** (home screen, `#/picture`): pick a JPG/PNG/any image or a PDF (first page). It runs fully on the device:
  - ✂️ *Cut-out shape*: the picture's outline as one flat piece (background found from the picture's edges; "Pickiness" slider).
  - 🧩 *Color puzzle*: a base with pockets plus one piece per color (0.2 mm clearance), so a one-spool printer can make a multi-color picture one color at a time.
  - 💡 *Light picture*: a lithophane (dark = thick, 0.8–3 mm) with a stiff frame.
  - Parts thinner than 1.2 mm are removed so everything prints with a 0.4 mm nozzle. PDFs are read with pdf.js.
- **Describe it** can also take a picture or PDF (📷 Picture button); it is sent with the request to Gemini or Claude.
- **Grown-ups → Colors it can print at once** (default 1). With 1, the AI helper is told to make each color a chunky flat-bottomed piece, and the Print page lays each color's pieces flat on the bed (and side by side if they would bump).

## Opening print files (G-code)

📥 Import on the home screen also opens ready-made `.gcode` files. KidPrint shows the layers, time and
plastic, and checks the file is safe for the SV06 (made for this printer, fits the 220 × 220 × 250 mm bed,
sensible PLA temperatures, heats and homes before printing, one nozzle). Problems block printing until a
grown-up ticks "OK to print anyway". G-code is already sliced, so it can't be changed or resized.
KidPrint's own files now mark each line type (`;TYPE:`) so previews show walls, infill and supports.
