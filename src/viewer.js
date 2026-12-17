// One shared three.js renderer, reused between pages (tablets only get a few WebGL contexts).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

let shared;
export function getViewer() {
  if (shared) return shared;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0xeaf3ff);
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 3000);
  camera.position.set(0, -200, 160);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 10); controls.enableDamping = true; controls.dampingFactor = 0.15;
  controls.update();
  let scene = new THREE.Scene();
  let needs = true, raf = 0, host = null;
  const ro = new ResizeObserver(() => resize());
  function resize() {
    if (!host) return;
    const w = host.clientWidth || 1, hgt = host.clientHeight || 1;
    renderer.setSize(w, hgt, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    camera.aspect = w / hgt; camera.updateProjectionMatrix(); needs = true;
  }
  controls.addEventListener('change', () => (needs = true));
  function loop() {
    raf = requestAnimationFrame(loop);
    if (controls.update() || needs) { renderer.render(scene, camera); needs = false; }
  }
  shared = {
    THREE, renderer, camera, controls,
    get scene() { return scene; },
    mount(el, newScene) {
      host = el; scene = newScene; el.append(renderer.domElement); ro.disconnect(); ro.observe(el); resize();
      cancelAnimationFrame(raf); loop();
    },
    unmount() { cancelAnimationFrame(raf); ro.disconnect(); renderer.domElement.remove(); host = null; },
    redraw() { needs = true; },
    view(kind, size = 120) {
      const d = Math.max(60, size) * 1.6;
      if (kind === 'top') camera.position.set(0, -0.01, d * 1.4);
      else if (kind === 'front') camera.position.set(0, -d * 1.4, 10);
      else camera.position.set(d * 0.4, -d, d * 0.8);
      controls.target.set(0, 0, kind === 'front' ? 10 : 5); controls.update(); needs = true;
    },
    snapshot(w = 320, hgt = 240) {
      renderer.render(scene, camera);
      const c = document.createElement('canvas'); c.width = w; c.height = hgt;
      const src = renderer.domElement; const s = Math.min(src.width / w, src.height / hgt);
      c.getContext('2d').drawImage(src, (src.width - w * s) / 2, (src.height - hgt * s) / 2, w * s, hgt * s, 0, 0, w, hgt);
      return c.toDataURL('image/jpeg', 0.75);
    },
  };
  return shared;
}

export function makeStage(THREE) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(80, -120, 200); scene.add(sun);
  // Printer bed: 220 x 220 mm with a 10 mm grid
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshStandardMaterial({ color: 0x2b2f3a, roughness: 0.9 }));
  bed.position.z = -0.05; bed.name = 'bed'; scene.add(bed);
  const grid = new THREE.GridHelper(220, 22, 0x6a7a99, 0x454f63); grid.rotation.x = Math.PI / 2; scene.add(grid);
  const fine = new THREE.GridHelper(220, 44, 0x3a4253, 0x3a4253); fine.rotation.x = Math.PI / 2; fine.position.z = -0.02; scene.add(fine);
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(220, 220, 0.1)), new THREE.LineBasicMaterial({ color: 0xffb703 }));
  scene.add(edge);
  // little axis marks so kids learn X / Y / Z
  const mk = (color, x, y, z) => { const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-110, -110, 0), new THREE.Vector3(x, y, z)]); return new THREE.Line(g, new THREE.LineBasicMaterial({ color })); };
  scene.add(mk(0xff4d4d, -80, -110, 0), mk(0x3ccf7a, -110, -80, 0), mk(0x4f8cff, -110, -110, 30));
  return scene;
}

export function meshToGeometry(THREE, mesh) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.vertProperties.length / mesh.numProp * 3).map((_, i) => mesh.vertProperties[Math.floor(i / 3) * mesh.numProp + (i % 3)]), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1));
  g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
