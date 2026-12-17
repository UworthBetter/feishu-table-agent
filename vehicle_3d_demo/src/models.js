// 三辆样例车的参数化模型。坐标：X 向前，Y 向上，Z 为车宽方向；地面 y = 0。
import * as THREE from 'three';
import {
  PI, V3, baseMaterials, std, glow, place, box, cyl, cylX, cylZ, sphere, torus, rod, tube, segFrame,
  extrudeProfile, flatShape, fender, wheel, canvasTexture, plate,
} from './kit.js';
import { ASSEMBLIES } from './classify.js';

const [SHELL, POWER, WHEELS, CHASSIS, LAMPS, WORK] = ASSEMBLIES;

function makeAsm() {
  const root = new THREE.Group();
  const A = {};
  for (const n of ASSEMBLIES) {
    const g = new THREE.Group();
    g.name = n;
    g.userData.assembly = n;
    g.userData.dir = V3();
    root.add(g);
    A[n] = g;
  }
  return { root, A };
}
// 子件爆炸偏移
const ex = (obj, x, y, z) => ((obj.userData.ex = V3(x, y, z)), obj);
const grp = (parent, x = 0, y = 0, z = 0) => place(parent, new THREE.Group(), x, y, z);

// ---------- 通用部件 ----------
function mirror(parent, M, a, b, size = [0.05, 0.3, 0.16]) {
  parent.add(rod(a, b, 0.014, M.chrome));
  const head = box(...size, M.dark, 0.02);
  head.position.copy(b);
  parent.add(head);
  const glass = box(0.006, size[1] * 0.88, size[2] * 0.86, M.chrome);
  glass.position.copy(b).add(V3(-size[0] / 2 - 0.004, 0, 0));
  parent.add(glass);
  return head;
}

function leafSpring(parent, M, x, y, z, len, n = 5) {
  const g = grp(parent, x, y, z);
  for (let i = 0; i < n; i++) place(g, box(len * (1 - i * 0.16), 0.022, 0.07, M.steel), 0, -i * 0.024, 0);
  place(g, box(0.06, 0.12 + n * 0.024, 0.09, M.frame), 0, -0.05, 0); // U 型螺栓座
  return g;
}

function engineBlock(parent, M, s = 1, opt = {}) {
  const g = new THREE.Group();
  parent.add(g);
  place(g, box(0.62 * s, 0.42 * s, 0.5 * s, M.engine, 0.03 * s), 0, 0, 0);
  place(g, box(0.6 * s, 0.12 * s, 0.46 * s, M.engine2, 0.02 * s), 0, 0.27 * s, 0);
  const cover = box(0.56 * s, 0.08 * s, 0.32 * s, std(opt.cover ?? 0xb8392a, 0.35, 0.5), 0.03 * s);
  place(g, cover, 0, 0.37 * s, 0);
  for (let i = 0; i < 4; i++) place(g, box(0.02 * s, 0.03 * s, 0.3 * s, M.chrome), (-0.21 + i * 0.14) * s, 0.42 * s, 0);
  place(g, box(0.5 * s, 0.14 * s, 0.4 * s, M.dark, 0.02 * s), 0, -0.27 * s, 0); // 油底壳
  // 进/排气歧管
  for (let i = 0; i < 4; i++) {
    const x = (-0.21 + i * 0.14) * s;
    g.add(tube([[x, 0.25 * s, 0.22 * s], [x, 0.3 * s, 0.32 * s], [x * 0.6, 0.38 * s, 0.36 * s]], 0.022 * s, M.engine2, 12));
    g.add(tube([[x, 0.2 * s, -0.23 * s], [x, 0.18 * s, -0.3 * s], [x * 0.5, 0.12 * s, -0.33 * s]], 0.025 * s, M.copper, 12));
  }
  // 前端皮带轮 + 皮带
  const fx = 0.33 * s;
  const pul = [[0.0, -0.12, 0.0, 0.1], [0.0, 0.14, 0.0, 0.07], [0.0, 0.08, 0.2, 0.06], [0.0, 0.1, -0.19, 0.055]];
  for (const [, y, z, r] of pul) place(g, cylX(r * s, 0.04 * s, M.steel), fx, y * s, z * s);
  const belt = new THREE.CatmullRomCurve3(
    [[-0.12 - 0.1, 0], [0.08, 0.27], [0.14 + 0.07, 0], [0.1, -0.25]].map(([y, z]) => V3(fx + 0.002, y * s, z * s)),
    true,
  );
  g.add(new THREE.Mesh(new THREE.TubeGeometry(belt, 64, 0.012 * s, 6, true), M.rubber));
  return g;
}

function radiator(parent, M, x, y, h, w) {
  const g = grp(parent, x, y, 0);
  place(g, box(0.07, h, w, M.dark, 0.01));
  for (let i = 0; i < 12; i++) place(g, box(0.075, 0.012, w * 0.92, M.steel), 0, -h / 2 + (i + 0.5) * (h / 12), 0);
  // 风扇
  const fan = grp(g, -0.1, 0, 0);
  place(fan, cylX(0.05, 0.06, M.darker));
  for (let i = 0; i < 7; i++) {
    const b = box(0.012, h * 0.36, 0.08, M.darker);
    const a = (i / 7) * PI * 2;
    b.position.set(0, Math.cos(a) * h * 0.2, Math.sin(a) * h * 0.2);
    b.rotation.set(a, 0, 0.35);
    fan.add(b);
  }
  return g;
}

function filterCan(M, r, h, mat, band = M.dark) {
  const g = new THREE.Group();
  g.add(cyl(r, r, h, mat, 28));
  place(g, cyl(r * 1.04, r * 1.04, h * 0.12, band, 28), 0, h * 0.42, 0);
  for (let i = 0; i < 3; i++) place(g, torus(r * 1.0, r * 0.03, M.darker, 28), 0, -h * 0.25 + i * h * 0.15, 0, PI / 2);
  return g;
}

function windshieldWipers(frame, M, width, n = 2) {
  const len = frame.userData.len;
  for (let i = 0; i < n; i++) {
    const zz = n === 1 ? 0 : (-0.5 + i / (n - 1)) * width * 0.5;
    const w = place(frame, new THREE.Group(), 0.02, -len / 2 + 0.06, zz, 0.9 * (i % 2 ? 1 : 1));
    place(w, box(0.015, len * 0.55, 0.018, M.darker), 0, len * 0.27, 0);
    place(w, box(0.03, 0.04, 0.04, M.darker), 0, 0, 0);
  }
}

function sideDecal(text, sub, color = '#14b3c2') {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = color;
    g.fillRect(0, h * 0.7, w, h * 0.12);
    g.fillStyle = '#1b4fd1';
    g.fillRect(0, h * 0.86, w, h * 0.06);
    g.fillStyle = '#123a7a';
    g.font = 'bold 72px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    g.textBaseline = 'middle';
    g.fillText(text, 30, h * 0.36);
    g.font = '36px "Noto Sans CJK SC",sans-serif';
    g.fillStyle = '#2a5d9c';
    g.fillText(sub, w - 30 - g.measureText(sub).width, h * 0.4);
  });
}

// =====================================================================
// 1. 苏U90657 轻型自卸货车
// =====================================================================
export function buildDump() {
  const M = baseMaterials({ paint: 0x2a66d9, stripe: 0xf2f5f8 });
  const boxPaint = std(0x4d6382, 0.45, 0.55);
  const ribPaint = std(0x33445c, 0.45, 0.6);
  const { root, A } = makeAsm();
  const R = 0.36, TW = 0.2, W = 1.84;
  const FX = 2.25, RX = -0.85;

  // ---------------- 车身外壳 ----------------
  A[SHELL].userData.dir = V3(0, 1.75, 0);
  const cab = ex(grp(A[SHELL]), 0.65, 0.35, 0);
  cab.add(extrudeProfile([[1.22, 0.74], [2.78, 0.74], [2.82, 1.42], [2.55, 2.18], [2.42, 2.26], [1.34, 2.26], [1.22, 2.14]], W, M.paint, 0.05));
  const ws = segFrame(2.82, 1.46, 2.56, 2.16, 0.056);
  cab.add(ws);
  place(ws, box(0.012, ws.userData.len, W * 0.86, M.glass));
  place(ws, box(0.008, ws.userData.len + 0.04, W * 0.9, M.darker), -0.006, 0, 0);
  for (const s of [-1, 1]) {
    const zz = s * (W / 2 + 0.004);
    place(cab, flatShape([[1.88, 1.46], [2.7, 1.46], [2.5, 2.12], [1.88, 2.12]], M.darker), 0, 0, zz - s * 0.001);
    place(cab, flatShape([[1.91, 1.49], [2.66, 1.49], [2.48, 2.09], [1.91, 2.09]], M.glass), 0, 0, zz + s * 0.002);
    place(cab, flatShape([[1.36, 1.5], [1.78, 1.5], [1.78, 2.08], [1.36, 2.08]], M.glass), 0, 0, zz + s * 0.002);
    place(cab, box(0.008, 1.32, 0.006, M.darker), 1.84, 1.46, zz); // 门缝
    place(cab, box(0.86, 0.008, 0.006, M.darker), 2.27, 0.82, zz);
    place(cab, box(0.12, 0.03, 0.03, M.chrome, 0.01), 1.98, 1.36, zz + s * 0.012); // 门把手
    place(cab, box(1.6, 0.06, 0.006, M.stripe), 2.02, 1.18, zz);
    place(cab, box(0.3, 0.04, 0.2, M.dark), 2.1, 0.62, s * (W / 2 - 0.1)); // 踏板
    mirror(cab, M, V3(2.6, 1.72, s * 0.9), V3(2.72, 1.76, s * 1.13));
    cab.add(rod(V3(2.66, 1.32, s * 0.92), V3(2.72, 1.62, s * 1.13), 0.01, M.chrome));
  }
  place(cab, box(0.006, 0.4, 1.0, M.glass), 1.166, 1.86, 0); // 后窗
  place(cab, box(0.22, 0.035, W * 0.94, M.dark, 0.012), 2.56, 2.28, 0, 0, 0, -0.25); // 遮阳板
  const grille = grp(cab, 2.875, 1.1, 0);
  place(grille, box(0.03, 0.38, 1.12, M.darker, 0.01));
  for (let i = 0; i < 5; i++) place(grille, box(0.02, 0.022, 1.08, M.chrome), 0.018, -0.14 + i * 0.07, 0);
  place(grille, box(0.02, 0.08, 0.2, M.chrome, 0.01), 0.03, 0.26, 0);
  place(cab, box(0.2, 0.22, 1.94, M.dark, 0.04), 2.92, 0.64, 0); // 保险杠
  place(cab, plate('苏U·90657', M, '#f5c518', '#111'), 3.025, 0.62, 0, 0, PI / 2);
  for (const s of [-1, 1]) {
    const f = fender(R + 0.07, 0.035, TW + 0.1, 0.2, PI - 0.2, M.dark);
    place(cab, f, FX, R, s * 0.72);
  }

  const cargo = ex(grp(A[SHELL]), -0.45, 0.3, 0);
  const cx = -0.825, CL = 3.85, CW = 1.96;
  place(cargo, box(CL, 0.08, CW, boxPaint, 0.01), cx, 0.9, 0);
  for (const s of [-1, 1]) {
    place(cargo, box(CL, 0.55, 0.05, boxPaint, 0.01), cx, 1.215, s * (CW / 2));
    for (let x = -2.65; x <= 1.0; x += 0.405) place(cargo, box(0.06, 0.56, 0.05, ribPaint, 0.01), x, 1.215, s * (CW / 2 + 0.035));
    place(cargo, box(CL + 0.04, 0.07, 0.09, ribPaint, 0.015), cx, 1.5, s * (CW / 2 + 0.02));
    place(cargo, box(CL + 0.04, 0.07, 0.09, ribPaint, 0.015), cx, 0.93, s * (CW / 2 + 0.02));
    // 后挡泥板 + 挡泥皮
    place(cargo, fender(R + 0.07, 0.03, 0.48, 0.12, PI - 0.12, M.dark), RX, R, s * 0.79);
    place(cargo, box(0.02, 0.32, 0.44, M.rubber), RX - 0.5, 0.42, s * 0.79);
    // 侧防护栏
    place(cargo, box(1.95, 0.05, 0.03, M.steel), 0.68, 0.52, s * 0.95);
    place(cargo, box(1.95, 0.05, 0.03, M.steel), 0.68, 0.68, s * 0.95);
  }
  place(cargo, box(0.06, 0.82, CW, boxPaint, 0.01), 1.09, 1.33, 0); // 前栏板
  for (let i = 0; i < 4; i++) place(cargo, box(0.05, 0.05, CW, ribPaint), 1.12, 1.0 + i * 0.2, 0);
  place(cargo, box(0.06, 0.55, CW, boxPaint, 0.01), -2.78, 1.215, 0); // 尾门
  for (let i = 0; i < 8; i++) place(cargo, box(0.012, 0.08, 0.22, i % 2 ? M.red : M.white), -2.815, 1.02, -0.85 + i * 0.243);
  for (const s of [-1, 1]) place(cargo, cylZ(0.025, 0.12, M.chrome), -2.82, 1.48, s * 0.7);
  place(cargo, box(0.08, 0.12, 1.7, M.steel, 0.02), -2.72, 0.42, 0); // 后防护
  place(cargo, plate('苏U·90657', M, '#f5c518', '#111'), -2.8, 0.72, 0, 0, -PI / 2);

  // ---------------- 动力与油液三滤 ----------------
  A[POWER].userData.dir = V3(1.45, 0.55, 0);
  const eng = grp(A[POWER], 2.1, 0.98, 0);
  engineBlock(eng, M, 1);
  radiator(A[POWER], M, 2.7, 1.05, 0.5, 0.72);
  const fil = grp(A[POWER]);
  ex(place(fil, filterCan(M, 0.055, 0.16, M.filterOrange), 1.98, 0.8, 0.33), 0, -0.1, 0.55);
  ex(place(fil, filterCan(M, 0.05, 0.18, M.filterWhite, M.filterBlue), 1.72, 1.0, 0.38), 0, 0.25, 0.6);
  const sep = ex(grp(fil, 1.52, 0.95, 0.42), -0.15, 0.15, 0.75);
  place(sep, cyl(0.055, 0.055, 0.06, M.filterBlue), 0, 0.08, 0);
  place(sep, cyl(0.05, 0.04, 0.12, std(0xd6ecff, 0.05, 0.2, { transparent: true, opacity: 0.55 })), 0, -0.02, 0);
  const af = ex(grp(fil, 1.0, 0.62, 0.62), -0.2, 0.25, 0.7);
  place(af, cylZ(0.13, 0.3, M.darker));
  for (let i = 0; i < 4; i++) place(af, cylZ(0.135, 0.015, M.dark), 0, 0, -0.1 + i * 0.066);
  A[POWER].add(tube([[1.0, 0.7, 0.48], [1.4, 0.9, 0.35], [1.85, 1.2, 0.25]], 0.045, M.hose));
  // 燃油箱、排气
  const tank = grp(A[POWER], 0.35, 0.55, 0.66);
  place(tank, cylX(0.18, 0.7, M.steel));
  for (const d of [-0.22, 0.22]) place(tank, cylX(0.186, 0.03, M.darker), d, 0, 0);
  place(tank, cyl(0.04, 0.04, 0.05, M.darker), 0.15, 0.19, 0);
  A[POWER].add(tube([[1.95, 0.9, -0.33], [1.6, 0.6, -0.55], [0.6, 0.55, -0.6], [0.0, 0.55, -0.6]], 0.035, M.steel));
  place(A[POWER], cylX(0.11, 0.55, M.steel), -0.2, 0.55, -0.62);

  // ---------------- 四轮与轮胎 ----------------
  for (const s of [-1, 1]) {
    ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 6 }), FX, R, s * 0.72), 0, 0, s * 1.0);
    const dual = ex(grp(A[WHEELS], RX, R, s * 0.78), 0, 0, s * 1.05);
    place(dual, wheel(R, TW, M), 0, 0, -s * 0.105);
    place(dual, wheel(R, TW, M), 0, 0, s * 0.105);
  }
  ex(place(A[WHEELS], wheel(R, TW, M), -2.2, 0.5, 0, PI / 2), -1.3, 0, 0); // 备胎

  // ---------------- 离合/传动底盘 ----------------
  const C = A[CHASSIS];
  for (const s of [-1, 1]) {
    place(C, box(5.35, 0.16, 0.06, M.frame), -0.075, 0.62, s * 0.42);
    leafSpring(C, M, FX, 0.5, s * 0.42, 0.95);
    leafSpring(C, M, RX, 0.5, s * 0.42, 1.15, 6);
    place(C, cylZ(0.17, 0.025, M.steel), FX, R, s * 0.56); // 前碟刹
    place(C, box(0.08, 0.1, 0.05, M.red, 0.01), FX + 0.13, R + 0.08, s * 0.53);
    place(C, cylZ(0.2, 0.12, M.engine), RX, R, s * 0.5); // 后鼓刹
  }
  for (const x of [2.45, 1.3, 0.3, -0.6, -1.7, -2.6]) place(C, box(0.06, 0.12, 0.84, M.frame), x, 0.6, 0);
  place(C, box(0.1, 0.1, 1.2, M.frame), FX, 0.3, 0); // 前桥
  C.add(rod(V3(FX - 0.18, 0.3, -0.58), V3(FX - 0.18, 0.3, 0.58), 0.018, M.steel)); // 横拉杆
  place(C, box(0.16, 0.14, 0.12, M.engine2, 0.02), 2.5, 0.62, 0.34); // 转向机
  C.add(rod(V3(2.5, 0.56, 0.34), V3(FX - 0.1, 0.36, 0.55), 0.016, M.steel));
  place(C, cylZ(0.07, 1.4, M.frame), RX, R, 0); // 后桥
  place(C, sphere(0.17, M.engine), RX, R, 0);
  place(C, cylX(0.12, 0.12, M.engine2), RX + 0.14, R, 0);
  const bell = new THREE.CylinderGeometry(0.2, 0.25, 0.18, 28);
  bell.rotateZ(PI / 2);
  place(C, new THREE.Mesh(bell, M.engine2), 1.7, 0.94, 0);
  const clutch = ex(grp(C, 1.76, 0.95, 0), 0.0, 0.55, 0.8);
  place(clutch, cylX(0.17, 0.02, M.copper));
  place(clutch, cylX(0.19, 0.04, M.steel), -0.05, 0, 0);
  for (let i = 0; i < 6; i++) place(clutch, box(0.03, 0.1, 0.03, M.chrome), 0.015, Math.cos((i / 6) * PI * 2) * 0.1, Math.sin((i / 6) * PI * 2) * 0.1);
  const gb = grp(C, 1.38, 0.92, 0);
  place(gb, box(0.44, 0.3, 0.3, M.engine2, 0.04));
  for (let i = 0; i < 4; i++) place(gb, box(0.02, 0.3, 0.31, M.engine), -0.15 + i * 0.1, 0, 0);
  place(gb, cyl(0.04, 0.05, 0.2, M.darker), 0.05, 0.22, 0);
  C.add(rod(V3(1.15, 0.86, 0), V3(RX + 0.2, R + 0.02, 0), 0.04, M.steel));
  for (const p of [V3(1.13, 0.86, 0), V3(RX + 0.22, R + 0.02, 0)]) place(C, sphere(0.06, M.engine), p.x, p.y, p.z);
  place(C, box(0.1, 0.08, 0.14, M.dark), 0.2, 0.62, 0); // 中间支撑

  // ---------------- 灯具与雨刮 ----------------
  const L = A[LAMPS];
  for (const s of [-1, 1]) {
    ex(place(L, box(0.05, 0.15, 0.3, M.lightW, 0.03), 2.89, 1.1, s * 0.7), 2.3, 0.75, 0);
    ex(place(L, box(0.05, 0.1, 0.11, M.lightA, 0.02), 2.88, 1.1, s * 0.92), 2.3, 0.75, 0);
    ex(place(L, cylX(0.05, 0.03, M.lightW), 3.03, 0.62, s * 0.7), 2.3, 0.75, 0);
    const tl = ex(grp(L, -2.79, 0.55, s * 0.72), -1.0, 0.25, 0);
    place(tl, box(0.04, 0.12, 0.26, M.dark, 0.01));
    place(tl, box(0.03, 0.09, 0.1, M.lightR, 0.01), -0.02, 0, -s * 0.06);
    place(tl, box(0.03, 0.09, 0.08, M.lightA, 0.01), -0.02, 0, s * 0.07);
  }
  const roof = ex(grp(L, 1.95, 2.36, 0), 0.65, 2.55, 0);
  place(roof, box(0.22, 0.1, 0.9, M.lightA, 0.04));
  place(roof, box(0.24, 0.03, 0.95, M.darker, 0.01), 0, -0.06, 0);
  for (const z of [-0.6, 0, 0.6]) place(L, box(0.05, 0.04, 0.1, M.lightA, 0.01), 2.5, 2.3, z).userData.ex = V3(0.65, 2.45, 0);
  const wf = ex(segFrame(2.82, 1.46, 2.56, 2.16, 0.075), 0.65 + 0.4, 2.1, 0);
  L.add(wf);
  windshieldWipers(wf, M, W);
  ex(place(L, cyl(0.06, 0.015, 0.12, M.chrome, 20), 2.84, 0.8, 0.42, 0, 0, -PI / 2), 2.3, 0.5, 0); // 喇叭

  // ---------------- 电气/作业总成 ----------------
  const E = A[WORK];
  E.userData.dir = V3(0, 0.3, 0);
  const lift = grp(E);
  const pA = V3(0.18, 0.62, 0), pB = V3(-0.6, 0.86, 0);
  const d = pB.clone().sub(pA);
  lift.add(rod(pA, pA.clone().addScaledVector(d, 0.55), 0.08, M.yellow, 24));
  lift.add(rod(pA.clone().addScaledVector(d, 0.5), pA.clone().addScaledVector(d, 0.82), 0.062, M.chrome, 24));
  lift.add(rod(pA.clone().addScaledVector(d, 0.78), pB, 0.046, M.chrome, 24));
  place(lift, cylZ(0.06, 0.3, M.dark), pA.x, pA.y, 0);
  place(lift, cylZ(0.05, 0.26, M.dark), pB.x, pB.y, 0);
  ex(lift, 0, 0.35, 0);
  const ht = ex(grp(E, -0.15, 0.6, 0.62), 0, 0.2, 0.75);
  place(ht, box(0.3, 0.22, 0.18, M.dark, 0.02));
  place(ht, cyl(0.03, 0.03, 0.04, M.yellow), 0.08, 0.13, 0);
  place(E, cylX(0.06, 0.14, M.steel), 1.42, 0.72, -0.22);
  E.add(tube([[1.36, 0.7, -0.22], [1.0, 0.58, -0.05], [0.3, 0.6, 0.0], [0.2, 0.62, 0]], 0.018, M.hose));
  E.add(tube([[1.4, 0.72, -0.15], [1.0, 0.6, 0.3], [0.2, 0.62, 0.5], [-0.1, 0.6, 0.55]], 0.018, M.hose));
  const bat = ex(grp(E, 0.95, 0.56, -0.66), 0, 0.3, -0.75);
  place(bat, box(0.34, 0.24, 0.22, M.darker, 0.02));
  place(bat, box(0.35, 0.02, 0.23, M.blue), 0, 0.12, 0);
  place(bat, cyl(0.02, 0.02, 0.04, M.red), 0.1, 0.14, 0);
  place(bat, cyl(0.02, 0.02, 0.04, M.darker), -0.1, 0.14, 0);
  ex(place(E, cylX(0.075, 0.13, M.steel), 2.42, 1.12, -0.24), 0.2, 0.3, -0.6); // 发电机
  ex(place(E, cylX(0.05, 0.22, M.darker), 1.86, 0.82, -0.3), 0.1, 0.1, -0.7); // 起动机
  ex(place(E, cylX(0.07, 0.15, M.engine2), 2.42, 0.86, 0.26), 0.2, 0.1, 0.6); // 空调压缩机
  E.add(tube([[2.4, 0.76, -0.38], [1.6, 0.72, -0.4], [0.9, 0.72, -0.4], [-1.5, 0.72, -0.4], [-2.6, 0.7, -0.4]], 0.012, M.wire));

  return finalize(root, A, {
    anchors: { [WHEELS]: A[WHEELS].children[1], [CHASSIS]: gb, [WORK]: lift, [LAMPS]: roof },
    labelOff: { [SHELL]: [0, -60], [POWER]: [80, -50], [WHEELS]: [70, 70], [CHASSIS]: [-150, 90], [LAMPS]: [110, -40], [WORK]: [-170, -30] },
  });
}

// =====================================================================
// 2. 苏EYG508 重型高压清洗车
// =====================================================================
export function buildWasher() {
  const M = baseMaterials({ paint: 0xf1f4f8, stripe: 0x0fb3a8, rim: 0xd9dee5 });
  const tankMat = std(0xc9d3de, 0.28, 0.75);
  const pumpBlue = std(0x1f5fbf, 0.35, 0.5);
  const { root, A } = makeAsm();
  const R = 0.52, TW = 0.28, W = 2.38;
  const FX = 3.25, R1 = -1.0, R2 = -2.35;

  // ---------------- 车身外壳 ----------------
  A[SHELL].userData.dir = V3(0, 2.4, 0);
  const cab = ex(grp(A[SHELL]), 0.9, 0.2, 0);
  cab.add(extrudeProfile([[2.35, 1.2], [4.18, 1.2], [4.22, 2.1], [4.1, 2.95], [3.9, 3.2], [2.45, 3.2], [2.35, 3.05]], W, M.paint, 0.05));
  const ws = segFrame(4.22, 2.14, 4.1, 2.93, 0.056);
  cab.add(ws);
  place(ws, box(0.012, ws.userData.len, W * 0.88, std(0x5aa3f0, 0.05, 0.9, { transparent: true, opacity: 0.5 })));
  place(ws, box(0.008, ws.userData.len + 0.05, W * 0.92, M.darker), -0.006, 0, 0);
  place(ws, box(0.016, ws.userData.len, 0.04, M.darker), 0.004, 0, 0);
  for (const s of [-1, 1]) {
    const zz = s * (W / 2 + 0.004);
    place(cab, flatShape([[3.17, 2.12], [4.11, 2.12], [4.0, 2.88], [3.17, 2.88]], M.darker), 0, 0, zz - s * 0.001);
    place(cab, flatShape([[3.2, 2.15], [4.07, 2.15], [3.97, 2.85], [3.2, 2.85]], M.glass), 0, 0, zz + s * 0.002);
    place(cab, box(0.008, 1.75, 0.006, M.darker), 3.12, 2.08, zz);
    place(cab, box(1.82, 0.14, 0.006, M.stripe), 3.27, 1.6, zz);
    place(cab, box(1.82, 0.04, 0.006, M.blue), 3.27, 1.48, zz);
    place(cab, box(0.14, 0.03, 0.03, M.chrome, 0.01), 3.3, 1.95, zz + s * 0.012);
    for (const y of [1.0, 0.72]) place(cab, box(0.36, 0.04, 0.22, M.steel), 3.78, y, s * (W / 2 - 0.08));
    // 大方镜 + 小方镜下视镜
    mirror(cab, M, V3(4.0, 2.5, s * 1.18), V3(4.12, 2.45, s * 1.44), [0.06, 0.48, 0.2]);
    cab.add(rod(V3(4.05, 2.0, s * 1.18), V3(4.12, 2.25, s * 1.44), 0.012, M.chrome));
    mirror(cab, M, V3(4.15, 3.05, s * 0.95), V3(4.34, 3.0, s * 1.02), [0.05, 0.16, 0.18]);
    place(cab, fender(R + 0.1, 0.05, TW + 0.14, 0.1, PI - 0.1, M.dark), FX, R, s * 1.07);
  }
  const grille = grp(cab, 4.275, 1.78, 0);
  place(grille, box(0.03, 0.5, 1.6, M.darker, 0.02));
  for (let i = 0; i < 6; i++) place(grille, box(0.02, 0.03, 1.56, M.chrome), 0.02, -0.2 + i * 0.08, 0);
  place(grille, box(0.025, 0.1, 0.3, M.chrome, 0.02), 0.03, 0.33, 0);
  place(cab, box(0.3, 0.42, 2.46, M.dark, 0.05), 4.33, 1.02, 0);
  place(cab, plate('苏E·YG508', M, '#f5c518', '#111'), 4.49, 0.95, 0, 0, PI / 2);
  place(cab, box(0.5, 0.06, W * 0.98, M.paint, 0.03), 3.7, 3.26, 0); // 顶部导流
  // 侧防护栏 + 后防护
  for (const s of [-1, 1]) {
    for (const y of [0.62, 0.88]) place(A[SHELL], box(2.6, 0.07, 0.04, M.white, 0.01), 1.25, y, s * 1.2);
    for (const x of [0.1, 1.25, 2.4]) place(A[SHELL], box(0.05, 0.36, 0.05, M.steel), x, 0.76, s * 1.18);
    place(A[SHELL], box(1.95, 0.06, 0.62, M.dark, 0.02), (R1 + R2) / 2, 1.18, s * 0.95);
    place(A[SHELL], box(0.02, 0.36, 0.56, M.rubber), R2 - 0.62, 0.62, s * 0.95);
  }
  place(A[SHELL], box(0.1, 0.16, 2.1, M.steel, 0.03), -4.4, 0.52, 0);
  place(A[SHELL], plate('苏E·YG508', M, '#f5c518', '#111'), -4.46, 0.75, 0, 0, -PI / 2);

  // ---------------- 动力与油液三滤 ----------------
  A[POWER].userData.dir = V3(1.85, 0.7, 0);
  const eng = grp(A[POWER], 3.3, 1.5, 0);
  engineBlock(eng, M, 1.55, { cover: 0x1e8a5a });
  radiator(A[POWER], M, 4.05, 1.7, 0.75, 1.0);
  const fil = grp(A[POWER]);
  ex(place(fil, filterCan(M, 0.07, 0.22, M.filterOrange), 3.0, 1.25, 0.52), 0, -0.1, 0.8);
  ex(place(fil, filterCan(M, 0.06, 0.2, M.filterOrange), 3.25, 1.25, 0.52), 0, 0.15, 0.85);
  ex(place(fil, filterCan(M, 0.065, 0.24, M.filterWhite, M.filterBlue), 2.75, 1.4, 0.55), 0, 0.3, 0.9);
  const sep = ex(grp(fil, 2.55, 1.35, 0.6), 0, 0.15, 0.95);
  place(sep, cyl(0.07, 0.07, 0.08, M.filterBlue), 0, 0.1, 0);
  place(sep, cyl(0.065, 0.05, 0.16, std(0xd6ecff, 0.05, 0.2, { transparent: true, opacity: 0.55 })), 0, -0.02, 0);
  const af = ex(grp(A[POWER], 2.08, 1.95, 1.08), -0.3, 0.6, 0.6); // 空滤总成
  place(af, cyl(0.17, 0.17, 0.7, M.darker));
  for (let i = 0; i < 4; i++) place(af, cyl(0.175, 0.175, 0.02, M.dark), 0, -0.25 + i * 0.16, 0);
  place(af, cyl(0.12, 0.17, 0.1, M.dark), 0, 0.4, 0);
  A[POWER].add(tube([[2.08, 1.55, 1.08], [2.3, 1.35, 0.9], [2.8, 1.5, 0.5]], 0.07, M.hose));
  const ft = grp(A[POWER], 1.3, 0.85, -0.95); // 燃油箱
  place(ft, cylX(0.28, 1.0, M.steel));
  for (const d of [-0.32, 0.32]) place(ft, cylX(0.288, 0.04, M.darker), d, 0, 0);
  place(ft, cyl(0.05, 0.05, 0.06, M.darker), 0.3, 0.3, 0);
  const urea = grp(A[POWER], 0.45, 0.8, -0.98); // 尿素箱
  place(urea, box(0.4, 0.45, 0.3, M.white, 0.04));
  place(urea, cyl(0.05, 0.05, 0.05, M.blue), 0, 0.25, 0);
  A[POWER].add(tube([[2.9, 1.3, -0.45], [2.4, 0.95, -0.75], [1.2, 0.9, 0.85]], 0.05, M.steel));
  place(A[POWER], cylX(0.17, 0.7, M.steel), 0.8, 0.85, 0.86); // 消声器

  // ---------------- 四轮与轮胎 ----------------
  for (const s of [-1, 1]) {
    ex(place(A[WHEELS], wheel(R, TW, M, { heavy: true, lugs: 10, spokes: 10 }), FX, R, s * 1.07), 0, 0, s * 1.3);
    for (const x of [R1, R2]) {
      const dual = ex(grp(A[WHEELS], x, R, s * 0.95), 0, 0, s * 1.35);
      place(dual, wheel(R, TW, M, { heavy: true, lugs: 10, spokes: 10 }), 0, 0, -s * 0.148);
      place(dual, wheel(R, TW, M, { heavy: true, lugs: 10, spokes: 10 }), 0, 0, s * 0.148);
    }
  }

  // ---------------- 离合/传动底盘 ----------------
  const C = A[CHASSIS];
  for (const s of [-1, 1]) {
    place(C, box(8.75, 0.26, 0.08, M.frame), -0.18, 0.98, s * 0.45);
    leafSpring(C, M, FX, 0.8, s * 0.45, 1.3, 7);
    leafSpring(C, M, (R1 + R2) / 2, 0.82, s * 0.45, 1.6, 8);
    for (const x of [FX, R1, R2]) {
      place(C, cylZ(0.28, 0.16, M.engine), x, R, s * 0.72);
      place(C, cyl(0.07, 0.07, 0.2, M.darker), x + 0.25, R + 0.15, s * 0.6, 0, 0, PI / 2); // 刹车分泵
    }
    place(C, cylX(0.13, 0.75, M.steel), -3.3, 0.78, s * 0.68); // 储气筒
  }
  for (const x of [3.9, 2.6, 1.3, 0.0, -1.7, -3.0, -4.2]) place(C, box(0.08, 0.2, 0.9, M.frame), x, 0.96, 0);
  place(C, box(0.14, 0.14, 1.7, M.frame), FX, 0.45, 0);
  C.add(rod(V3(FX - 0.25, 0.45, -0.8), V3(FX - 0.25, 0.45, 0.8), 0.025, M.steel));
  const steer = grp(C, 3.95, 1.0, -0.55);
  place(steer, box(0.22, 0.2, 0.18, M.engine2, 0.03));
  place(steer, cylX(0.07, 0.16, M.steel), -0.18, 0.05, 0); // 方向机助力泵
  C.add(rod(V3(3.95, 0.9, -0.55), V3(FX + 0.1, 0.55, -0.85), 0.025, M.steel));
  for (const x of [R1, R2]) {
    place(C, cylZ(0.1, 1.9, M.frame), x, R, 0);
    place(C, sphere(0.25, M.engine), x, R, 0);
    place(C, cylX(0.16, 0.2, M.engine2), x + 0.2, R, 0);
  }
  const bell = new THREE.CylinderGeometry(0.28, 0.36, 0.25, 28);
  bell.rotateZ(PI / 2);
  place(C, new THREE.Mesh(bell, M.engine2), 2.72, 1.28, 0);
  const clutch = ex(grp(C, 2.8, 1.3, 0), 0, 0.9, 1.2);
  place(clutch, cylX(0.25, 0.03, M.copper));
  place(clutch, cylX(0.27, 0.06, M.steel), -0.06, 0, 0);
  for (let i = 0; i < 8; i++) place(clutch, box(0.03, 0.14, 0.04, M.chrome), 0.02, Math.cos((i / 8) * PI * 2) * 0.14, Math.sin((i / 8) * PI * 2) * 0.14);
  const gb = ex(grp(C, 2.2, 1.22, 0), 0, 0.5, 0);
  place(gb, box(0.75, 0.42, 0.42, M.engine2, 0.05));
  for (let i = 0; i < 5; i++) place(gb, box(0.025, 0.43, 0.43, M.engine), -0.3 + i * 0.15, 0, 0);
  place(gb, cyl(0.05, 0.06, 0.3, M.darker), 0.15, 0.32, 0);
  C.add(rod(V3(1.8, 1.12, 0), V3(-0.1, 0.8, 0), 0.055, M.steel));
  C.add(rod(V3(-0.1, 0.8, 0), V3(R1 + 0.25, R + 0.05, 0), 0.055, M.steel));
  C.add(rod(V3(R1 - 0.25, R + 0.05, 0), V3(R2 + 0.25, R + 0.05, 0), 0.05, M.steel));
  place(C, box(0.12, 0.12, 0.3, M.dark), -0.1, 0.82, 0); // 传动轴中间支架
  for (const x of [1.78, R1 + 0.27, R1 - 0.27, R2 + 0.27]) place(C, sphere(0.07, M.engine), x, x > 1 ? 1.12 : R + 0.05, 0);

  // ---------------- 灯具与雨刮 ----------------
  const L = A[LAMPS];
  const fwd = (o) => ex(o, 2.9, 1.0, 0);
  for (const s of [-1, 1]) {
    fwd(place(L, box(0.05, 0.16, 0.36, M.lightW, 0.03), 4.49, 1.08, s * 0.82));
    fwd(place(L, box(0.05, 0.12, 0.14, M.lightA, 0.02), 4.49, 1.08, s * 1.1));
    fwd(place(L, cylX(0.06, 0.03, M.lightW), 4.49, 0.9, s * 0.62));
    const tl = ex(grp(L, -4.46, 0.68, s * 0.85), -1.0, 0.4, 0);
    place(tl, box(0.04, 0.14, 0.42, M.dark, 0.01));
    place(tl, box(0.03, 0.1, 0.14, M.lightR, 0.01), -0.02, 0, -s * 0.12);
    place(tl, box(0.03, 0.1, 0.12, M.lightA, 0.01), -0.02, 0, s * 0.03);
    place(tl, box(0.03, 0.1, 0.08, M.lightW, 0.01), -0.02, 0, s * 0.15);
    for (const x of [-3.2, -1.7, 0.2, 1.6]) ex(place(L, box(0.08, 0.05, 0.02, M.lightA, 0.01), x, 1.05, s * 1.24), 0, 0.6, s * 0.4);
    const wl = ex(grp(L, -3.95, 3.12, s * 0.75), -0.6, 1.2, 0); // 后作业灯
    wl.add(rod(V3(0, -0.12, 0), V3(0, 0.22, 0), 0.02, M.steel));
    place(wl, box(0.06, 0.14, 0.2, M.lightW, 0.02), -0.03, 0.28, 0);
  }
  const roof = ex(grp(L, 3.4, 3.38, 0), 0.9, 2.95, 0);
  place(roof, box(0.28, 0.13, 1.5, M.lightA, 0.05));
  place(roof, box(0.3, 0.04, 1.55, M.darker, 0.01), 0, -0.08, 0);
  for (const z of [-0.95, 0.95]) ex(place(L, box(0.06, 0.05, 0.12, M.lightA, 0.01), 3.85, 3.24, z), 0.9, 2.85, 0);
  const wf = ex(segFrame(4.22, 2.14, 4.1, 2.93, 0.075), 0.9 + 0.5, 2.6, 0);
  L.add(wf);
  windshieldWipers(wf, M, W);
  fwd(place(L, cyl(0.07, 0.018, 0.15, M.chrome, 20), 4.3, 0.75, -0.55, 0, 0, -PI / 2)); // 转向喇叭

  // ---------------- 电气/作业总成（罐体、高压泵、管路、喷杆） ----------------
  const E = A[WORK];
  E.userData.dir = V3(-0.9, 1.15, 0);
  const tank = grp(E);
  const TX0 = -3.45, TX1 = 1.9, TY = 2.2, RY = 0.9, RZ = 1.0;
  const tg = new THREE.CylinderGeometry(1, 1, TX1 - TX0, 64, 1, true);
  tg.rotateZ(PI / 2);
  tg.scale(1, RY, RZ);
  place(tank, new THREE.Mesh(tg, tankMat), (TX0 + TX1) / 2, TY, 0);
  for (const [x, sgn] of [[TX0, -1], [TX1, 1]]) {
    const cap = new THREE.SphereGeometry(1, 48, 24, 0, PI * 2, 0, PI / 2);
    cap.rotateZ(-PI / 2 * sgn);
    cap.scale(0.35, RY, RZ);
    place(tank, new THREE.Mesh(cap, tankMat), x, TY, 0);
  }
  for (const x of [-2.9, -1.6, -0.3, 1.0]) {
    const band = new THREE.TorusGeometry(1.0, 0.025, 8, 64);
    band.rotateY(PI / 2);
    band.scale(1, RY + 0.01, RZ + 0.01);
    place(tank, new THREE.Mesh(band, M.dark), x, TY, 0);
    place(tank, box(0.18, 0.2, 1.1, M.dark), x, 1.2, 0); // 鞍座
  }
  const decal = std(0xffffff, 0.5, 0.1, { map: sideDecal('高压清洗车', '苏EYG508 · 环卫作业'), transparent: true });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.56), decal);
    place(tank, p, -0.8, TY + 0.02, s * (RZ + 0.03), 0, s > 0 ? 0 : PI);
  }
  // 顶部人孔 + 走台 + 护栏
  for (const x of [-1.9, 0.5]) {
    place(tank, cyl(0.26, 0.28, 0.16, M.steel), x, TY + RY + 0.04, 0);
    place(tank, cyl(0.28, 0.28, 0.04, M.dark), x, TY + RY + 0.13, 0);
    place(tank, torus(0.12, 0.015, M.red, 24), x, TY + RY + 0.2, 0, PI / 2);
  }
  place(tank, box(4.6, 0.03, 0.5, M.darker), -0.7, TY + RY + 0.08, 0.62);
  for (let x = -2.9; x <= 1.5; x += 0.55) tank.add(rod(V3(x, TY + RY - 0.05, 0.82), V3(x, TY + RY + 0.45, 0.82), 0.015, M.yellow));
  tank.add(rod(V3(-2.95, TY + RY + 0.45, 0.82), V3(1.55, TY + RY + 0.45, 0.82), 0.02, M.yellow));
  tank.add(rod(V3(-2.95, TY + RY + 0.25, 0.82), V3(1.55, TY + RY + 0.25, 0.82), 0.014, M.yellow));
  // 爬梯
  for (const z of [-0.95, -0.6]) tank.add(rod(V3(-3.95, 1.2, z), V3(-3.75, TY + RY + 0.3, z), 0.02, M.steel));
  for (let i = 0; i < 8; i++) {
    const t = i / 7, x = -3.95 + 0.2 * t, y = 1.25 + (TY + RY + 0.1 - 1.25) * t;
    tank.add(rod(V3(x, y, -0.95), V3(x, y, -0.6), 0.014, M.steel));
  }
  ex(tank, 0, 0.6, 0);

  // 后部高压水泵 + 卷管器
  const pump = ex(grp(E, -4.0, 1.28, 0.25), -1.3, -0.2, 0.5);
  place(pump, box(0.5, 0.32, 0.4, pumpBlue, 0.04));
  for (let i = 0; i < 3; i++) place(pump, cylZ(0.055, 0.3, M.chrome), -0.12 + i * 0.12, 0.04, 0.32);
  place(pump, box(0.42, 0.12, 0.12, M.steel, 0.02), 0, 0.04, 0.5);
  place(pump, cyl(0.06, 0.06, 0.18, M.red), 0.15, 0.25, -0.05); // 调压阀
  place(pump, torus(0.07, 0.014, M.red, 20), 0.15, 0.35, -0.05, PI / 2);
  const reel = ex(grp(E, -4.12, 1.92, 0.05), -1.3, 0.3, 0);
  place(reel, cylZ(0.18, 1.0, M.steel));
  for (const z of [-0.5, 0.5]) place(reel, cylZ(0.38, 0.03, pumpBlue, 40), 0, 0, z);
  for (let i = 0; i < 9; i++) place(reel, torus(0.26, 0.04, std(0xffb020, 0.6, 0.1), 32), 0, 0, -0.4 + i * 0.1);
  place(reel, box(0.08, 0.7, 0.08, M.dark), 0.0, -0.38, 0.52);
  place(reel, box(0.08, 0.7, 0.08, M.dark), 0.0, -0.38, -0.52);
  // 管路、阀门
  E.add(tube([[-2.9, 1.35, 0.35], [-3.3, 1.08, 0.45], [-3.8, 1.2, 0.45]], 0.055, M.hose));
  E.add(tube([[-4.1, 1.45, 0.4], [-4.3, 1.7, 0.5], [-4.2, 1.9, 0.5]], 0.04, M.hose));
  E.add(tube([[-4.2, 1.15, 0.25], [-4.35, 0.9, 0.2], [-4.4, 0.7, 0.0]], 0.045, M.steel));
  E.add(tube([[-3.9, 1.12, 0.55], [-2.0, 1.02, 0.62], [0.5, 1.02, 0.62], [2.6, 1.0, 0.6], [3.6, 0.92, 0.62], [4.42, 0.62, 0.4]], 0.04, M.steel, 96));
  for (const [x, y, z] of [[-3.3, 1.1, 0.45], [1.0, 1.02, 0.62]]) {
    place(E, cyl(0.06, 0.06, 0.16, M.steel), x, y + 0.06, z);
    place(E, torus(0.08, 0.016, M.red, 20), x, y + 0.17, z, PI / 2);
  }
  // 后喷杆 + 前鸭嘴喷头
  const rbar = ex(grp(E, -4.48, 0.62, 0), -1.0, -0.2, 0);
  place(rbar, cylZ(0.045, 2.3, M.steel));
  for (let i = 0; i < 11; i++) place(rbar, cyl(0.025, 0.012, 0.09, M.chrome, 10), -0.03, -0.06, -1.05 + i * 0.21, 0, 0, -0.5);
  const fbar = ex(grp(E, 4.5, 0.6, 0), 2.6, -0.1, 0);
  place(fbar, cylZ(0.045, 2.1, M.steel));
  for (let i = 0; i < 7; i++) {
    const nz = cyl(0.05, 0.02, 0.12, M.chrome, 4);
    nz.scale.set(1.0, 1, 0.35);
    place(fbar, nz, 0.06, -0.04, -0.9 + i * 0.3, 0, 0, -1.1);
  }
  // 取力器 + 高压泵传动轴
  E.add(rod(V3(2.05, 1.0, 0.24), V3(-3.75, 1.2, 0.24), 0.035, M.chrome));
  place(E, box(0.22, 0.18, 0.18, pumpBlue, 0.03), 2.15, 1.05, 0.26);
  // 抽水发动机（常州 178）
  const aux = ex(grp(E, 1.3, 0.82, 0.9), 0.2, 0.2, 1.1);
  place(aux, box(0.45, 0.4, 0.36, std(0xd23b2b, 0.4, 0.4), 0.04));
  for (let i = 0; i < 6; i++) place(aux, box(0.47, 0.015, 0.2, M.dark), 0, -0.05 + i * 0.04, 0.05);
  place(aux, box(0.3, 0.14, 0.3, M.red, 0.04), 0, 0.28, 0);
  place(aux, cylZ(0.1, 0.1, M.steel), -0.25, -0.05, 0);
  // 电瓶、GPS、线束
  const bat = ex(grp(E, -0.2, 0.82, -1.0), 0, 0.3, -1.0);
  place(bat, box(0.55, 0.3, 0.32, M.darker, 0.03));
  place(bat, box(0.56, 0.03, 0.33, M.blue), 0, 0.15, 0);
  for (const z of [-0.08, 0.08]) place(bat, cyl(0.025, 0.025, 0.05, z > 0 ? M.red : M.darker), 0.15, 0.17, z);
  ex(place(E, cyl(0.08, 0.1, 0.04, M.darker), 2.7, 3.24, -0.6), 0.9, 2.7, 0); // GPS 定位仪
  E.add(tube([[3.9, 1.1, -0.4], [2.5, 1.12, -0.38], [0.0, 1.12, -0.38], [-4.2, 1.12, -0.38]], 0.014, M.wire));

  return finalize(root, A, {
    anchors: { [WHEELS]: A[WHEELS].children[0], [CHASSIS]: gb, [WORK]: pump, [LAMPS]: roof, [POWER]: eng },
    labelOff: { [SHELL]: [10, -70], [POWER]: [90, -30], [WHEELS]: [60, 80], [CHASSIS]: [-120, 110], [LAMPS]: [120, -50], [WORK]: [-150, -60] },
  });
}

// =====================================================================
// 3. 粉07 扫路车（非机动车，参考实拍图：灰蓝车身 + 白色侧板 + 黄色饰条）
// =====================================================================
function sweeperPanel() {
  return canvasTexture(1024, 800, (g, w, h) => {
    g.fillStyle = '#f4f6f8';
    g.fillRect(0, 0, w, h);
    // 两道横向压纹
    g.fillStyle = '#dfe4ea';
    for (const y of [90, 130, 620, 660]) g.fillRect(40, y, w - 80, 10);
    // 黄蓝斜向色带（参考实拍）
    g.fillStyle = '#e3a51e';
    g.beginPath();
    g.moveTo(0, 420); g.lineTo(w, 560); g.lineTo(w, 590); g.lineTo(0, 470); g.closePath(); g.fill();
    g.fillStyle = '#1f3f9a';
    g.beginPath();
    g.moveTo(0, 500); g.lineTo(w, 600); g.lineTo(w, 640); g.lineTo(0, 560); g.closePath(); g.fill();
    g.fillStyle = '#1f3f9a';
    g.font = 'bold 96px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    g.fillText('扫路车 · 粉07', 380, 310);
    g.font = 'bold 54px "Noto Sans CJK SC",sans-serif';
    g.fillStyle = '#334';
    g.fillText('CD-JX-00009', 600, 740);
    // 铰链
    g.fillStyle = '#2a2f38';
    for (const x of [80, 380, 680, 930]) g.fillRect(x, 20, 40, 50);
  });
}

function arrowTexture() {
  return canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = '#1a1208';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffb11a';
    for (let x = 30; x < w - 20; x += 26)
      for (let y = 18; y < h - 10; y += 22) {
        const ax = (x - 30) / (w - 60), ay = Math.abs(y - h / 2) / (h / 2);
        if (ay < 0.95 - ax * 0.55 && ay > 0.45 - ax * 0.9) {
          g.beginPath();
          g.arc(x, y, 8, 0, PI * 2);
          g.fill();
        }
      }
  });
}

export function buildSweeper() {
  const M = baseMaterials({ paint: 0x4c586c, paint2: 0xf2f4f6, rim: 0xb9c1cb });
  const yellow = std(0xe3a51e, 0.4, 0.3);
  const { root, A } = makeAsm();
  const R = 0.27, TW = 0.17, W = 1.36;
  const FX = 1.05, RX = -0.95;

  // ---------------- 车身外壳 ----------------
  A[SHELL].userData.dir = V3(0, 2.0, 0);
  const cab = ex(grp(A[SHELL]), 0.45, 0.15, 0);
  place(cab, box(0.92, 0.27, W, M.paint, 0.05), 1.22, 0.71, 0);
  for (const [x, z] of [[1.66, 1], [1.66, -1], [0.8, 1], [0.8, -1]]) place(cab, box(0.05, 1.05, 0.05, M.darker, 0.015), x, 1.36, z * (W / 2 - 0.02));
  place(cab, box(0.04, 1.02, 0.04, M.darker, 0.01), 1.2, 1.36, W / 2 - 0.02);
  place(cab, box(0.04, 1.02, 0.04, M.darker, 0.01), 1.2, 1.36, -(W / 2 - 0.02));
  for (const s of [-1, 1]) {
    place(cab, box(0.38, 0.96, 0.01, M.glass), 1.0, 1.36, s * (W / 2 - 0.01));
    place(cab, box(0.42, 0.96, 0.01, M.glass), 1.43, 1.36, s * (W / 2 - 0.01));
    place(cab, box(0.88, 0.04, 0.02, M.darker), 1.23, 1.07, s * (W / 2 - 0.005));
    place(cab, box(0.03, 0.12, 0.03, M.darker), 1.25, 1.12, s * (W / 2 + 0.01));
    mirror(cab, M, V3(1.67, 1.45, s * 0.66), V3(1.8, 1.5, s * 0.86), [0.035, 0.22, 0.13]);
    place(cab, fender(R + 0.05, 0.03, TW + 0.08, 0.05, PI - 0.05, M.darker), FX, R, s * 0.6);
  }
  place(cab, box(0.01, 0.98, W - 0.08, M.glass), 1.69, 1.37, 0, 0, 0, 0.04);
  place(cab, box(1.0, 0.08, W + 0.04, M.paint2, 0.03), 1.23, 1.9, 0);
  place(cab, box(0.08, 0.06, W - 0.04, M.darker), 1.7, 0.86, 0);
  // 驾驶室内饰：座椅、方向盘、仪表台
  place(cab, box(0.3, 0.08, 0.4, M.darker, 0.03), 1.05, 0.98, 0);
  place(cab, box(0.08, 0.42, 0.4, M.darker, 0.03), 0.9, 1.2, 0);
  place(cab, box(0.16, 0.16, W - 0.12, M.dark, 0.03), 1.58, 0.94, 0);
  place(cab, torus(0.13, 0.015, M.darker, 28), 1.42, 1.18, 0, 0, PI / 2 - 0.5);
  cab.add(rod(V3(1.42, 1.18, 0), V3(1.55, 0.98, 0), 0.015, M.darker));

  const body = ex(grp(A[SHELL]), -0.25, 0.2, 0);
  place(body, box(2.33, 1.5, W, M.paint, 0.06), -0.385, 1.31, 0);
  const panel = std(0xffffff, 0.45, 0.15, { map: sweeperPanel() });
  for (const s of [-1, 1]) {
    const zz = s * (W / 2 + 0.006);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 1.1), panel);
    place(body, p, -0.08, 1.3, zz, 0, s > 0 ? 0 : PI);
    place(body, box(1.55, 0.08, 0.016, yellow), -0.1, 1.92, zz);
    place(body, box(0.09, 1.25, 0.016, yellow), -0.84, 1.32, zz);
    place(body, box(1.5, 0.1, 0.012, M.paint2), -0.1, 0.66, zz);
    for (let i = 0; i < 6; i++) place(body, box(0.38, 0.08, 0.025, M.dark, 0.015), -1.2, 0.95 + i * 0.16, zz);
    place(body, box(0.05, 0.16, 0.02, M.steel, 0.01), 0.55, 1.1, zz + s * 0.01); // 门锁
    place(body, fender(R + 0.05, 0.03, TW + 0.08, 0.05, PI - 0.05, M.darker), RX, R, s * 0.6);
  }
  place(body, box(0.012, 1.0, 1.1, M.paint2), -1.558, 1.15, 0); // 后门
  body.add(rod(V3(-1.58, 0.75, -0.45), V3(-1.58, 0.75, 0.45), 0.018, M.chrome));
  for (const z of [-0.2, 0.2]) body.add(rod(V3(-1.58, 0.75, z), V3(-1.58, 1.35, z * 0.4), 0.012, M.darker));
  const pl = plate('粉07', M, '#ffffff', '#c2185b');
  pl.scale.set(0.6, 0.8, 1);
  place(body, pl, -1.57, 0.62, 0, 0, -PI / 2);

  // ---------------- 动力（电驱 + 液压油/滤芯） ----------------
  A[POWER].userData.dir = V3(0, 0.15, 0);
  const motor = ex(grp(A[POWER], RX + 0.1, 0.32, 0.16), 0.0, 0.35, 0.75);
  place(motor, cylZ(0.11, 0.26, M.steel));
  for (let i = 0; i < 5; i++) place(motor, cylZ(0.115, 0.012, M.darker), 0, 0, -0.1 + i * 0.05);
  place(motor, box(0.18, 0.16, 0.12, M.engine2, 0.02), 0, 0, -0.18);
  const hyd = ex(grp(A[POWER], 0.55, 0.62, -0.3), 0.3, 0.5, -0.7);
  place(hyd, box(0.3, 0.22, 0.2, M.dark, 0.02));
  place(hyd, filterCan(M, 0.04, 0.12, M.filterOrange), 0.08, 0.17, 0.0);
  place(hyd, filterCan(M, 0.035, 0.1, M.filterBlue), -0.08, 0.16, 0.0);
  place(A[POWER], cylX(0.06, 0.18, M.engine2), 0.35, 0.6, -0.12).userData.ex = V3(0.3, 0.5, -0.4);

  // ---------------- 四轮与轮胎 ----------------
  for (const s of [-1, 1])
    for (const x of [FX, RX]) ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 4, spokes: 6 }), x, R, s * 0.6), 0, 0, s * 0.62);

  // ---------------- 离合/传动底盘 ----------------
  const C = A[CHASSIS];
  for (const s of [-1, 1]) {
    place(C, box(3.0, 0.1, 0.05, M.frame), 0.05, 0.42, s * 0.36);
    place(C, cylZ(0.12, 0.05, M.engine), FX, R, s * 0.45);
    place(C, cylZ(0.13, 0.08, M.engine), RX, R, s * 0.45);
  }
  for (const x of [1.45, 0.6, -0.3, -1.3]) place(C, box(0.05, 0.08, 0.72, M.frame), x, 0.42, 0);
  place(C, cylZ(0.04, 1.0, M.frame), FX, R, 0);
  place(C, cylZ(0.05, 1.0, M.frame), RX, R, 0);
  place(C, sphere(0.1, M.engine), RX, R, 0);
  C.add(rod(V3(FX + 0.12, R, -0.42), V3(FX + 0.12, R, 0.42), 0.012, M.steel));
  place(C, box(0.08, 0.06, 0.24, M.engine2), FX + 0.12, R + 0.04, 0);
  C.add(rod(V3(FX + 0.12, R + 0.04, 0), V3(1.42, 0.95, 0), 0.015, M.steel)); // 转向柱

  // ---------------- 灯具与雨刮 ----------------
  const L = A[LAMPS];
  const arrow = glow(0xffb11a, 1.6, { emissiveMap: arrowTexture(), map: arrowTexture() });
  for (const s of [-1, 1]) {
    ex(place(L, box(0.04, 0.1, 0.16, M.lightW, 0.02), 1.69, 0.74, s * 0.45), 1.0, 0.3, 0);
    ex(place(L, box(0.04, 0.07, 0.07, M.lightA, 0.015), 1.69, 0.74, s * 0.6), 1.0, 0.3, 0);
    const ab = ex(grp(L, -1.57, 1.9, s * 0.3), -0.7, 0.6, 0);
    place(ab, box(0.08, 0.2, 0.42, M.darker, 0.02));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.17), arrow);
    face.scale.x = s;
    place(ab, face, -0.042, 0, 0, 0, -PI / 2);
    ex(place(L, box(0.03, 0.24, 0.1, M.lightR, 0.015), -1.57, 1.15, s * 0.6), -0.7, 0.2, 0);
  }
  const beacon = ex(grp(L, 1.3, 1.98, 0), 0.45, 1.6, 0);
  place(beacon, cyl(0.08, 0.09, 0.04, M.darker));
  place(beacon, sphere(0.075, M.lightA, 20), 0, 0.05, 0);
  const wf = ex(segFrame(1.71, 0.9, 1.67, 1.84, 0.02), 0.9, 0.35, 0);
  L.add(wf);
  windshieldWipers(wf, M, W, 1);

  // ---------------- 电气/作业总成（扫刷、吸口、垃圾箱、电池） ----------------
  const E = A[WORK];
  E.userData.dir = V3(-0.1, 0.55, 0);
  const brushes = [];
  const bristleMat = std(0xe9b23a, 0.7, 0.05);
  for (const s of [-1, 1]) {
    const arm = ex(grp(E), 0.85, -0.0, s * 0.25);
    arm.add(rod(V3(1.25, 0.4, s * 0.3), V3(1.6, 0.2, s * 0.52), 0.02, M.dark));
    const br = grp(arm, 1.62, 0.07, s * 0.53);
    place(br, cyl(0.07, 0.07, 0.08, M.darker), 0, 0.08, 0);
    place(br, cyl(0.04, 0.04, 0.1, M.engine2), 0, 0.16, 0);
    const N = 56;
    const geo = new THREE.CylinderGeometry(0.005, 0.005, 0.22, 4);
    geo.translate(0, -0.11, 0);
    const inst = new THREE.InstancedMesh(geo, bristleMat, N);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < N; i++) {
      const a = (i / N) * PI * 2;
      e.set(0, a, 1.25 + (i % 3) * 0.05, 'YXZ');
      q.setFromEuler(e);
      mtx.compose(V3(Math.cos(a) * 0.05, 0.06, -Math.sin(a) * 0.05), q, V3(1, 1, 1));
      inst.setMatrixAt(i, mtx);
    }
    br.add(inst);
    br.userData.spin = -s * 4;
    brushes.push(br);
  }
  const roller = ex(grp(E, 0.1, 0.17, 0), 0, -0.05, 0);
  place(roller, cylZ(0.07, 0.95, M.darker));
  {
    const N = 120;
    const geo = new THREE.BoxGeometry(0.008, 0.1, 0.03);
    geo.translate(0, 0.1, 0);
    const inst = new THREE.InstancedMesh(geo, bristleMat, N);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < N; i++) {
      const a = (i / 12) * PI * 2 + Math.floor(i / 12) * 0.25;
      q.setFromAxisAngle(V3(0, 0, 1), a);
      mtx.compose(V3(0, 0, -0.44 + Math.floor(i / 12) * 0.098), q, V3(1, 1, 1));
      inst.setMatrixAt(i, mtx);
    }
    roller.add(inst);
  }
  roller.userData.spinZ = 5;
  brushes.push(roller);
  const hopper = ex(grp(E, -0.95, 1.22, 0), -0.25, 0.12, 0);
  place(hopper, box(1.05, 1.1, 1.12, std(0x3f6f58, 0.5, 0.4), 0.04));
  place(hopper, box(1.08, 0.05, 1.15, M.dark, 0.02), 0, 0.56, 0);
  for (let i = 0; i < 3; i++) place(hopper, box(1.06, 0.03, 1.13, M.dark), 0, -0.3 + i * 0.3, 0);
  const wt = ex(grp(E, 0.38, 1.58, 0), 0.5, 0.3, 0);
  place(wt, box(0.5, 0.6, 1.1, std(0x3aa0ff, 0.15, 0.2, { transparent: true, opacity: 0.6 }), 0.05));
  place(wt, cyl(0.05, 0.05, 0.06, M.darker), 0, 0.33, 0.3);
  const fan = ex(grp(E, 0.3, 0.95, 0.2), 0.3, 0.5, 0.4);
  place(fan, cylZ(0.2, 0.14, M.engine2));
  place(fan, cylZ(0.08, 0.2, M.darker));
  E.add(tube([[0.1, 0.26, -0.2], [0.05, 0.6, -0.25], [-0.3, 1.1, -0.2], [-0.5, 1.4, -0.1]], 0.07, M.hose));
  const bat = ex(grp(E, -0.75, 0.5, 0), -0.1, -0.15, -0.6);
  place(bat, box(0.95, 0.16, 0.66, M.blue, 0.03));
  for (let i = 0; i < 6; i++) place(bat, box(0.12, 0.02, 0.6, M.darker), -0.38 + i * 0.152, 0.09, 0);
  ex(place(E, box(0.2, 0.14, 0.1, M.darker, 0.02), 0.6, 0.6, 0.35), 0.3, 0.2, 0.5); // 控制器
  E.add(tube([[0.6, 0.6, 0.3], [0.0, 0.52, 0.3], [-0.5, 0.52, 0.2]], 0.012, M.wire));

  const res = finalize(root, A, {
    anchors: { [WHEELS]: A[WHEELS].children[1], [CHASSIS]: C.children[0], [WORK]: hopper, [LAMPS]: beacon, [POWER]: motor },
    labelOff: { [SHELL]: [0, -60], [POWER]: [80, 70], [WHEELS]: [80, 60], [CHASSIS]: [-150, 90], [LAMPS]: [120, -40], [WORK]: [-160, -50] },
  });
  res.spinners = brushes;
  return res;
}

// ---------------------------------------------------------------------
function finalize(root, A, opt) {
  for (const n of ASSEMBLIES) {
    const g = A[n];
    g.userData.anchor = opt.anchors?.[n] || g;
    g.userData.labelOff = opt.labelOff?.[n] || [80, -40];
    g.traverse((o) => {
      if (o.userData.ex) o.userData.base = o.position.clone();
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }
  return { root, A, spinners: [] };
}

export const BUILDERS = { dump: buildDump, washer: buildWasher, sweeper: buildSweeper };
