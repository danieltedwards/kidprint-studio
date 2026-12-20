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

## Find designs library

`🔭 Find designs` lists hand-picked models from [NASA 3D Resources](https://github.com/nasa/NASA-3D-Resources) (free and without copyright; NASA does not endorse this app). Each was checked to be a closed, printable mesh and scaled to a good size for the SV06. The app downloads the STL from raw.githubusercontent.com when it's picked. To change the list, edit `scripts/library-list.json` and run `node scripts/library.mjs` (it rebuilds `src/library-data.js` with sizes and thumbnails). Bigger community sites are only linked, for browsing with a grown-up.
