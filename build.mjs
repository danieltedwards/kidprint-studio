// Builds dist/kidprint.html: one self-contained file (JS, CSS, WebAssembly and font inlined).
import * as esbuild from 'esbuild';
import fs from 'fs';
const minify = !process.argv.includes('--dev');
const w = await esbuild.build({ entryPoints: ['src/worker.js'], bundle: true, format: 'iife', write: false, minify, platform: 'browser', target: 'chrome100',
  define: { 'import.meta.url': '"http://localhost/"' }, external: ['node:*'] });
const workerSource = w.outputFiles[0].text;
const m = await esbuild.build({
  entryPoints: ['src/main.js'], bundle: true, format: 'iife', write: false, minify, outdir: 'out', platform: 'browser', target: 'chrome100',
  loader: { '.wasm': 'binary' }, define: { 'import.meta.url': '"http://localhost/"' }, external: ['node:*'],
  plugins: [{ name: 'worker-source', setup(b) {
    b.onResolve({ filter: /^worker-source$/ }, () => ({ path: 'worker-source', namespace: 'ws' }));
    b.onLoad({ filter: /.*/, namespace: 'ws' }, () => ({ contents: 'export default ' + JSON.stringify(workerSource), loader: 'js' }));
  } }],
});
const js = m.outputFiles.find(f => f.path.endsWith('.js')).text;
const css = m.outputFiles.find(f => f.path.endsWith('.css'))?.text || '';
const icon180 = 'data:image/png;base64,' + fs.readFileSync('assets/icon-180.png').toString('base64');
const page = (iconHref, extraHead) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<title>KidPrint Studio</title>
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="KidPrint"><meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="theme-color" content="#4f8cff">
<link rel="apple-touch-icon" href="${iconHref}"><link rel="icon" href="${iconHref}">${extraHead}
<style>${css}</style></head>
<body><div id="app"></div>
<script>${js.replace(/<\/script/gi, '<\\/script')}</script>
<!-- KidPrint Studio. Font: Lilita One (SIL Open Font License). Geometry: manifold-3d (Apache-2.0). 3D: three.js (MIT). -->
</body></html>`;
fs.mkdirSync('dist/web', { recursive: true });
const html = page(icon180, '');
fs.writeFileSync('dist/kidprint.html', html);
// Folder version (served by the Pi plugin or any web host) with real icon files + manifest
fs.writeFileSync('dist/web/index.html', page('icon-180.png', '\n<link rel="manifest" href="manifest.webmanifest">'));
fs.copyFileSync('assets/icon-180.png', 'dist/web/icon-180.png');
fs.copyFileSync('assets/icon-512.png', 'dist/web/icon-512.png');
fs.writeFileSync('dist/web/manifest.webmanifest', JSON.stringify({ name: 'KidPrint Studio', short_name: 'KidPrint', start_url: './', scope: './', display: 'standalone', background_color: '#f4f8ff', theme_color: '#4f8cff', icons: [{ src: 'icon-180.png', sizes: '180x180', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] }, null, 1));
console.log('dist/kidprint.html', (html.length / 1024).toFixed(0) + ' KB');
// Pack the OctoPrint plugin zip (installable from OctoPrint's Plugin Manager)
import { execSync } from 'child_process';
const appDir = 'plugin/octoprint_kidprint/static/app';
fs.rmSync(appDir, { recursive: true, force: true }); fs.mkdirSync(appDir, { recursive: true });
for (const f of fs.readdirSync('dist/web')) fs.copyFileSync('dist/web/' + f, appDir + '/' + f);
fs.rmSync('dist/kidprint-octoprint-plugin.zip', { force: true });
execSync('cd plugin && zip -qr ../dist/kidprint-octoprint-plugin.zip setup.py MANIFEST.in octoprint_kidprint -x "*__pycache__*"');
console.log('dist/kidprint-octoprint-plugin.zip', (fs.statSync('dist/kidprint-octoprint-plugin.zip').size / 1024).toFixed(0) + ' KB');
