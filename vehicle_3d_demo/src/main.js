import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import DATA from './data/vehicles.json';
import { BUILDERS } from './models.js';
import { RIM, applyRim } from './kit.js';
import { ASSEMBLIES, OTHER } from './classify.js';
import './style.css';

const COLORS = {
  车身外壳: '#4fc3ff',
  动力与油液三滤: '#ff9f43',
  四轮与轮胎: '#9be15d',
  '离合/传动底盘': '#b98cff',
  灯具与雨刮: '#ffd84d',
  '电气/作业总成': '#2ee6c5',
  [OTHER]: '#8a9bb8',
};
const ICONS = { 车身外壳: '▣', 动力与油液三滤: '⛽', 四轮与轮胎: '◎', '离合/传动底盘': '⚙', 灯具与雨刮: '✺', '电气/作业总成': 'ϟ', [OTHER]: '…' };
const VEH = Object.fromEntries(DATA.vehicles.map((v) => [v.id, v]));
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtPrice = (p) => (p === null || p === undefined || p === '' ? '—' : String(p));
const fmtMoney = (n) => n.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const STATIC = navigator.webdriver || new URLSearchParams(location.search).has('static');

// ---------------------------------------------------------------- 渲染器与场景
const canvas = $('#three');
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
camera.position.set(9, 5, 11);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 2;
controls.maxDistance = 40;
controls.maxPolarAngle = Math.PI * 0.49;
controls.addEventListener('start', () => (state.follow = false));

scene.add(new THREE.HemisphereLight(0xa8ccff, 0x0b1630, 0.7));
const key = new THREE.DirectionalLight(0xffffff, 2.3);
key.position.set(7, 12, 8);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key);
const back = new THREE.DirectionalLight(0x48c8ff, 2.0);
back.position.set(-9, 5, -7);
scene.add(back);
const fill = new THREE.DirectionalLight(0x7a8cff, 0.7);
fill.position.set(-5, 3, 9);
scene.add(fill);

// 科技网格地面
const ground = new THREE.Group();
scene.add(ground);
const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.5 }));
shadowPlane.rotation.x = -Math.PI / 2;
shadowPlane.receiveShadow = true;
ground.add(shadowPlane);
const gridMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uColor: { value: new THREE.Color(0x2aa8ff) }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: `
    varying vec2 vP; uniform vec3 uColor; uniform float uTime;
    float gridLine(vec2 p, float s, float w){ vec2 g = abs(fract(p/s - 0.5) - 0.5) / fwidth(p/s); return 1.0 - min(min(g.x,g.y)/w, 1.0); }
    void main(){
      float d = length(vP);
      float fade = smoothstep(17.0, 2.0, d);
      float g1 = gridLine(vP, 0.5, 1.0) * 0.22;
      float g2 = gridLine(vP, 2.5, 1.4) * 0.55;
      float ring = smoothstep(0.06, 0.0, abs(fract(d*0.25 - uTime*0.08) - 0.5) - 0.44) * 0.12;
      float glow = smoothstep(8.0, 0.0, d) * 0.12;
      float a = (max(g1, g2) + ring) * fade + glow;
      gl_FragColor = vec4(uColor * (0.7 + glow * 3.0), a);
    }`,
});
const grid = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), gridMat);
grid.rotation.x = -Math.PI / 2;
grid.position.y = 0.002;
ground.add(grid);
const haloMat = new THREE.MeshBasicMaterial({ color: 0x35c6ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
const halo = new THREE.Mesh(new THREE.RingGeometry(1, 1.04, 96), haloMat);
halo.rotation.x = -Math.PI / 2;
halo.position.y = 0.004;
ground.add(halo);
const halo2 = new THREE.Mesh(new THREE.RingGeometry(1, 1.012, 96), haloMat);
halo2.rotation.x = -Math.PI / 2;
halo2.position.y = 0.004;
ground.add(halo2);

// ---------------------------------------------------------------- 状态
const state = {
  vid: null,
  v: null,
  model: null,
  shellMode: 'solid',
  explode: { value: 0, target: 0, waiters: [] },
  hover: null,
  selected: null,
  filter: null, // 面板过滤的总成（含“其他/未归类”）
  checked: new Set(),
  tween: null,
  home: null,
  follow: true, // 相机自动适配拆解范围（用户手动旋转后关闭）
};
const edgeMat = new THREE.LineBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.55 });

function disposeModel(m) {
  if (!m) return;
  scene.remove(m.root);
  m.root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) for (const mm of [].concat(o.material)) mm.map?.dispose?.(), mm.dispose();
  });
}

function prepareModel(model) {
  model.pickables = [];
  model.exList = [];
  model.mats = {};
  model.shellMats = [];
  for (const [i, n] of ASSEMBLIES.entries()) {
    const g = model.A[n];
    const hi = { value: new THREE.Color(0, 0, 0) };
    const dim = { value: 1 };
    const cache = new Map();
    model.mats[n] = { hi, dim, dimTarget: 1, list: [], outline: null };
    g.traverse((o) => {
      if (o.userData.ex) model.exList.push({ o, i });
      if (!o.isMesh) return;
      o.userData.assembly = n;
      model.pickables.push(o);
      let m = cache.get(o.material);
      if (!m) {
        m = o.material.clone();
        applyRim(m, hi, dim);
        m.userData.orig = { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite };
        cache.set(o.material, m);
        model.mats[n].list.push(m);
      }
      o.material = m;
    });
    if (n === ASSEMBLIES[0]) {
      model.shellMats = model.mats[n].list;
      const meshes = [];
      g.traverse((o) => o.isMesh && !o.isInstancedMesh && meshes.push(o));
      for (const o of meshes) {
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 32), edgeMat);
        e.visible = false;
        e.raycast = () => {};
        e.userData.xrayEdge = true;
        o.add(e);
      }
    }
  }
}

function applyShellMode() {
  const m = state.model;
  if (!m) return;
  const x = state.shellMode === 'xray';
  for (const mat of m.shellMats) {
    const o = mat.userData.orig;
    mat.transparent = x ? true : o.transparent;
    mat.opacity = x ? Math.min(o.opacity, 0.13) : o.opacity;
    mat.depthWrite = x ? false : o.depthWrite;
    mat.userData.rimMul && (mat.userData.rimMul.value = x ? 2.6 : 1);
    mat.needsUpdate = true;
  }
  m.A[ASSEMBLIES[0]].traverse((o) => o.userData.xrayEdge && (o.visible = x));
  document.querySelectorAll('#shellSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.shellMode));
}

function applyExplode(t) {
  const m = state.model;
  if (!m) return;
  const N = ASSEMBLIES.length, stag = 0.06;
  const ease = ASSEMBLIES.map((_, i) => easeIO(clamp01((t - i * stag) / (1 - (N - 1) * stag))));
  ASSEMBLIES.forEach((n, i) => m.A[n].position.copy(m.A[n].userData.dir).multiplyScalar(ease[i]));
  for (const { o, i } of m.exList) o.position.copy(o.userData.base).addScaledVector(o.userData.ex, ease[i]);
}

function applyHighlight() {
  const m = state.model;
  if (!m) return;
  for (const n of ASSEMBLIES) {
    const c = new THREE.Color(COLORS[n]);
    const sel = n === state.selected;
    const k = sel ? 0.26 : n === state.hover ? 0.22 : 0;
    m.mats[n].hi.value.copy(c).multiplyScalar(k);
    // 选中某总成时，其它总成降低亮度
    m.mats[n].dimTarget = state.selected && !sel && n !== state.hover ? 0.38 : 1;
    if (sel) ensureOutline(n);
    if (m.mats[n].outline) m.mats[n].outline.forEach((l) => (l.visible = sel));
  }
}

// 选中总成的描边（按需生成，避免一次性为所有零件生成边线）
function ensureOutline(n) {
  const mm = state.model.mats[n];
  if (mm.outline) return;
  const mat = new THREE.LineBasicMaterial({ color: COLORS[n], transparent: true, opacity: 0.9, depthTest: true });
  mm.outline = [];
  const meshes = [];
  state.model.A[n].traverse((o) => o.isMesh && !o.isInstancedMesh && meshes.push(o));
  for (const o of meshes) {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 40), mat);
    e.raycast = () => {};
    e.renderOrder = 2;
    o.add(e);
    mm.outline.push(e);
  }
}

// ---------------------------------------------------------------- 相机
// 构图：把整车（当前拆解状态）各子件包围盒角点投影到屏幕，迭代求取居中且留边的目标点与距离
const HOME_DIR = new THREE.Vector3(0.95, 0.52, 1.25).normalize();
const _cam = new THREE.PerspectiveCamera();
const _p = new THREE.Vector3();

function vehiclePoints(t) {
  const m = state.model;
  const saved = state.explode.value;
  applyExplode(t);
  m.root.updateMatrixWorld(true);
  const pts = [];
  const b = new THREE.Box3();
  for (const n of ASSEMBLIES)
    for (const ch of m.A[n].children) {
      b.setFromObject(ch);
      if (b.isEmpty()) continue;
      for (let i = 0; i < 8; i++)
        pts.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
    }
  applyExplode(saved);
  m.root.updateMatrixWorld(true);
  return pts;
}

function ndcBounds(pts, pos, target) {
  _cam.copy(camera);
  _cam.position.copy(pos);
  _cam.lookAt(target);
  _cam.updateMatrixWorld(true);
  const r = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const p of pts) {
    _p.copy(p).project(_cam);
    if (_p.z > 1) _p.set(Math.sign(_p.x || 1) * 9, Math.sign(_p.y || 1) * 9, 0);
    r.minX = Math.min(r.minX, _p.x); r.maxX = Math.max(r.maxX, _p.x);
    r.minY = Math.min(r.minY, _p.y); r.maxY = Math.max(r.maxY, _p.y);
  }
  return r;
}

// fill：包围范围占画面半宽/半高的比例；oy：竖直方向中心偏移（NDC）
function frameFit(pts, dir, fillX, fillY, oy = 0) {
  const box = new THREE.Box3().setFromPoints(pts);
  const target = box.getCenter(new THREE.Vector3());
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let D = box.getSize(new THREE.Vector3()).length() / tanH;
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  for (let i = 0; i < 10; i++) {
    const pos = target.clone().addScaledVector(dir, D);
    const b = ndcBounds(pts, pos, target);
    right.setFromMatrixColumn(_cam.matrixWorld, 0);
    up.setFromMatrixColumn(_cam.matrixWorld, 1);
    const halfH = D * tanH, halfW = halfH * camera.aspect;
    target.addScaledVector(right, ((b.minX + b.maxX) / 2) * halfW);
    target.addScaledVector(up, ((b.minY + b.maxY) / 2 - oy) * halfH);
    D *= Math.max((b.maxX - b.minX) / 2 / fillX, (b.maxY - b.minY) / 2 / fillY);
  }
  return { pos: target.clone().addScaledVector(dir, D), target, D };
}

function fitView(t) {
  // 拆解态需给标签留边，组装态让车辆更饱满
  return t > 0 ? frameFit(vehiclePoints(t), HOME_DIR, 0.8, 0.8, -0.02) : frameFit(vehiclePoints(0), HOME_DIR, 0.76, 0.72, -0.04);
}

function computeHome() {
  const m = state.model;
  const a = fitView(0), b = fitView(1);
  const s = new THREE.Box3().setFromObject(m.root).getSize(new THREE.Vector3());
  halo.scale.setScalar(Math.max(s.x, s.z) * 0.62);
  halo2.scale.setScalar(Math.max(s.x, s.z) * 0.78);
  return { a, b, pos: a.pos, target: a.target };
}

function homeAt(t) {
  const h = state.home, k = easeIO(clamp01(t));
  return {
    pos: h.a.pos.clone().lerp(h.b.pos, k),
    target: h.a.target.clone().lerp(h.b.target, k),
  };
}

function tweenCamera(pos, target, dur = 1000) {
  return new Promise((resolve) => {
    if (state.tween) state.tween.resolve();
    state.tween = {
      p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(),
      start: performance.now(), dur, resolve,
    };
  });
}

// 聚焦：保持整车拆解范围基本完整，仅适度拉近（1.2–1.35 倍），并把目标总成移向画面中心偏一侧
function focusAssembly(name) {
  const m = state.model;
  state.follow = false;
  const pts = vehiclePoints(state.explode.value);
  const dir = camera.position.clone().sub(controls.target).normalize();
  dir.y = THREE.MathUtils.clamp(dir.y, 0.3, 0.7);
  dir.normalize();
  const whole = frameFit(pts, dir, 0.72, 0.7, -0.04);
  m.A[name].updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(m.A[name]).getCenter(new THREE.Vector3());
  let best = null;
  outer: for (const zoom of [1.35, 1.3, 1.25, 1.2, 1.12, 1.05, 1.0])
    for (const a of [0.7, 0.55, 0.4, 0.25, 0.1, 0]) {
      const target = whole.target.clone().lerp(c, a);
      const pos = target.clone().addScaledVector(dir, whole.D / zoom);
      const b = ndcBounds(pts, pos, target);
      if (b.minX >= -0.97 && b.maxX <= 0.97 && b.minY >= -0.93 && b.maxY <= 0.86) {
        best = { pos, target };
        break outer;
      }
    }
  best ||= whole;
  return tweenCamera(best.pos, best.target, 1100);
}

// ---------------------------------------------------------------- 标签与引导线
const labelsEl = $('#labels');
const leaders = $('#leaders');
const labelEls = {};
function buildLabels() {
  labelsEl.innerHTML = '';
  leaders.innerHTML = '';
  for (const n of ASSEMBLIES) {
    const el = document.createElement('div');
    el.className = 'asm-label';
    el.style.setProperty('--c', COLORS[n]);
    const cnt = state.v.hasParts ? `<b>${state.v.dist[n]}</b> 条真实配件` : '暂无价目';
    el.innerHTML = `<span class="dot"></span><span class="nm">${esc(n)}</span><span class="ct">${cnt}</span>`;
    el.addEventListener('click', () => selectAssembly(n, true));
    labelsEl.appendChild(el);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    line.setAttribute('stroke', COLORS[n]);
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', COLORS[n]);
    leaders.append(line, dot);
    labelEls[n] = { el, line, dot };
  }
}

const _b = new THREE.Box3(), _v = new THREE.Vector3();
function updateLabels(w, h) {
  const m = state.model;
  const vis = clamp01((state.explode.value - 0.12) / 0.3);
  leaders.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const items = [];
  for (const n of ASSEMBLIES) {
    const L = labelEls[n];
    if (!L) continue;
    const g = m.A[n];
    _b.setFromObject(g.userData.anchor);
    _b.getCenter(_v).project(camera);
    const x = (_v.x * 0.5 + 0.5) * w, y = (-_v.y * 0.5 + 0.5) * h;
    const [ox, oy] = g.userData.labelOff;
    const k = 0.4 + 0.6 * vis;
    const lw = L.el.offsetWidth || 160, lh = L.el.offsetHeight || 28;
    const left = ox < 0;
    let lx = x + ox * k, ly = y + oy * k;
    lx = left ? Math.min(Math.max(lx, lw + 10), w - 10) : Math.max(Math.min(lx, w - lw - 10), 10);
    items.push({ n, L, x, y, lx, ly, lw, lh, left, ok: _v.z < 1, k, ox });
  }
  // 标签防重叠：按竖直方向逐对推开（仅对水平方向有交叠的标签）
  const x0 = (it) => (it.left ? it.lx - it.lw : it.lx);
  const gap = 6;
  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    items.sort((a, b) => a.ly - b.ly);
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (x0(a) > x0(b) + b.lw + gap || x0(b) > x0(a) + a.lw + gap) continue;
        const need = (a.lh + b.lh) / 2 + gap - (b.ly - a.ly);
        if (need > 0) {
          a.ly -= need / 2;
          b.ly += need / 2;
          moved = true;
        }
      }
    for (const it of items) it.ly = Math.min(Math.max(it.ly, it.lh / 2 + 54), h - it.lh / 2 - 10);
    if (!moved) break;
  }
  for (const it of items) {
    const { n, L, x, y, lx, ly, left, ok, k, ox } = it;
    const show = vis > 0.01 && ok;
    const sel = state.selected === n;
    const op = show ? vis * (state.selected && !sel ? 0.6 : 1) : sel ? 1 : 0;
    L.el.style.opacity = op;
    L.el.style.pointerEvents = show ? 'auto' : 'none';
    L.el.style.zIndex = sel ? 2 : 1;
    L.el.classList.toggle('sel', sel);
    L.el.classList.toggle('left', left);
    L.el.style.transform = `translate(${lx}px, ${ly}px) translate(${left ? '-100%' : '0'}, -50%)`;
    const ex = x + (lx - x) * 0.55;
    L.line.setAttribute('points', `${x},${y} ${ex},${ly} ${lx},${ly}`);
    L.line.style.opacity = show ? op * 0.9 : 0;
    L.dot.setAttribute('cx', x);
    L.dot.setAttribute('cy', y);
    L.dot.style.opacity = show ? op : 0;
  }
}

// ---------------------------------------------------------------- 交互：悬停 / 点击
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let pointer = null, downAt = null;
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(state.model?.pickables || [], false);
  if (!hits.length) return null;
  if (state.shellMode === 'xray') {
    const inner = hits.find((h) => h.object.userData.assembly !== ASSEMBLIES[0]);
    if (inner) return inner.object.userData.assembly;
  }
  return hits[0].object.userData.assembly;
}
canvas.addEventListener('pointermove', (ev) => (pointer = ev));
canvas.addEventListener('pointerleave', () => {
  pointer = null;
  setHover(null);
});
canvas.addEventListener('pointerdown', (ev) => (downAt = [ev.clientX, ev.clientY]));
canvas.addEventListener('pointerup', (ev) => {
  if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return;
  const n = pick(ev);
  if (n) selectAssembly(n, true);
});
const tooltip = $('#tooltip');
function setHover(n, ev) {
  if (n !== state.hover) {
    state.hover = n;
    applyHighlight();
    canvas.style.cursor = n ? 'pointer' : 'grab';
  }
  if (n && ev) {
    const r = stage.getBoundingClientRect();
    tooltip.style.display = 'block';
    tooltip.style.transform = `translate(${ev.clientX - r.left + 16}px, ${ev.clientY - r.top + 12}px)`;
    tooltip.style.setProperty('--c', COLORS[n]);
    tooltip.innerHTML = `<b>${esc(n)}</b><span>${state.v.hasParts ? state.v.dist[n] + ' 条真实配件 · 点击查看' : '暂无价目 · 点击查看'}</span>`;
  } else tooltip.style.display = 'none';
}

function selectAssembly(n, focus = false) {
  state.selected = n;
  state.filter = n;
  state.checked.clear();
  applyHighlight();
  renderRight();
  renderLegend();
  return focus && n && ASSEMBLIES.includes(n) ? focusAssembly(n) : Promise.resolve();
}

// ---------------------------------------------------------------- UI 渲染
function renderSwitcher() {
  $('#switcher').innerHTML = DATA.vehicles
    .map(
      (v) => `<button data-id="${v.id}" class="${v.id === state.vid ? 'on' : ''}">
        <span class="plate">${esc(v.plate)}</span><span class="vt">${esc(v.type)}</span></button>`,
    )
    .join('');
  $('#switcher').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => selectVehicle(b.dataset.id)));
  $('#srcBadge').innerHTML = `<i></i>数据口径：配件价格来自真实配件价目表（合并）`;
}

function priceStats(parts) {
  const priced = parts.filter((p) => typeof p.price === 'number');
  if (!priced.length) return null;
  const ps = priced.map((p) => p.price);
  return { n: priced.length, min: Math.min(...ps), max: Math.max(...ps), sum: ps.reduce((a, b) => a + b, 0) };
}

function renderLeft() {
  const v = state.v;
  const st = priceStats(v.parts);
  const info = v.info.map(([k, val]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(val)}</b></div>`).join('');
  const photo = v.photo
    ? `<figure class="photo"><img src="${v.photo}" alt="${esc(v.photoCaption)}" /><figcaption><i class="live"></i>${esc(v.photoCaption)}</figcaption></figure>`
    : `<div class="photo placeholder"><div class="ph-icon">${v.model === 'dump' ? '🚚' : '🚛'}</div><span>暂无该车实拍图 · 以参数化 3D 模型展示</span></div>`;
  const ref = v.refPhoto
    ? `<figure class="ref"><img src="${v.refPhoto}" alt="${esc(v.refPhotoCaption)}" /><figcaption>${esc(v.refPhotoCaption)}</figcaption></figure>`
    : '';
  const stats = v.hasParts
    ? `<div class="stats">
        <div><b>${v.parts.length}</b><span>匹配配件（条）</span></div>
        <div><b>${st.n}</b><span>有单价（条）</span></div>
        <div><b>${fmtMoney(st.min)}–${fmtMoney(st.max)}</b><span>单价区间（元）</span></div>
      </div>`
    : `<div class="noparts">${esc(v.partsSource)}</div>`;
  $('#left').innerHTML = `
    <div class="panel-title"><span>车辆信息卡</span><em>ASSET</em></div>
    <div class="plate-big">${esc(v.plate)}</div>
    <div class="vtype">${esc(v.type)}</div>
    ${photo}
    <div class="kvs">${info}</div>
    ${stats}
    ${v.hasParts ? `<div class="src"><span>配件口径</span>${esc(v.partsSource)}</div>` : ''}
    ${v.noPartsNote ? `<div class="warn">${esc(v.noPartsNote)}</div>` : ''}
    ${ref}`;
}

function renderRight() {
  const v = state.v;
  const all = [...ASSEMBLIES, OTHER];
  const max = Math.max(1, ...all.map((n) => v.dist[n]));
  const bars = all
    .map(
      (n) => `<button class="bar ${state.filter === n ? 'on' : ''}" data-n="${esc(n)}" style="--c:${COLORS[n]}">
        <span class="ic">${ICONS[n]}</span><span class="bn">${esc(n)}</span>
        <span class="track"><i style="width:${(v.dist[n] / max) * 100}%"></i></span><b>${v.dist[n]}</b></button>`,
    )
    .join('');
  let body;
  if (!v.hasParts) {
    body = `<div class="empty">
      <div class="empty-ic">∅</div>
      <p><b>${esc(v.partsSource)}</b></p>
      <p class="muted">${esc(v.noPartsNote)}</p>
      <p class="muted">本页不展示、不估算任何价格。${state.filter ? `当前选中总成：<b style="color:${COLORS[state.filter]}">${esc(state.filter)}</b>` : ''}</p>
    </div>`;
  } else {
    const list = state.filter ? v.parts.filter((p) => p.assembly === state.filter) : v.parts;
    const rows = list
      .map(
        (p) => `<tr class="${state.checked.has(p.row) ? 'ck' : ''}" data-row="${p.row}" title="原表第 ${p.row} 行 · ${esc(p.category.replace('\n', ''))}">
          <td><input type="checkbox" ${state.checked.has(p.row) ? 'checked' : ''} /></td>
          <td class="nm">${state.filter ? '' : `<i class="sw" style="background:${COLORS[p.assembly]}"></i>`}${esc(p.name)}${p.nameFilled ? '<sup title="原表物资名称为合并单元格，已向下填充">※</sup>' : ''}</td>
          <td>${esc(p.spec)}</td><td class="c">${esc(p.unit)}</td><td class="r">${fmtPrice(p.price)}</td></tr>`,
      )
      .join('');
    const st = priceStats(list);
    body = `
      <div class="list-head">
        <div><span class="cur" style="--c:${COLORS[state.filter] || '#7fd6ff'}">${esc(state.filter || '全部配件')}</span>
          <em>${list.length} 条${st ? ` · 单价合计 ${fmtMoney(st.sum)} 元（各 1 件，参考）` : ''}</em></div>
        ${state.filter ? '<button class="ghost sm" id="showAll">显示全部</button>' : ''}
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th><input type="checkbox" id="ckAll" /></th><th>物资名称</th><th>规格型号</th><th class="c">单位</th><th class="r">单价(元)</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" class="muted c">该总成暂无关联配件条目</td></tr>'}</tbody>
      </table></div>
      <div class="actions">
        <span class="muted">${state.checked.size ? `已勾选 ${state.checked.size} 条` : '未勾选时带入当前列表全部配件'}</span>
        <button class="primary" id="toRepair" ${list.length ? '' : 'disabled'}>带入报修单</button>
      </div>
      <div class="foot">※ 原表物资名称为合并单元格、已向下填充。价格、规格、单位逐字取自价目表，空值显示「—」。</div>`;
  }
  $('#right').innerHTML = `
    <div class="panel-title"><span>配件检查面板</span><em>INSPECTOR</em></div>
    <div class="bars">${bars}</div>
    ${body}`;
  $('#right').querySelectorAll('.bar').forEach((b) =>
    b.addEventListener('click', () => {
      const n = b.dataset.n;
      if (ASSEMBLIES.includes(n)) selectAssembly(n, true);
      else {
        state.filter = n;
        state.selected = null;
        state.checked.clear();
        applyHighlight();
        renderRight();
        renderLegend();
      }
    }),
  );
  $('#showAll')?.addEventListener('click', () => {
    state.filter = null;
    state.selected = null;
    state.checked.clear();
    applyHighlight();
    renderRight();
    renderLegend();
  });
  $('#right').querySelectorAll('tbody tr[data-row]').forEach((tr) =>
    tr.addEventListener('click', (e) => {
      const r = +tr.dataset.row;
      state.checked.has(r) ? state.checked.delete(r) : state.checked.add(r);
      renderRight();
    }),
  );
  $('#ckAll')?.addEventListener('change', (e) => {
    const list = state.filter ? v.parts.filter((p) => p.assembly === state.filter) : v.parts;
    state.checked = new Set(e.target.checked ? list.map((p) => p.row) : []);
    renderRight();
  });
  $('#toRepair')?.addEventListener('click', openRepair);
}

function openRepair() {
  const v = state.v;
  const list = (state.filter ? v.parts.filter((p) => p.assembly === state.filter) : v.parts).filter(
    (p) => !state.checked.size || state.checked.has(p.row),
  );
  const st = priceStats(list);
  const now = new Date();
  $('#modalBody').innerHTML = `
    <div class="ro-meta">
      <div><span>车辆</span><b>${esc(v.plate)}</b></div>
      <div><span>车型</span><b>${esc(v.type)}</b></div>
      <div><span>报修总成</span><b>${esc(state.filter || '全部')}</b></div>
      <div><span>生成时间</span><b>${now.toLocaleString('zh-CN', { hour12: false })}</b></div>
    </div>
    <table class="ro">
      <thead><tr><th>#</th><th>物资名称</th><th>规格型号</th><th>单位</th><th class="r">单价(元)</th><th>原表行</th></tr></thead>
      <tbody>${list
        .map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${esc(p.spec)}</td><td>${esc(p.unit)}</td><td class="r">${fmtPrice(p.price)}</td><td>${p.row}</td></tr>`)
        .join('')}</tbody>
    </table>
    <div class="ro-foot">
      <span>共 ${list.length} 项${st ? ` · 单价合计 ${fmtMoney(st.sum)} 元（各按 1 件计，仅供参考）` : ''}</span>
      <span class="demo-tag">此为演示预览，未提交、未保存任何数据</span>
    </div>`;
  $('#modal').hidden = false;
}
$('#modalClose').addEventListener('click', () => ($('#modal').hidden = true));
$('#modal').addEventListener('click', (e) => e.target.id === 'modal' && ($('#modal').hidden = true));

function renderLegend() {
  $('#legend').innerHTML = ASSEMBLIES.map(
    (n) => `<button class="chip ${state.selected === n ? 'on' : ''}" data-n="${esc(n)}" style="--c:${COLORS[n]}"><i></i>${esc(n)}<b>${state.v.hasParts ? state.v.dist[n] : '—'}</b></button>`,
  ).join('');
  $('#legend').querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => selectAssembly(b.dataset.n, true)));
}

// ---------------------------------------------------------------- 控制条
const slider = $('#explodeSlider');
slider.addEventListener('input', () => setExplode(slider.value / 100));
$('#explodeBtn').addEventListener('click', () => setExplode(state.explode.target > 0.5 ? 0 : 1));
document.querySelectorAll('#shellSeg button').forEach((b) => b.addEventListener('click', () => setShellMode(b.dataset.mode)));
$('#resetBtn').addEventListener('click', () => {
  state.selected = null;
  applyHighlight();
  renderLegend();
  const h = homeAt(state.explode.target);
  tweenCamera(h.pos, h.target, 900).then(() => (state.follow = true));
});

function syncExplodeUI() {
  const t = state.explode.target;
  slider.value = Math.round(t * 100);
  slider.style.setProperty('--p', `${t * 100}%`);
  $('#explodeVal').textContent = `${Math.round(t * 100)}%`;
  $('#explodeBtn').textContent = t > 0.5 ? '还原组装' : '一键爆炸拆解';
  $('#explodeBtn').classList.toggle('active', t > 0.5);
}

// ---------------------------------------------------------------- 对外 API
function setExplode(t) {
  t = clamp01(+t || 0);
  state.explode.target = t;
  syncExplodeUI();
  return new Promise((resolve) => state.explode.waiters.push(resolve));
}

function setShellMode(mode) {
  state.shellMode = mode === 'xray' ? 'xray' : 'solid';
  applyShellMode();
  return nextFrame();
}

async function selectVehicle(id) {
  if (!VEH[id]) throw new Error('未知车辆 id: ' + id);
  disposeModel(state.model);
  state.vid = id;
  state.v = VEH[id];
  state.selected = state.hover = state.filter = null;
  state.checked.clear();
  const model = BUILDERS[state.v.model]();
  prepareModel(model);
  scene.add(model.root);
  state.model = model;
  applyExplode(state.explode.value);
  applyShellMode();
  applyHighlight();
  buildLabels();
  renderSwitcher();
  renderLeft();
  renderRight();
  renderLegend();
  $('#hudTitle').innerHTML = `<b>${esc(state.v.plate)}</b> ${esc(state.v.type)}`;
  state.home = computeHome();
  if (state.tween) state.tween.resolve(), (state.tween = null);
  state.follow = true;
  const h0 = homeAt(state.explode.value);
  camera.position.copy(h0.pos);
  controls.target.copy(h0.target);
  controls.update();
  await nextFrame();
  await nextFrame();
}

function clickAssembly(name) {
  if (!ASSEMBLIES.includes(name) && name !== OTHER) throw new Error('未知总成: ' + name);
  if (name === OTHER) {
    state.filter = OTHER;
    state.selected = null;
    applyHighlight();
    renderRight();
    return nextFrame();
  }
  return selectAssembly(name, true).then(nextFrame);
}

let frameWaiters = [];
const nextFrame = () => new Promise((r) => frameWaiters.push(r));

// ---------------------------------------------------------------- 主循环
let lastW = 0, lastH = 0;
let lastT = performance.now(), elapsed = 0;
function frame() {
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.05);
  lastT = now;
  elapsed += dt;
  const w = stage.clientWidth, h = stage.clientHeight;
  if (w !== lastW || h !== lastH) {
    lastW = w;
    lastH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  // 拆解插值
  const ex = state.explode;
  const diff = ex.target - ex.value;
  if (Math.abs(diff) > 0.0005) ex.value += diff * (1 - Math.exp(-dt * 7));
  else if (ex.value !== ex.target || ex.waiters.length) {
    ex.value = ex.target;
    ex.waiters.splice(0).forEach((r) => r());
  }
  applyExplode(ex.value);
  // 相机补间
  if (state.tween) {
    const tw = state.tween;
    const k = easeIO(clamp01((performance.now() - tw.start) / tw.dur));
    camera.position.lerpVectors(tw.p0, tw.p1, k);
    controls.target.lerpVectors(tw.t0, tw.t1, k);
    if (k >= 1) {
      state.tween = null;
      tw.resolve();
    }
  }
  if (state.follow && !state.tween && state.home) {
    const h = homeAt(ex.value);
    camera.position.copy(h.pos);
    controls.target.copy(h.target);
  }
  controls.enabled = !state.tween;
  controls.update();
  // 装饰动画
  const t = elapsed;
  gridMat.uniforms.uTime.value = STATIC ? 0 : t;
  haloMat.opacity = STATIC ? 0.35 : 0.28 + Math.sin(t * 2) * 0.08;
  if (!STATIC) for (const s of state.model?.spinners || []) {
    if (s.userData.spin) s.rotation.y += s.userData.spin * dt;
    if (s.userData.spinZ) s.rotation.z += s.userData.spinZ * dt;
  }
  if (state.model)
    for (const n of ASSEMBLIES) {
      const mm = state.model.mats[n];
      mm.dim.value += (mm.dimTarget - mm.dim.value) * (1 - Math.exp(-dt * 10));
      if (Math.abs(mm.dimTarget - mm.dim.value) < 0.002) mm.dim.value = mm.dimTarget;
    }
  if (pointer && !state.tween) {
    setHover(pick(pointer), pointer);
    pointer = null;
  }
  renderer.render(scene, camera);
  if (state.model) updateLabels(w, h);
  frameWaiters.splice(0).forEach((r) => r());
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- 启动
const ready = (async () => {
  requestAnimationFrame(frame);
  await selectVehicle(new URLSearchParams(location.search).get('v') || 'suU90657');
  await nextFrame();
  $('#loading').remove();
})();

window.__demo = {
  selectVehicle,
  setExplode,
  setShellMode,
  clickAssembly,
  ready,
  get state() {
    return { vehicle: state.vid, explode: state.explode.value, shellMode: state.shellMode, selected: state.selected, filter: state.filter };
  },
};
