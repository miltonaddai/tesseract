import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createWorld, ORES, ORE_KEYS, RULES, COMPANIES, type ActionBody, type ActionName, type ActionResponse, type ActionResult, type CompanyId, type Plot, type WorldView } from '@tesseract/shared';

// The server owns the world and ledger. The page fetches a JSON view and rebuilds the
// terrain shape locally from the same seed (heights are deterministic).
const getView = async (): Promise<WorldView> => (await fetch('/api/state')).json() as Promise<WorldView>;
let view = await getView();
const world = createWorld({ seed: view.seed, size: view.size }); // used only for terrain heights
async function act(name: ActionName, body: ActionBody = {}): Promise<ActionResult> {
  const r = (await (await fetch(`/api/action/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()) as ActionResponse;
  view = r.view;
  return r.result;
}
setInterval(async () => { view = await getView(); }, 250);
const N = world.size, TILE = 4, HSCALE = 3;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1000);
camera.position.set(0, 42, 46);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0); controls.maxPolarAngle = Math.PI / 2.2; controls.enableDamping = true;

// starfield + earth
const stars = new THREE.BufferGeometry();
const sp = new Float32Array(3000 * 3);
for (let i = 0; i < sp.length; i++) sp[i] = (Math.random() - 0.5) * 800;
stars.setAttribute('position', new THREE.BufferAttribute(sp, 3));
scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0xffffff, size: 0.8 })));
const earth = new THREE.Mesh(new THREE.SphereGeometry(18, 32, 32), new THREE.MeshStandardMaterial({ color: 0x2a6fdb, emissive: 0x0a2a55 }));
earth.position.set(-120, 60, -220); scene.add(earth);

scene.add(new THREE.AmbientLight(0x404a58, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(40, 50, 20); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40 });
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);

// terrain mesh with per-vertex height from the sim's crater function
const SEG = N * 6;
const geo = new THREE.PlaneGeometry(N * TILE, N * TILE, SEG, SEG);
geo.rotateX(-Math.PI / 2);
const pos = geo.attributes.position;
const colors = new Float32Array(pos.count * 3);
const toGrid = (wx: number) => wx / TILE + N / 2;
for (let i = 0; i < pos.count; i++) {
  const gx = toGrid(pos.getX(i)), gy = toGrid(pos.getZ(i));
  pos.setY(i, world.heightAt(gx, gy) * HSCALE + (Math.random() - 0.5) * 0.08);
  const plot = view.plots[Math.min(N - 1, Math.floor(gy)) * N + Math.min(N - 1, Math.floor(gx))]!;
  const c = new THREE.Color(0x8a8a8a).lerp(new THREE.Color(ORES[plot.ore].color), 0.35);
  colors.set([c.r, c.g, c.b], i * 3);
}
geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
geo.computeVertexNormals();
const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
terrain.receiveShadow = true;
scene.add(terrain);

const plotCenter = (p: Plot) => new THREE.Vector3((p.x + 0.5 - N / 2) * TILE, world.heightAt(p.x + 0.5, p.y + 0.5) * HSCALE, (p.y + 0.5 - N / 2) * TILE);

// grid lines + ownership outlines
const gridMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08 });
for (let i = 0; i <= N; i++) {
  const o = (i - N / 2) * TILE, e = (N / 2) * TILE;
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(o, 4, -e), new THREE.Vector3(o, 4, e)]), gridMat));
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-e, 4, o), new THREE.Vector3(e, 4, o)]), gridMat));
}
const outlines = new Map<number, THREE.Line>();
const companyColor = (id: CompanyId | null) => COMPANIES.find((c) => c.id === id)?.color ?? '#ffffff';
function outline(p: Plot) {
  if (outlines.has(p.id)) return;
  const color = companyColor(p.owner);
  const c = plotCenter(p), h = TILE / 2 - 0.15;
  const pts = [[-h, -h], [h, -h], [h, h], [-h, h], [-h, -h]].map(([dx, dz]) => new THREE.Vector3(c.x + dx, world.heightAt(p.x + 0.5 + dx / TILE, p.y + 0.5 + dz / TILE) * HSCALE + 0.15, c.z + dz));
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
  scene.add(l); outlines.set(p.id, l);
}
const selector = new THREE.Mesh(new THREE.BoxGeometry(TILE, 0.2, TILE), new THREE.MeshBasicMaterial({ color: 0x1de9b6, transparent: true, opacity: 0.25 }));
selector.visible = false; scene.add(selector);

// drills
interface DrillMesh { g: THREE.Group; bit: THREE.Mesh; parts: THREE.Points; light: THREE.PointLight; seeds: number[] }
const drills = new Map<number, DrillMesh>();
function makeDrill(p: Plot): DrillMesh {
  const g = new THREE.Group();
  const color = companyColor(p.owner);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0x455a64, metalness: 0.6 }));
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, 3.2, 6), new THREE.MeshStandardMaterial({ color }));
  tower.position.y = 1.9;
  const bit = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 6), new THREE.MeshStandardMaterial({ color: 0xffd54f, metalness: 0.8 }));
  bit.position.y = 3.8; bit.rotation.x = Math.PI;
  const light = new THREE.PointLight(new THREE.Color(ORES[p.ore].color), 4, 8);
  light.position.y = 1;
  // ore particles rising
  const pg = new THREE.BufferGeometry();
  const pp = new Float32Array(30 * 3);
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const parts = new THREE.Points(pg, new THREE.PointsMaterial({ color: ORES[p.ore].color, size: 0.35 }));
  g.add(base, tower, bit, light, parts);
  base.castShadow = tower.castShadow = true;
  g.position.copy(plotCenter(p));
  scene.add(g);
  return { g, bit, parts, light, seeds: Array.from({ length: 30 }, () => Math.random()) };
}

// UI
const $ = (id: string) => document.getElementById(id) as HTMLElement;
$('legend').innerHTML = Object.values(ORES).map((o) => `<div><i style="background:${o.color}"></i>${o.name} · ${o.price}cr</div>`).join('');
let selectedId: number | null = null;

function renderPanel() {
  $('credits').textContent = Math.floor(view.credits).toLocaleString();
  const ok = view.balanced;
  const selected = selectedId == null ? null : view.plots[selectedId];
  $('balanced').textContent = ok ? 'Ledger balanced ✓' : 'Ledger UNBALANCED';
  $('balanced').classList.toggle('bad', !ok);
  if (selected) {
    const p = selected, ore = ORES[p.ore];
    const owner = p.owner ? COMPANIES.find((c) => c.id === p.owner)?.name ?? p.owner : 'Unclaimed';
    $('plotInfo').innerHTML = `#${p.id} (${p.x},${p.y})<br>Ore: <b style="color:${ore.color}">${ore.name}</b><br>Richness: ${p.richness}×<br>Reserve: ${p.reserve}<br>Owner: ${owner}<br>Price: ${p.price} cr` +
      (p.drill ? `<br>Drill L${p.drill.level} · mined ${p.mined}` : '');
    const acts = [];
    if (!p.owner) acts.push(`<button id="aBuy" ${view.credits < p.price ? 'disabled' : ''}>Buy plot (${p.price})</button>`);
    if (p.owner === 'you' && !p.drill) acts.push(`<button id="aDrill" ${view.credits < RULES.drillCost ? 'disabled' : ''}>Place drill (${RULES.drillCost})</button>`);
    if (p.owner === 'you' && p.drill) { const c = RULES.drillUpgradeCost(p.drill.level); acts.push(`<button id="aUp" ${view.credits < c ? 'disabled' : ''}>Upgrade (${c})</button>`); }
    const html = acts.join('');
    if ($('actions').dataset.html !== html) {
      $('actions').innerHTML = html; $('actions').dataset.html = html;
      $('aBuy') && ($('aBuy').onclick = () => act('buy', { id: p.id }));
      $('aDrill') && ($('aDrill').onclick = () => act('drill', { id: p.id }));
      $('aUp') && ($('aUp').onclick = () => act('upgrade', { id: p.id }));
    }
  }
  $('cargo').innerHTML = ORE_KEYS.map((k) => {
    const o = ORES[k];
    const n = view.cargo[k];
    return `<tr><td style="color:${o.color}">${o.name}</td><td>${n}</td><td><button data-sell="${k}" ${n ? '' : 'disabled'}>Sell ${n * o.price}</button></td></tr>`;
  }).join('');
  $('board').innerHTML = view.leaderboard.map((c) => `<li style="color:${c.color}">${c.name}: ${c.value.toLocaleString()} cr · ${c.plots} plots</li>`).join('');
  $('txs').innerHTML = view.txs.map((t) =>
    `<div><span>#${t.id} t=${t.time.toFixed(0)}</span> ${t.memo} · ${t.postings.filter((p) => p.amount > 0).map((p) => `${p.account}+${p.amount} ${p.asset}`).join(', ')}</div>`).join('');
}
$('cargo').addEventListener('click', (e) => { const k = (e.target as HTMLElement).dataset?.sell; if (k) void act('sell', { ore: k }); });

// picking
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let downAt: [number, number] | null = null;
renderer.domElement.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObject(terrain)[0];
  if (!hit) return;
  const gx = Math.floor(toGrid(hit.point.x)), gy = Math.floor(toGrid(hit.point.z));
  if (gx < 0 || gy < 0 || gx >= N || gy >= N) return;
  selectedId = gy * N + gx;
  selector.visible = true;
  selector.position.copy(plotCenter(view.plots[selectedId])).add(new THREE.Vector3(0, 0.3, 0));
  $('actions').dataset.html = '';
});

let last = performance.now(), uiTimer = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  for (const p of view.plots) {
    if (p.owner) outline(p);
    if (p.drill && !drills.has(p.id)) drills.set(p.id, makeDrill(p));
  }
  for (const [id, d] of drills) {
    const p = view.plots[id];
    if (!p?.drill) continue;
    const active = p.reserve > 0;
    const level = p.drill.level;
    d.bit.rotation.y += active ? dt * (4 + level * 3) : 0;
    d.bit.position.y = 3.8 + (active ? Math.sin(now / 120) * 0.15 : 0);
    d.light.intensity = active ? 3 + Math.sin(now / 200) : 0;
    const posAttr = d.parts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    d.seeds.forEach((s, i) => {
      const t = ((now / 1000) * (0.5 + level * 0.3) + s) % 1;
      arr[i * 3] = Math.cos(s * 40) * 0.8 * (1 - t);
      arr[i * 3 + 1] = active ? t * 5 : -10;
      arr[i * 3 + 2] = Math.sin(s * 40) * 0.8 * (1 - t);
    });
    posAttr.needsUpdate = true;
  }
  selector.material.opacity = 0.2 + Math.sin(now / 200) * 0.1;
  earth.rotation.y += dt * 0.05;
  uiTimer += dt;
  if (uiTimer > 0.25) { uiTimer = 0; renderPanel(); }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
renderPanel();
requestAnimationFrame(frame);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
