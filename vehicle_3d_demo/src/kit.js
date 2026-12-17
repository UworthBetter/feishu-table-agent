// 参数化建模工具：基础几何体、材质、车轮、文字贴图等
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const PI = Math.PI;
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------- 材质（带 rim 轮廓光注入） ----------
export const RIM = {
  color: { value: new THREE.Color(0x4fd8ff) },
  strength: { value: 0.55 },
};

export function applyRim(mat, hi, dim = { value: 1 }) {
  mat.userData.hi = hi;
  mat.userData.dim = dim;
  mat.userData.rimMul = { value: 1 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = RIM.color;
    sh.uniforms.uRimStrength = RIM.strength;
    sh.uniforms.uHi = hi;
    sh.uniforms.uRimMul = mat.userData.rimMul;
    sh.uniforms.uDim = dim;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uRimColor; uniform float uRimStrength; uniform vec3 uHi; uniform float uRimMul; uniform float uDim;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 vdir = normalize(vViewPosition);
          float fr = 1.0 - clamp(abs(dot(normal, vdir)), 0.0, 1.0);
          totalEmissiveRadiance += uRimColor * pow(fr, 2.6) * uRimStrength * uRimMul;
          totalEmissiveRadiance += uHi * (0.28 + 0.9 * pow(fr, 1.6));
        }`,
      )
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb *= uDim;\n#include <tonemapping_fragment>');
  };
  mat.customProgramCacheKey = () => 'rim-v2';
  return mat;
}

export function std(color, roughness = 0.5, metalness = 0.2, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

export function glow(color, intensity = 2.2, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.3,
    metalness: 0.0,
    ...extra,
  });
}

export function baseMaterials(p = {}) {
  return {
    paint: std(p.paint ?? 0x2f6fd6, 0.32, 0.45),
    paint2: std(p.paint2 ?? 0xe9eef5, 0.35, 0.3),
    stripe: std(p.stripe ?? 0x16b8c4, 0.4, 0.3),
    dark: std(0x1c2330, 0.6, 0.35),
    darker: std(0x0f141c, 0.75, 0.2),
    frame: std(0x252c38, 0.55, 0.6),
    steel: std(0x9aa6b4, 0.3, 0.85),
    chrome: std(0xdfe7ef, 0.12, 1.0),
    tire: std(0x16181d, 0.92, 0.0, { side: THREE.DoubleSide }),
    lug: std(0x202329, 0.85, 0.0),
    rim: std(p.rim ?? 0xc8d0da, 0.28, 0.85, { side: THREE.DoubleSide }),
    hub: std(0x4a5260, 0.4, 0.8),
    glass: std(0x76b8ff, 0.05, 0.9, { transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
    rubber: std(0x0c0d10, 0.95, 0.0),
    orange: std(0xff8a1e, 0.45, 0.25),
    yellow: std(0xf1b51c, 0.4, 0.25),
    red: std(0xd9302c, 0.45, 0.2),
    blue: std(0x2257c9, 0.4, 0.3),
    white: std(0xf2f5f8, 0.4, 0.15),
    copper: std(0xc77a3a, 0.35, 0.9),
    hose: std(0x262a31, 0.7, 0.1),
    wire: std(0xff7a1a, 0.5, 0.1),
    engine: std(0x3d4654, 0.45, 0.65),
    engine2: std(0x6b7787, 0.4, 0.7),
    filterOrange: std(0xff7b22, 0.35, 0.3),
    filterBlue: std(0x2a7de1, 0.35, 0.3),
    filterWhite: std(0xe9edf2, 0.35, 0.2),
    lightW: glow(0xdff3ff, 2.6),
    lightA: glow(0xffa31a, 2.4),
    lightR: glow(0xff2a2a, 2.2),
    lensW: std(0xcfe8ff, 0.05, 0.4, { transparent: true, opacity: 0.6 }),
  };
}

// ---------- 几何体便捷函数 ----------
export function place(parent, obj, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  obj.position.set(x, y, z);
  obj.rotation.set(rx, ry, rz);
  parent.add(obj);
  return obj;
}
export const box = (w, h, d, m, r = 0) =>
  new THREE.Mesh(r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d), m);
export const cyl = (rt, rb, h, m, seg = 28, open = false) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), m);
// 沿 X 轴 / Z 轴的圆柱
export const cylX = (r, len, m, seg = 28) => {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(PI / 2);
  return new THREE.Mesh(g, m);
};
export const cylZ = (r, len, m, seg = 28) => {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateX(PI / 2);
  return new THREE.Mesh(g, m);
};
export const sphere = (r, m, seg = 24) => new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), m);
export const torus = (R, r, m, seg = 40, arc = PI * 2) => new THREE.Mesh(new THREE.TorusGeometry(R, r, 10, seg, arc), m);

// 两点之间的圆柱（管、杆）
export function rod(a, b, r, m, seg = 14) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), m);
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize());
  return mesh;
}

// 光滑管路
export function tube(points, r, m, seg = 48) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : V3(...p))));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, 10, false), m);
}

// 位于 XY 平面线段 (ax,ay)-(bx,by) 上、沿 Z 展开宽度的局部坐标系：x = 外法线, y = 沿线段, z = 宽度
export function segFrame(ax, ay, bx, by, off = 0) {
  const g = new THREE.Group();
  const th = Math.atan2(by - ay, bx - ax);
  g.rotation.z = th - PI / 2;
  const nx = Math.sin(th),
    ny = -Math.cos(th);
  g.position.set((ax + bx) / 2 + nx * off, (ay + by) / 2 + ny * off, 0);
  g.userData.len = Math.hypot(bx - ax, by - ay);
  return g;
}

// 侧面轮廓拉伸（驾驶室等），轮廓在 XY 平面，沿 Z 居中
export function extrudeProfile(points, width, m, bevel = 0.04) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = Math.max(0.01, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return new THREE.Mesh(g, m);
}

// 平面形状（侧窗等）
export function flatShape(points, m) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.Mesh(new THREE.ShapeGeometry(s), m);
}

// 圆弧挡泥板（轴向 Z）
export function fender(R, t, width, a0, a1, m) {
  const s = new THREE.Shape();
  s.absarc(0, 0, R, a0, a1, false);
  s.lineTo(Math.cos(a1) * (R - t), Math.sin(a1) * (R - t));
  s.absarc(0, 0, R - t, a1, a0, true);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 32 });
  g.translate(0, 0, -width / 2);
  return new THREE.Mesh(g, m);
}

// ---------- 车轮（轴向 Z） ----------
export function wheel(r, w, M, opt = {}) {
  const { lugs = 6, spokes = 8, heavy = false, rimMat = M.rim } = opt;
  const outer = new THREE.Group();
  const g = new THREE.Group(); // 轴向 Y 的构建坐标
  g.rotation.x = PI / 2;
  outer.add(g);

  const ri = r * 0.62,
    c = Math.min(r * 0.2, w * 0.38);
  const pts = [new THREE.Vector2(ri * 0.98, -w / 2)];
  pts.push(new THREE.Vector2(r - c, -w / 2));
  for (let i = 1; i <= 8; i++) {
    const a = -PI / 2 + (i / 8) * (PI / 2);
    pts.push(new THREE.Vector2(r - c + c * Math.cos(a), -w / 2 + c + c * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(r, w / 2 - c));
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * (PI / 2);
    pts.push(new THREE.Vector2(r - c + c * Math.cos(a), w / 2 - c + c * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(ri * 0.98, w / 2));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 56), M.tire));

  // 胎面花纹块：双排交错 + 倾角形成人字纹
  const N = heavy ? 30 : 26;
  const lugGeo = new THREE.BoxGeometry(r * 0.07, w * 0.36, ((2 * PI * r) / N) * 0.48);
  const inst = new THREE.InstancedMesh(lugGeo, M.lug, N * 2);
  const q = new THREE.Quaternion(),
    qa = new THREE.Quaternion(),
    qb = new THREE.Quaternion(),
    mtx = new THREE.Matrix4();
  let k = 0;
  for (let row = 0; row < 2; row++) {
    const y = (row ? 1 : -1) * w * 0.21;
    for (let i = 0; i < N; i++) {
      const a = ((i + row * 0.5) / N) * PI * 2;
      qa.setFromAxisAngle(V3(0, 1, 0), -a);
      qb.setFromAxisAngle(V3(1, 0, 0), row ? 0.45 : -0.45);
      q.copy(qa).multiply(qb);
      mtx.compose(V3(Math.cos(a) * (r - r * 0.012), y, Math.sin(a) * (r - r * 0.012)), q, V3(1, 1, 1));
      inst.setMatrixAt(k++, mtx);
    }
  }
  g.add(inst);
  // 胎侧装饰环
  for (const s of [-1, 1]) {
    const ring = torus(r * 0.82, r * 0.012, M.lug, 48);
    ring.rotation.x = PI / 2;
    ring.position.y = s * (w / 2 + 0.002);
    g.add(ring);
  }

  // 轮辋
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(ri, ri, w * 0.92, 40, 1, true), rimMat));
  for (const s of [-1, 1]) {
    const face = cyl(ri * 0.96, ri * 0.96, 0.02, rimMat, 40);
    face.position.y = s * w * 0.3;
    g.add(face);
    const lip = torus(ri, r * 0.025, M.chrome, 40);
    lip.rotation.x = PI / 2;
    lip.position.y = s * w * 0.46;
    g.add(lip);
    // 散热孔
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * PI * 2;
      const hole = cyl(r * 0.065, r * 0.065, 0.024, M.darker, 14);
      hole.position.set(Math.cos(a) * ri * 0.66, s * w * 0.3, Math.sin(a) * ri * 0.66);
      g.add(hole);
    }
    // 轮毂 + 螺母
    const hub = cyl(r * (heavy ? 0.24 : 0.2), r * (heavy ? 0.28 : 0.22), w * 0.12, M.hub, 24);
    hub.position.y = s * (w * 0.36);
    g.add(hub);
    const cap = cyl(r * 0.09, r * 0.13, w * 0.12, M.chrome, 20);
    cap.position.y = s * (w * 0.44);
    g.add(cap);
    for (let i = 0; i < lugs; i++) {
      const a = (i / lugs) * PI * 2;
      const nut = cyl(r * 0.028, r * 0.028, w * 0.08, M.chrome, 6);
      nut.position.set(Math.cos(a) * r * 0.16, s * (w * 0.42), Math.sin(a) * r * 0.16);
      g.add(nut);
    }
  }
  outer.userData.radius = r;
  return outer;
}

// ---------- 画布贴图 ----------
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function plateTexture(text, bg = '#1b4fd1', fg = '#ffffff') {
  return canvasTexture(256, 80, (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = fg;
    g.lineWidth = 4;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = fg;
    g.font = 'bold 46px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
  });
}

export function plate(text, M, bg, fg) {
  const m = std(0xffffff, 0.4, 0.2, { map: plateTexture(text, bg, fg) });
  return box(0.44, 0.14, 0.012, m);
}
