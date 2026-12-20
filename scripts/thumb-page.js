// Bundled for scripts/library.mjs: renders an STL mesh to a small JPEG in headless Chrome.
import * as THREE from 'three';
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(240, 180); renderer.setClearColor(0xeaf3ff);
window.renderMesh = (parts) => { // parts: [{verts:number[], tris:number[]}]
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(80, -120, 200); scene.add(sun);
  const group = new THREE.Group(); let x = 0;
  for (const p of parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.verts), 3)); g.setIndex(p.tris);
    g.computeVertexNormals(); g.computeBoundingBox();
    const b = g.boundingBox, s = b.getSize(new THREE.Vector3());
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x4f8cff, roughness: 0.6, flatShading: true }));
    m.position.set(x - b.min.x, -(b.min.y + b.max.y) / 2, -b.min.z); x += s.x * 1.15; group.add(m);
  }
  scene.add(group);
  const box = new THREE.Box3().setFromObject(group), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const size = Math.max(s.x, s.y, s.z);
  const cam = new THREE.PerspectiveCamera(35, 240 / 180, size / 100, size * 20);
  cam.position.set(c.x + size * 0.55, c.y - size * 1.5, c.z + size * 1.15); cam.lookAt(c);
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL('image/jpeg', 0.8);
};
