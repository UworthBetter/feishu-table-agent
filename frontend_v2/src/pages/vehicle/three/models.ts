import { bin, bedTrim, electricCab, trikeTrim } from './coachwork'
// 参数化 3D 车型库：复用 vehicle_3d_demo 三款精细车模并扩展电三轮、四轮八桶/巡逻、两轮车、乘用车四款
import * as THREE from 'three'
import { ASSEMBLIES, type AssemblyName } from './classify'
import {
  PI,
  V3,
  baseMaterials,
  box,
  canvasTexture,
  cyl,
  cylX,
  cylZ,
  extrudeProfile,
  fender,
  flatShape,
  glow,
  place,
  plate,
  rod,
  segFrame,
  sphere,
  std,
  torus,
  tube,
  wheel,
  type BaseMaterials,
} from './kit'

const [SHELL, POWER, WHEELS, CHASSIS, LAMPS, WORK] = ASSEMBLIES

export interface BuildModelOptions {
  code: string
  subtitle: string
  variant?: string
}

export interface BuiltVehicleModel {
  root: THREE.Group
  A: Record<AssemblyName, THREE.Group>
  spinners: THREE.Object3D[]
}

function makeAsm() {
  const root = new THREE.Group()
  const A = {} as Record<AssemblyName, THREE.Group>
  for (const n of ASSEMBLIES) {
    const g = new THREE.Group()
    g.name = n
    g.userData.assembly = n
    g.userData.dir = V3()
    root.add(g)
    A[n] = g
  }
  return { root, A }
}

const ex = <T extends THREE.Object3D>(obj: T, x: number, y: number, z: number): T => {
  obj.userData.ex = V3(x, y, z)
  return obj
}

const grp = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => place(parent, new THREE.Group(), x, y, z)

function mirror(
  parent: THREE.Object3D,
  M: BaseMaterials,
  a: THREE.Vector3,
  b: THREE.Vector3,
  size: [number, number, number] = [0.05, 0.3, 0.16],
) {
  parent = place(parent, new THREE.Group())
  parent.userData.shape = 'mirror'
  parent.add(rod(a, b, 0.014, M.chrome))
  const head = box(...size, M.dark, 0.02)

  head.position.copy(b)
  parent.add(head)
  const glass = box(0.006, size[1] * 0.88, size[2] * 0.86, M.chrome)

  glass.position.copy(b).add(V3(-size[0] / 2 - 0.004, 0, 0))
  parent.add(glass)
  return head
}

function leafSpring(
  parent: THREE.Object3D,
  M: BaseMaterials,
  x: number,
  y: number,
  z: number,
  len: number,
  n = 5,
) {
  const g = grp(parent, x, y, z)
  for (let i = 0; i < n; i++) place(g, box(len * (1 - i * 0.16), 0.022, 0.07, M.steel), 0, -i * 0.024, 0)
  place(g, box(0.06, 0.12 + n * 0.024, 0.09, M.frame), 0, -0.05, 0)
  return g
}

function engineBlock(parent: THREE.Object3D, M: BaseMaterials, s = 1, opt: { cover?: number } = {}) {
  const g = new THREE.Group()
  parent.add(g)
  place(g, box(0.62 * s, 0.42 * s, 0.5 * s, M.engine, 0.03 * s), 0, 0, 0)
  place(g, box(0.6 * s, 0.12 * s, 0.46 * s, M.engine2, 0.02 * s), 0, 0.27 * s, 0)
  const cover = box(0.56 * s, 0.08 * s, 0.32 * s, std(opt.cover ?? 0xb8392a, 0.35, 0.5), 0.03 * s)
  place(g, cover, 0, 0.37 * s, 0)
  for (let i = 0; i < 4; i++)
    place(g, box(0.02 * s, 0.03 * s, 0.3 * s, M.chrome), (-0.21 + i * 0.14) * s, 0.42 * s, 0)
  place(g, box(0.5 * s, 0.14 * s, 0.4 * s, M.dark, 0.02 * s), 0, -0.27 * s, 0)
  for (let i = 0; i < 4; i++) {
    const x = (-0.21 + i * 0.14) * s
    g.add(
      tube(
        [
          [x, 0.25 * s, 0.22 * s],
          [x, 0.3 * s, 0.32 * s],
          [x * 0.6, 0.38 * s, 0.36 * s],
        ],
        0.022 * s,
        M.engine2,
        12,
      ),
    )
    g.add(
      tube(
        [
          [x, 0.2 * s, -0.23 * s],
          [x, 0.18 * s, -0.3 * s],
          [x * 0.5, 0.12 * s, -0.33 * s],
        ],
        0.025 * s,
        M.copper,
        12,
      ),
    )
  }
  const fx = 0.33 * s
  const pul: [number, number, number, number][] = [
    [0.0, -0.12, 0.0, 0.1],
    [0.0, 0.14, 0.0, 0.07],
    [0.0, 0.08, 0.2, 0.06],
    [0.0, 0.1, -0.19, 0.055],
  ]
  for (const [, y, z, r] of pul) place(g, cylX(r * s, 0.04 * s, M.steel), fx, y * s, z * s)
  const belt = new THREE.CatmullRomCurve3(
    [
      [-0.12 - 0.1, 0],
      [0.08, 0.27],
      [0.14 + 0.07, 0],
      [0.1, -0.25],
    ].map(([y, z]) => V3(fx + 0.002, y * s, z * s)),
    true,
  )
  g.add(new THREE.Mesh(new THREE.TubeGeometry(belt, 48, 0.012 * s, 6, true), M.rubber))
  return g
}

function radiator(parent: THREE.Object3D, M: BaseMaterials, x: number, y: number, h: number, w: number) {
  const g = grp(parent, x, y, 0)
  place(g, box(0.07, h, w, M.dark, 0.01))
  for (let i = 0; i < 12; i++)
    place(g, box(0.075, 0.012, w * 0.92, M.steel), 0, -h / 2 + (i + 0.5) * (h / 12), 0)
  const fan = grp(g, -0.1, 0, 0)
  place(fan, cylX(0.05, 0.06, M.darker))
  for (let i = 0; i < 7; i++) {
    const b = box(0.012, h * 0.36, 0.08, M.darker)
    const a = (i / 7) * PI * 2
    b.position.set(0, Math.cos(a) * h * 0.2, Math.sin(a) * h * 0.2)
    b.rotation.set(a, 0, 0.35)
    fan.add(b)
  }
  return g
}

function filterCan(M: BaseMaterials, r: number, h: number, mat: THREE.Material, band: THREE.Material = M.dark) {
  const g = new THREE.Group()
  g.add(cyl(r, r, h, mat, 24))
  place(g, cyl(r * 1.04, r * 1.04, h * 0.12, band, 24), 0, h * 0.42, 0)
  for (let i = 0; i < 3; i++)
    place(g, torus(r * 1.0, r * 0.03, M.darker, 24), 0, -h * 0.25 + i * h * 0.15, 0, PI / 2)
  return g
}

function windshieldWipers(frame: THREE.Group, M: BaseMaterials, width: number, n = 2) {
  const len = (frame.userData.len as number) || 0.7
  for (let i = 0; i < n; i++) {
    const zz = n === 1 ? 0 : (-0.5 + i / (n - 1)) * width * 0.5
    const w = place(frame, new THREE.Group(), 0.02, -len / 2 + 0.06, zz, 0.9)
    place(w, box(0.015, len * 0.55, 0.018, M.darker), 0, len * 0.27, 0)
    place(w, box(0.03, 0.04, 0.04, M.darker), 0, 0, 0)
  }
}

function sideDecal(text: string, sub: string, color = '#14b3c2') {
  return canvasTexture(1024, 160, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    g.fillStyle = color
    g.fillRect(0, h * 0.7, w, h * 0.12)
    g.fillStyle = '#1b4fd1'
    g.fillRect(0, h * 0.86, w, h * 0.06)
    g.fillStyle = '#123a7a'
    g.font = 'bold 68px "Noto Sans CJK SC","Microsoft YaHei",sans-serif'
    g.textBaseline = 'middle'
    g.fillText(text, 30, h * 0.36)
    g.font = '34px "Noto Sans CJK SC",sans-serif'
    g.fillStyle = '#2a5d9c'
    g.fillText(sub, w - 30 - g.measureText(sub).width, h * 0.4)
  })
}

function sweeperPanel(code: string, subtitle: string) {
  return canvasTexture(1024, 800, (g, w, h) => {
    g.fillStyle = '#f4f6f8'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#dfe4ea'
    for (const y of [90, 130, 620, 660]) g.fillRect(40, y, w - 80, 10)
    g.fillStyle = '#e3a51e'
    g.beginPath()
    g.moveTo(0, 420)
    g.lineTo(w, 560)
    g.lineTo(w, 590)
    g.lineTo(0, 470)
    g.closePath()
    g.fill()
    g.fillStyle = '#1f3f9a'
    g.beginPath()
    g.moveTo(0, 500)
    g.lineTo(w, 600)
    g.lineTo(w, 640)
    g.lineTo(0, 560)
    g.closePath()
    g.fill()
    g.fillStyle = '#1f3f9a'
    g.font = 'bold 88px "Noto Sans CJK SC","Microsoft YaHei",sans-serif'
    g.fillText(`${subtitle || '扫路车'} · ${code}`, 120, 310)
    g.font = 'bold 50px "Noto Sans CJK SC",sans-serif'
    g.fillStyle = '#334'
    g.fillText('永联车队智管', 520, 740)
    g.fillStyle = '#2a2f38'
    for (const x of [80, 380, 680, 930]) g.fillRect(x, 20, 40, 50)
  })
}

function arrowTexture() {
  return canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = '#1a1208'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#ffb11a'
    for (let x = 30; x < w - 20; x += 26)
      for (let y = 18; y < h - 10; y += 22) {
        const ax = (x - 30) / (w - 60)
        const ay = Math.abs(y - h / 2) / (h / 2)
        if (ay < 0.95 - ax * 0.55 && ay > 0.45 - ax * 0.9) {
          g.beginPath()
          g.arc(x, y, 8, 0, PI * 2)
          g.fill()
        }
      }
  })
}

interface FinalizeOptions {
  anchors?: Partial<Record<AssemblyName, THREE.Object3D>>
  labelOff?: Partial<Record<AssemblyName, [number, number]>>
  spinners?: THREE.Object3D[]
}

function finalize(
  root: THREE.Group,
  A: Record<AssemblyName, THREE.Group>,
  opt: FinalizeOptions,
): BuiltVehicleModel {
  for (const n of ASSEMBLIES) {
    const g = A[n]
    g.userData.anchor = opt.anchors?.[n] || g
    g.userData.labelOff = opt.labelOff?.[n] || [80, -40]
    g.traverse((o) => {
      if (o.userData.ex) o.userData.base = o.position.clone()
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
  }
  return { root, A, spinners: opt.spinners ?? [] }
}

// =====================================================================
// 1. 货车 / 自卸车 / 工程作业车 / 装载机
// =====================================================================
export function buildDump(opts: BuildModelOptions): BuiltVehicleModel {
  const M = baseMaterials({ paint: 0x20548d, stripe: 0xf2f5f8 })
  const boxPaint = std(0x4d6382, 0.45, 0.55)
  const ribPaint = std(0x33445c, 0.45, 0.6)
  const { root, A } = makeAsm()
  const R = 0.36
  const TW = 0.2
  const W = 1.84
  const FX = 2.25
  const RX = -0.85

  A[SHELL].userData.dir = V3(0, 1.75, 0)
  const cab = ex(grp(A[SHELL]), 0.65, 0.35, 0)
  cab.add(
    extrudeProfile(
      [
        [1.22, 0.74],
        [2.78, 0.74],
        [2.82, 1.42],
        [2.55, 2.18],
        [2.42, 2.26],
        [1.34, 2.26],
        [1.22, 2.14],
      ],
      W,
      M.paint,
      0.05,
    ),
  )
  const ws = segFrame(2.82, 1.46, 2.56, 2.16, 0.056)
  cab.add(ws)
  place(ws, box(0.012, ws.userData.len as number, W * 0.86, M.glass))
  place(ws, box(0.008, (ws.userData.len as number) + 0.04, W * 0.9, M.darker), -0.006, 0, 0)
  for (const s of [-1, 1]) {
    const zz = s * (W / 2 + 0.004)
    place(
      cab,
      flatShape(
        [
          [1.88, 1.46],
          [2.7, 1.46],
          [2.5, 2.12],
          [1.88, 2.12],
        ],
        M.darker,
      ),
      0,
      0,
      zz - s * 0.001,
    )
    place(
      cab,
      flatShape(
        [
          [1.91, 1.49],
          [2.66, 1.49],
          [2.48, 2.09],
          [1.91, 2.09],
        ],
        M.glass,
      ),
      0,
      0,
      zz + s * 0.002,
    )
    place(
      cab,
      flatShape(
        [
          [1.36, 1.5],
          [1.78, 1.5],
          [1.78, 2.08],
          [1.36, 2.08],
        ],
        M.glass,
      ),
      0,
      0,
      zz + s * 0.002,
    )
    place(cab, box(0.008, 1.32, 0.006, M.darker), 1.84, 1.46, zz)
    place(cab, box(0.86, 0.008, 0.006, M.darker), 2.27, 0.82, zz)
    place(cab, box(0.12, 0.03, 0.03, M.chrome, 0.01), 1.98, 1.36, zz + s * 0.012)
    place(cab, box(1.6, 0.06, 0.006, M.stripe), 2.02, 1.18, zz)
    place(cab, box(0.3, 0.04, 0.2, M.dark), 2.1, 0.62, s * (W / 2 - 0.1))
    mirror(cab, M, V3(2.6, 1.72, s * 0.9), V3(2.72, 1.76, s * 1.13))
    cab.add(rod(V3(2.66, 1.32, s * 0.92), V3(2.72, 1.62, s * 1.13), 0.01, M.chrome))
  }
  place(cab, box(0.006, 0.4, 1.0, M.glass), 1.166, 1.86, 0)
  place(cab, box(0.22, 0.035, W * 0.94, M.dark, 0.012), 2.56, 2.28, 0, 0, 0, -0.25)
  const grille = grp(cab, 2.875, 1.1, 0)
  place(grille, box(0.03, 0.38, 1.12, M.darker, 0.01))
  for (let i = 0; i < 5; i++) place(grille, box(0.02, 0.022, 1.08, M.chrome), 0.018, -0.14 + i * 0.07, 0)
  place(grille, box(0.02, 0.08, 0.2, M.chrome, 0.01), 0.03, 0.26, 0)
  place(cab, box(0.2, 0.22, 1.94, M.dark, 0.04), 2.92, 0.64, 0)
  place(cab, plate(opts.code, M, '#f5c518', '#111'), 3.025, 0.62, 0, 0, PI / 2)
  for (const s of [-1, 1]) place(cab, fender(R + 0.07, 0.035, TW + 0.1, 0.2, PI - 0.2, M.dark), FX, R, s * 0.72)

  const cargo = ex(grp(A[SHELL]), -0.45, 0.3, 0)
  const cx = -0.825
  const CL = 3.85
  const CW = 1.96
  place(cargo, box(CL, 0.08, CW, boxPaint, 0.01), cx, 0.9, 0)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 14; i++)
      place(cargo, box(0.244, 0.047, 0.01, i % 2 ? M.white : M.red), -2.602 + i * 0.273, 0.93, s * 1.05)
    for (let i = 0; i < 6; i++) {
      const x = -2.53 + i * 0.672
      place(cargo, box(0.107, 0.118, 0.03, M.hub, 0.005), x, 1.044, s * 1.027)
      place(cargo, cylX(0.021, 0.153, M.rim), x, 1.019, s * 1.055)
    }
    place(cargo, box(CL, 0.55, 0.05, boxPaint, 0.01), cx, 1.215, s * (CW / 2))
    for (let x = -2.65; x <= 1.0; x += 0.405)
      place(cargo, box(0.06, 0.56, 0.05, ribPaint, 0.01), x, 1.215, s * (CW / 2 + 0.035))
    place(cargo, box(CL + 0.04, 0.07, 0.09, ribPaint, 0.015), cx, 1.5, s * (CW / 2 + 0.02))
    place(cargo, box(CL + 0.04, 0.07, 0.09, ribPaint, 0.015), cx, 0.93, s * (CW / 2 + 0.02))
    place(cargo, fender(R + 0.07, 0.03, 0.48, 0.12, PI - 0.12, M.dark), RX, R, s * 0.79)
    place(cargo, box(0.02, 0.32, 0.44, M.rubber), RX - 0.5, 0.42, s * 0.79)
    place(cargo, box(1.95, 0.05, 0.03, M.steel), 0.68, 0.52, s * 0.95)
    place(cargo, box(1.95, 0.05, 0.03, M.steel), 0.68, 0.68, s * 0.95)
  }
  place(cargo, box(0.06, 0.82, CW, boxPaint, 0.01), 1.09, 1.33, 0)
  for (let i = 0; i < 4; i++) place(cargo, box(0.05, 0.05, CW, ribPaint), 1.12, 1.0 + i * 0.2, 0)
  place(cargo, box(0.06, 0.55, CW, boxPaint, 0.01), -2.78, 1.215, 0)
  for (let i = 0; i < 8; i++)
    place(cargo, box(0.012, 0.08, 0.22, i % 2 ? M.red : M.white), -2.815, 1.02, -0.85 + i * 0.243)
  for (const s of [-1, 1]) place(cargo, cylZ(0.025, 0.12, M.chrome), -2.82, 1.48, s * 0.7)
  place(cargo, box(0.08, 0.12, 1.7, M.steel, 0.02), -2.72, 0.42, 0)
  place(cargo, plate(opts.code, M, '#f5c518', '#111'), -2.8, 0.72, 0, 0, -PI / 2)

  A[POWER].userData.dir = V3(1.45, 0.55, 0)
  const eng = grp(A[POWER], 2.1, 0.98, 0)
  eng.userData.shape = 'engine'
  engineBlock(eng, M, 1)
  radiator(A[POWER], M, 2.7, 1.05, 0.5, 0.72)
  const fil = grp(A[POWER])
  fil.userData.shape = 'filter'
  ex(place(fil, filterCan(M, 0.055, 0.16, M.filterOrange), 1.98, 0.8, 0.33), 0, -0.1, 0.55).userData.part =
    '机油滤芯'
  ex(
    place(fil, filterCan(M, 0.05, 0.18, M.filterWhite, M.filterBlue), 1.72, 1.0, 0.38),
    0,
    0.25,
    0.6,
  ).userData.part = '柴油滤芯'
  const sep = ex(grp(fil, 1.52, 0.95, 0.42), -0.15, 0.15, 0.75)
  sep.userData.part = '油水分离器'
  place(sep, cyl(0.055, 0.055, 0.06, M.filterBlue), 0, 0.08, 0)
  place(sep, cyl(0.05, 0.04, 0.12, std(0xd6ecff, 0.05, 0.2, { transparent: true, opacity: 0.55 })), 0, -0.02, 0)
  const af = ex(grp(fil, 1.0, 0.62, 0.62), -0.2, 0.25, 0.7)
  af.userData.part = '空气滤芯'
  place(af, cylZ(0.13, 0.3, M.darker))
  for (let i = 0; i < 4; i++) place(af, cylZ(0.135, 0.015, M.dark), 0, 0, -0.1 + i * 0.066)
  A[POWER].add(
    tube(
      [
        [1.0, 0.7, 0.48],
        [1.4, 0.9, 0.35],
        [1.85, 1.2, 0.25],
      ],
      0.045,
      M.hose,
    ),
  )
  const tank = grp(A[POWER], 0.35, 0.55, 0.66)
  place(tank, cylX(0.18, 0.7, M.steel))
  for (const d of [-0.22, 0.22]) place(tank, cylX(0.186, 0.03, M.darker), d, 0, 0)
  place(tank, cyl(0.04, 0.04, 0.05, M.darker), 0.15, 0.19, 0)
  A[POWER].add(
    tube(
      [
        [1.95, 0.9, -0.33],
        [1.6, 0.6, -0.55],
        [0.6, 0.55, -0.6],
        [0.0, 0.55, -0.6],
      ],
      0.035,
      M.steel,
    ),
  )
  place(A[POWER], cylX(0.11, 0.55, M.steel), -0.2, 0.55, -0.62)

  for (const s of [-1, 1]) {
    ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 6 }), FX, R, s * 0.72), 0, 0, s * 1.0)
    const dual = ex(grp(A[WHEELS], RX, R, s * 0.78), 0, 0, s * 1.05)
    place(dual, wheel(R, TW, M), 0, 0, -s * 0.105)
    place(dual, wheel(R, TW, M), 0, 0, s * 0.105)
  }
  ex(place(A[WHEELS], wheel(R, TW, M), -2.2, 0.5, 0, PI / 2), -1.3, 0, 0)

  const C = A[CHASSIS]
  for (const s of [-1, 1]) {
    place(C, box(5.35, 0.16, 0.06, M.frame), -0.075, 0.62, s * 0.42)
    leafSpring(C, M, FX, 0.5, s * 0.42, 0.95)
    leafSpring(C, M, RX, 0.5, s * 0.42, 1.15, 6)
    place(C, cylZ(0.17, 0.025, M.steel), FX, R, s * 0.56)
    place(C, box(0.08, 0.1, 0.05, M.red, 0.01), FX + 0.13, R + 0.08, s * 0.53)
    place(C, cylZ(0.2, 0.12, M.engine), RX, R, s * 0.5)
  }
  for (const x of [2.45, 1.3, 0.3, -0.6, -1.7, -2.6]) place(C, box(0.06, 0.12, 0.84, M.frame), x, 0.6, 0)
  place(C, box(0.1, 0.1, 1.2, M.frame), FX, 0.3, 0)
  C.add(rod(V3(FX - 0.18, 0.3, -0.58), V3(FX - 0.18, 0.3, 0.58), 0.018, M.steel))
  place(C, box(0.16, 0.14, 0.12, M.engine2, 0.02), 2.5, 0.62, 0.34)
  C.add(rod(V3(2.5, 0.56, 0.34), V3(FX - 0.1, 0.36, 0.55), 0.016, M.steel))
  place(C, cylZ(0.07, 1.4, M.frame), RX, R, 0)
  place(C, sphere(0.17, M.engine), RX, R, 0)
  place(C, cylX(0.12, 0.12, M.engine2), RX + 0.14, R, 0)
  const bell = new THREE.CylinderGeometry(0.2, 0.25, 0.18, 24)
  bell.rotateZ(PI / 2)
  place(C, new THREE.Mesh(bell, M.engine2), 1.7, 0.94, 0)
  const clutch = ex(grp(C, 1.76, 0.95, 0), 0.0, 0.55, 0.8)
  clutch.userData.part = '压盘总成三级减震'
  place(clutch, cylX(0.17, 0.02, M.copper))
  place(clutch, cylX(0.19, 0.04, M.steel), -0.05, 0, 0)
  for (let i = 0; i < 6; i++)
    place(
      clutch,
      box(0.03, 0.1, 0.03, M.chrome),
      0.015,
      Math.cos((i / 6) * PI * 2) * 0.1,
      Math.sin((i / 6) * PI * 2) * 0.1,
    )
  const gb = grp(C, 1.38, 0.92, 0)
  place(gb, box(0.44, 0.3, 0.3, M.engine2, 0.04))
  for (let i = 0; i < 4; i++) place(gb, box(0.02, 0.3, 0.31, M.engine), -0.15 + i * 0.1, 0, 0)
  place(gb, cyl(0.04, 0.05, 0.2, M.darker), 0.05, 0.22, 0)
  C.add(rod(V3(1.15, 0.86, 0), V3(RX + 0.2, R + 0.02, 0), 0.04, M.steel))
  for (const p of [V3(1.13, 0.86, 0), V3(RX + 0.22, R + 0.02, 0)])
    place(C, sphere(0.06, M.engine), p.x, p.y, p.z)
  place(C, box(0.1, 0.08, 0.14, M.dark), 0.2, 0.62, 0)

  const L = A[LAMPS]
  for (const s of [-1, 1]) {
    ex(place(L, box(0.05, 0.15, 0.3, M.lightW, 0.03), 2.89, 1.1, s * 0.7), 2.3, 0.75, 0)
    ex(place(L, box(0.05, 0.1, 0.11, M.lightA, 0.02), 2.88, 1.1, s * 0.92), 2.3, 0.75, 0)
    ex(place(L, cylX(0.05, 0.03, M.lightW), 3.03, 0.62, s * 0.7), 2.3, 0.75, 0)
    const tl = ex(grp(L, -2.79, 0.55, s * 0.72), -1.0, 0.25, 0)
    tl.userData.shape = 'light'
    place(tl, box(0.04, 0.12, 0.26, M.dark, 0.01))
    place(tl, box(0.03, 0.09, 0.1, M.lightR, 0.01), -0.02, 0, -s * 0.06)
    place(tl, box(0.03, 0.09, 0.08, M.lightA, 0.01), -0.02, 0, s * 0.07)
  }
  const roof = ex(grp(L, 1.95, 2.36, 0), 0.65, 2.55, 0)
  place(roof, box(0.22, 0.1, 0.9, M.lightA, 0.04))
  place(roof, box(0.24, 0.03, 0.95, M.darker, 0.01), 0, -0.06, 0)
  for (const z of [-0.6, 0, 0.6])
    place(L, box(0.05, 0.04, 0.1, M.lightA, 0.01), 2.5, 2.3, z).userData.ex = V3(0.65, 2.45, 0)
  const wf = ex(segFrame(2.82, 1.46, 2.56, 2.16, 0.075), 1.05, 2.1, 0)
  wf.userData.shape = 'wiper'
  L.add(wf)
  windshieldWipers(wf, M, W)
  ex(
    place(L, cyl(0.06, 0.015, 0.12, M.chrome, 16), 2.84, 0.8, 0.42, 0, 0, -PI / 2),
    2.3,
    0.5,
    0,
  ).userData.part = '转向语音喇叭'

  const E = A[WORK]
  E.userData.dir = V3(0, 0.3, 0)
  const lift = grp(E)
  const pA = V3(0.18, 0.62, 0)
  const pB = V3(-0.6, 0.86, 0)
  const d = pB.clone().sub(pA)
  lift.add(rod(pA, pA.clone().addScaledVector(d, 0.55), 0.08, M.yellow, 20))
  lift.add(rod(pA.clone().addScaledVector(d, 0.5), pA.clone().addScaledVector(d, 0.82), 0.062, M.chrome, 20))
  lift.add(rod(pA.clone().addScaledVector(d, 0.78), pB, 0.046, M.chrome, 20))
  place(lift, cylZ(0.06, 0.3, M.dark), pA.x, pA.y, 0)
  place(lift, cylZ(0.05, 0.26, M.dark), pB.x, pB.y, 0)
  ex(lift, 0, 0.35, 0)
  const ht = ex(grp(E, -0.15, 0.6, 0.62), 0, 0.2, 0.75)
  place(ht, box(0.3, 0.22, 0.18, M.dark, 0.02))
  place(ht, cyl(0.03, 0.03, 0.04, M.yellow), 0.08, 0.13, 0)
  place(E, cylX(0.06, 0.14, M.steel), 1.42, 0.72, -0.22)
  E.add(
    tube(
      [
        [1.36, 0.7, -0.22],
        [1.0, 0.58, -0.05],
        [0.3, 0.6, 0.0],
        [0.2, 0.62, 0],
      ],
      0.018,
      M.hose,
    ),
  )
  E.add(
    tube(
      [
        [1.4, 0.72, -0.15],
        [1.0, 0.6, 0.3],
        [0.2, 0.62, 0.5],
        [-0.1, 0.6, 0.55],
      ],
      0.018,
      M.hose,
    ),
  )
  const bat = ex(grp(E, 0.95, 0.56, -0.66), 0, 0.3, -0.75)
  bat.userData.shape = 'battery'
  place(bat, box(0.34, 0.24, 0.22, M.darker, 0.02))
  place(bat, box(0.35, 0.02, 0.23, M.blue), 0, 0.12, 0)
  place(bat, cyl(0.02, 0.02, 0.04, M.red), 0.1, 0.14, 0)
  place(bat, cyl(0.02, 0.02, 0.04, M.darker), -0.1, 0.14, 0)
  ex(place(E, cylX(0.075, 0.13, M.steel), 2.42, 1.12, -0.24), 0.2, 0.3, -0.6)
  ex(place(E, cylX(0.05, 0.22, M.darker), 1.86, 0.82, -0.3), 0.1, 0.1, -0.7)
  ex(place(E, cylX(0.07, 0.15, M.engine2), 2.42, 0.86, 0.26), 0.2, 0.1, 0.6)
  E.add(
    tube(
      [
        [2.4, 0.76, -0.38],
        [1.6, 0.72, -0.4],
        [0.9, 0.72, -0.4],
        [-1.5, 0.72, -0.4],
        [-2.6, 0.7, -0.4],
      ],
      0.012,
      M.wire,
    ),
  )

  return finalize(root, A, {
    anchors: { [WHEELS]: A[WHEELS].children[1], [CHASSIS]: gb, [WORK]: lift, [LAMPS]: roof },
    labelOff: {
      [SHELL]: [0, -60],
      [POWER]: [80, -50],
      [WHEELS]: [70, 70],
      [CHASSIS]: [-150, 90],
      [LAMPS]: [110, -40],
      [WORK]: [-170, -30],
    },
  })
}

// =====================================================================
// 2. 高压清洗车 / 管道疏通车 / 洒水车
// =====================================================================
export function buildWasher(opts: BuildModelOptions): BuiltVehicleModel {
  const M = baseMaterials({ paint: 0xf1f4f8, stripe: 0x0fb3a8, rim: 0xd9dee5 })
  const tankMat = std(0xc9d3de, 0.28, 0.75)
  const pumpBlue = std(0x1f5fbf, 0.35, 0.5)
  const { root, A } = makeAsm()
  const R = 0.52
  const TW = 0.28
  const W = 2.38
  const FX = 3.25
  const R1 = -1.0
  const R2 = -2.35

  A[SHELL].userData.dir = V3(0, 2.4, 0)
  const cab = ex(grp(A[SHELL]), 0.9, 0.2, 0)
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 10; i++)
      place(A[SHELL], box(0.232, 0.049, 0.012, i % 2 ? M.red : M.white), 0.08 + i * 0.26, 0.88, sign * 1.224)
    place(cab, box(0.034, 0.253, 0.504, M.frame, 0.016), 4.478, 1.047, 0.941 * sign)
    place(cab, box(0.173, 0.035, 0.033, M.orange, 0.01), 4.011, 1.745, sign * 1.203)
    for (let i = 0; i < 4; i++)
      place(cab, box(0.242, 0.028, 0.028, M.hub, 0.008), 2.65, 2.128 + i * 0.081, sign * 1.193)
  }
  cab.add(
    extrudeProfile(
      [
        [2.35, 1.2],
        [4.18, 1.2],
        [4.22, 2.1],
        [4.1, 2.95],
        [3.9, 3.2],
        [2.45, 3.2],
        [2.35, 3.05],
      ],
      W,
      M.paint,
      0.05,
    ),
  )
  const ws = segFrame(4.22, 2.14, 4.1, 2.93, 0.056)
  cab.add(ws)
  place(ws, box(0.012, ws.userData.len as number, W * 0.88, M.glass))
  place(ws, box(0.008, (ws.userData.len as number) + 0.05, W * 0.92, M.darker), -0.006, 0, 0)
  place(ws, box(0.016, ws.userData.len as number, 0.04, M.darker), 0.004, 0, 0)
  for (const s of [-1, 1]) {
    const zz = s * (W / 2 + 0.004)
    place(
      cab,
      flatShape(
        [
          [3.17, 2.12],
          [4.11, 2.12],
          [4.0, 2.88],
          [3.17, 2.88],
        ],
        M.darker,
      ),
      0,
      0,
      zz - s * 0.001,
    )
    place(
      cab,
      flatShape(
        [
          [3.2, 2.15],
          [4.07, 2.15],
          [3.97, 2.85],
          [3.2, 2.85],
        ],
        M.glass,
      ),
      0,
      0,
      zz + s * 0.002,
    )
    place(cab, box(0.008, 1.75, 0.006, M.darker), 3.12, 2.08, zz)
    place(cab, box(1.82, 0.14, 0.006, M.stripe), 3.27, 1.6, zz)
    place(cab, box(1.82, 0.04, 0.006, M.blue), 3.27, 1.48, zz)
    place(cab, box(0.14, 0.03, 0.03, M.chrome, 0.01), 3.3, 1.95, zz + s * 0.012)
    for (const y of [1.0, 0.72]) place(cab, box(0.36, 0.04, 0.22, M.steel), 3.78, y, s * (W / 2 - 0.08))
    mirror(cab, M, V3(4.0, 2.5, s * 1.18), V3(4.12, 2.45, s * 1.44), [0.06, 0.48, 0.2])
    cab.add(rod(V3(4.05, 2.0, s * 1.18), V3(4.12, 2.25, s * 1.44), 0.012, M.chrome))
    mirror(cab, M, V3(4.15, 3.05, s * 0.95), V3(4.34, 3.0, s * 1.02), [0.05, 0.16, 0.18])
    place(cab, fender(R + 0.1, 0.05, TW + 0.14, 0.1, PI - 0.1, M.dark), FX, R, s * 1.07)
  }
  const grille = grp(cab, 4.275, 1.78, 0)
  place(grille, box(0.03, 0.5, 1.6, M.darker, 0.02))
  for (let i = 0; i < 6; i++) place(grille, box(0.02, 0.03, 1.56, M.chrome), 0.02, -0.2 + i * 0.08, 0)
  place(grille, box(0.025, 0.1, 0.3, M.chrome, 0.02), 0.03, 0.33, 0)
  place(cab, box(0.3, 0.42, 2.46, M.dark, 0.05), 4.33, 1.02, 0)
  place(cab, plate(opts.code, M, '#f5c518', '#111'), 4.49, 0.95, 0, 0, PI / 2)
  place(cab, box(0.5, 0.06, W * 0.98, M.paint, 0.03), 3.7, 3.26, 0)
  for (const s of [-1, 1]) {
    for (const y of [0.62, 0.88]) place(A[SHELL], box(2.6, 0.07, 0.04, M.white, 0.01), 1.25, y, s * 1.2)
    for (const x of [0.1, 1.25, 2.4]) place(A[SHELL], box(0.05, 0.36, 0.05, M.steel), x, 0.76, s * 1.18)
    place(A[SHELL], box(1.95, 0.06, 0.62, M.dark, 0.02), (R1 + R2) / 2, 1.18, s * 0.95)
    place(A[SHELL], box(0.02, 0.36, 0.56, M.rubber), R2 - 0.62, 0.62, s * 0.95)
  }
  place(A[SHELL], box(0.1, 0.16, 2.1, M.steel, 0.03), -4.4, 0.52, 0)
  place(A[SHELL], plate(opts.code, M, '#f5c518', '#111'), -4.46, 0.75, 0, 0, -PI / 2)

  A[POWER].userData.dir = V3(1.85, 0.7, 0)
  const eng = grp(A[POWER], 3.3, 1.5, 0)
  eng.userData.shape = 'engine'
  engineBlock(eng, M, 1.55, { cover: 0x1e8a5a })
  radiator(A[POWER], M, 4.05, 1.7, 0.75, 1.0)
  const fil = grp(A[POWER])
  fil.userData.shape = 'filter'
  ex(place(fil, filterCan(M, 0.07, 0.22, M.filterOrange), 3.0, 1.25, 0.52), 0, -0.1, 0.8).userData.part =
    '机油滤芯'
  ex(place(fil, filterCan(M, 0.06, 0.2, M.filterOrange), 3.25, 1.25, 0.52), 0, 0.15, 0.85).userData.part =
    '副机油滤芯'
  ex(
    place(fil, filterCan(M, 0.065, 0.24, M.filterWhite, M.filterBlue), 2.75, 1.4, 0.55),
    0,
    0.3,
    0.9,
  ).userData.part = '柴油滤芯'
  const sep = ex(grp(fil, 2.55, 1.35, 0.6), 0, 0.15, 0.95)
  sep.userData.part = '柴油滤芯油水分离器'
  place(sep, cyl(0.07, 0.07, 0.08, M.filterBlue), 0, 0.1, 0)
  place(
    sep,
    cyl(0.065, 0.05, 0.16, std(0xd6ecff, 0.05, 0.2, { transparent: true, opacity: 0.55 })),
    0,
    -0.02,
    0,
  )
  const af = ex(grp(A[POWER], 2.08, 1.95, 1.08), -0.3, 0.6, 0.6)
  af.userData.part = '空气滤芯'
  place(af, cyl(0.17, 0.17, 0.7, M.darker))
  for (let i = 0; i < 4; i++) place(af, cyl(0.175, 0.175, 0.02, M.dark), 0, -0.25 + i * 0.16, 0)
  place(af, cyl(0.12, 0.17, 0.1, M.dark), 0, 0.4, 0)
  A[POWER].add(
    tube(
      [
        [2.08, 1.55, 1.08],
        [2.3, 1.35, 0.9],
        [2.8, 1.5, 0.5],
      ],
      0.07,
      M.hose,
    ),
  )
  const ft = grp(A[POWER], 1.3, 0.85, -0.95)
  place(ft, cylX(0.28, 1.0, M.steel))
  for (const d of [-0.32, 0.32]) place(ft, cylX(0.288, 0.04, M.darker), d, 0, 0)
  place(ft, cyl(0.05, 0.05, 0.06, M.darker), 0.3, 0.3, 0)
  const urea = grp(A[POWER], 0.45, 0.8, -0.98)
  place(urea, box(0.4, 0.45, 0.3, M.white, 0.04))
  place(urea, cyl(0.05, 0.05, 0.05, M.blue), 0, 0.25, 0)
  A[POWER].add(
    tube(
      [
        [2.9, 1.3, -0.45],
        [2.4, 0.95, -0.75],
        [1.2, 0.9, 0.85],
      ],
      0.05,
      M.steel,
    ),
  )
  place(A[POWER], cylX(0.17, 0.7, M.steel), 0.8, 0.85, 0.86)

  for (const s of [-1, 1]) {
    ex(place(A[WHEELS], wheel(R, TW, M, { heavy: true, lugs: 10, spokes: 10 }), FX, R, s * 1.07), 0, 0, s * 1.3)
    for (const x of [R1, R2]) {
      const dual = ex(grp(A[WHEELS], x, R, s * 0.95), 0, 0, s * 1.35)
      place(dual, wheel(R, TW, M, { heavy: true, lugs: 10, spokes: 10 }), 0, 0, -s * 0.148)
      place(dual, wheel(R, TW, M, { heavy: true, lugs: 10, spokes: 10 }), 0, 0, s * 0.148)
    }
  }

  const C = A[CHASSIS]
  for (const s of [-1, 1]) {
    place(C, box(8.75, 0.26, 0.08, M.frame), -0.18, 0.98, s * 0.45)
    leafSpring(C, M, FX, 0.8, s * 0.45, 1.3, 7)
    leafSpring(C, M, (R1 + R2) / 2, 0.82, s * 0.45, 1.6, 8)
    for (const x of [FX, R1, R2]) {
      place(C, cylZ(0.28, 0.16, M.engine), x, R, s * 0.72)
      place(C, cyl(0.07, 0.07, 0.2, M.darker), x + 0.25, R + 0.15, s * 0.6, 0, 0, PI / 2)
    }
    place(C, cylX(0.13, 0.75, M.steel), -3.3, 0.78, s * 0.68)
  }
  for (const x of [3.9, 2.6, 1.3, 0.0, -1.7, -3.0, -4.2]) place(C, box(0.08, 0.2, 0.9, M.frame), x, 0.96, 0)
  place(C, box(0.14, 0.14, 1.7, M.frame), FX, 0.45, 0)
  C.add(rod(V3(FX - 0.25, 0.45, -0.8), V3(FX - 0.25, 0.45, 0.8), 0.025, M.steel))
  const steer = grp(C, 3.95, 1.0, -0.55)
  place(steer, box(0.22, 0.2, 0.18, M.engine2, 0.03))
  place(steer, cylX(0.07, 0.16, M.steel), -0.18, 0.05, 0)
  C.add(rod(V3(3.95, 0.9, -0.55), V3(FX + 0.1, 0.55, -0.85), 0.025, M.steel))
  for (const x of [R1, R2]) {
    place(C, cylZ(0.1, 1.9, M.frame), x, R, 0)
    place(C, sphere(0.25, M.engine), x, R, 0)
    place(C, cylX(0.16, 0.2, M.engine2), x + 0.2, R, 0)
  }
  const bell = new THREE.CylinderGeometry(0.28, 0.36, 0.25, 24)
  bell.rotateZ(PI / 2)
  place(C, new THREE.Mesh(bell, M.engine2), 2.72, 1.28, 0)
  const clutch = ex(grp(C, 2.8, 1.3, 0), 0, 0.9, 1.2)
  clutch.userData.part = '压盘总成'
  place(clutch, cylX(0.25, 0.03, M.copper))
  place(clutch, cylX(0.27, 0.06, M.steel), -0.06, 0, 0)
  for (let i = 0; i < 8; i++)
    place(
      clutch,
      box(0.03, 0.14, 0.04, M.chrome),
      0.02,
      Math.cos((i / 8) * PI * 2) * 0.14,
      Math.sin((i / 8) * PI * 2) * 0.14,
    )
  const gb = ex(grp(C, 2.2, 1.22, 0), 0, 0.5, 0)
  place(gb, box(0.75, 0.42, 0.42, M.engine2, 0.05))
  for (let i = 0; i < 5; i++) place(gb, box(0.025, 0.43, 0.43, M.engine), -0.3 + i * 0.15, 0, 0)
  place(gb, cyl(0.05, 0.06, 0.3, M.darker), 0.15, 0.32, 0)
  C.add(rod(V3(1.8, 1.12, 0), V3(-0.1, 0.8, 0), 0.055, M.steel))
  C.add(rod(V3(-0.1, 0.8, 0), V3(R1 + 0.25, R + 0.05, 0), 0.055, M.steel))
  C.add(rod(V3(R1 - 0.25, R + 0.05, 0), V3(R2 + 0.25, R + 0.05, 0), 0.05, M.steel))
  place(C, box(0.12, 0.12, 0.3, M.dark), -0.1, 0.82, 0)
  for (const x of [1.78, R1 + 0.27, R1 - 0.27, R2 + 0.27])
    place(C, sphere(0.07, M.engine), x, x > 1 ? 1.12 : R + 0.05, 0)

  const L = A[LAMPS]
  const fwd = (o: THREE.Object3D) => ex(o, 2.9, 1.0, 0)
  for (const s of [-1, 1]) {
    fwd(place(L, box(0.05, 0.16, 0.36, M.lightW, 0.03), 4.49, 1.08, s * 0.82)).userData.part = 'LED大灯总成'
    fwd(place(L, box(0.05, 0.12, 0.14, M.lightA, 0.02), 4.49, 1.08, s * 1.1))
    fwd(place(L, cylX(0.06, 0.03, M.lightW), 4.49, 0.9, s * 0.62))
    const tl = ex(grp(L, -4.46, 0.68, s * 0.85), -1.0, 0.4, 0)
    tl.userData.shape = 'light'
    place(tl, box(0.04, 0.14, 0.42, M.dark, 0.01))
    place(tl, box(0.03, 0.1, 0.14, M.lightR, 0.01), -0.02, 0, -s * 0.12)
    place(tl, box(0.03, 0.1, 0.12, M.lightA, 0.01), -0.02, 0, s * 0.03)
    place(tl, box(0.03, 0.1, 0.08, M.lightW, 0.01), -0.02, 0, s * 0.15)
    for (const x of [-3.2, -1.7, 0.2, 1.6])
      ex(place(L, box(0.08, 0.05, 0.02, M.lightA, 0.01), x, 1.05, s * 1.24), 0, 0.6, s * 0.4)
    const wl = ex(grp(L, -3.95, 3.12, s * 0.75), -0.6, 1.2, 0)
    wl.add(rod(V3(0, -0.12, 0), V3(0, 0.22, 0), 0.02, M.steel))
    place(wl, box(0.06, 0.14, 0.2, M.lightW, 0.02), -0.03, 0.28, 0)
  }
  const roof = ex(grp(L, 3.4, 3.38, 0), 0.9, 2.95, 0)
  place(roof, box(0.28, 0.13, 1.5, M.lightA, 0.05))
  place(roof, box(0.3, 0.04, 1.55, M.darker, 0.01), 0, -0.08, 0)
  for (const z of [-0.95, 0.95])
    ex(place(L, box(0.06, 0.05, 0.12, M.lightA, 0.01), 3.85, 3.24, z), 0.9, 2.85, 0)
  const wf = ex(segFrame(4.22, 2.14, 4.1, 2.93, 0.075), 1.4, 2.6, 0)
  wf.userData.shape = 'wiper'
  L.add(wf)
  windshieldWipers(wf, M, W)
  fwd(place(L, cyl(0.07, 0.018, 0.15, M.chrome, 16), 4.3, 0.75, -0.55, 0, 0, -PI / 2))

  const E = A[WORK]
  E.userData.dir = V3(-0.9, 1.15, 0)
  const tank = grp(E)
  const TX0 = -3.45
  const TX1 = 1.9
  const TY = 2.2
  const RY = 0.9
  const RZ = 1.0
  const tg = new THREE.CylinderGeometry(1, 1, TX1 - TX0, 48, 1, true)
  tg.rotateZ(PI / 2)
  tg.scale(1, RY, RZ)
  place(tank, new THREE.Mesh(tg, tankMat), (TX0 + TX1) / 2, TY, 0)
  for (const [x, sgn] of [
    [TX0, -1],
    [TX1, 1],
  ] as [number, number][]) {
    const cap = new THREE.SphereGeometry(1, 36, 20, 0, PI * 2, 0, PI / 2)
    cap.rotateZ((-PI / 2) * sgn)
    cap.scale(0.35, RY, RZ)
    place(tank, new THREE.Mesh(cap, tankMat), x, TY, 0)
  }
  for (const x of [-2.9, -1.6, -0.3, 1.0]) {
    const band = new THREE.TorusGeometry(1.0, 0.025, 8, 48)
    band.rotateY(PI / 2)
    band.scale(1, RY + 0.01, RZ + 0.01)
    place(tank, new THREE.Mesh(band, M.dark), x, TY, 0)
    place(tank, box(0.18, 0.2, 1.1, M.dark), x, 1.2, 0)
  }
  const decal = std(0xffffff, 0.5, 0.1, {
    map: sideDecal(opts.subtitle || '环卫作业车', `${opts.code} · 环卫作业`),
    transparent: true,
  })
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.56), decal)
    place(tank, p, -0.8, TY + 0.02, s * (RZ + 0.03), 0, s > 0 ? 0 : PI)
  }
  for (const x of [-1.9, 0.5]) {
    place(tank, cyl(0.26, 0.28, 0.16, M.steel), x, TY + RY + 0.04, 0)
    place(tank, cyl(0.28, 0.28, 0.04, M.dark), x, TY + RY + 0.13, 0)
    place(tank, torus(0.12, 0.015, M.red, 20), x, TY + RY + 0.2, 0, PI / 2)
  }
  for (let x = -2.75; x <= 1.5; x += 0.67) {
    tank.add(rod(V3(x, TY + 0.64, 0.676), V3(x, TY + RY + 0.08, 0.76), 0.019, M.steel))
  }
  for (const z of [-0.935, -0.62])
    for (const y of [1.47, 2.93]) tank.add(rod(V3(-3.85, y, z), V3(-3.4, y, z * 0.51), 0.022, M.steel))
  place(tank, box(4.6, 0.03, 0.5, M.darker), -0.7, TY + RY + 0.08, 0.62)
  for (let x = -2.9; x <= 1.5; x += 0.55)
    tank.add(rod(V3(x, TY + RY - 0.05, 0.82), V3(x, TY + RY + 0.45, 0.82), 0.015, M.yellow))
  tank.add(rod(V3(-2.95, TY + RY + 0.45, 0.82), V3(1.55, TY + RY + 0.45, 0.82), 0.02, M.yellow))
  tank.add(rod(V3(-2.95, TY + RY + 0.25, 0.82), V3(1.55, TY + RY + 0.25, 0.82), 0.014, M.yellow))
  for (const z of [-0.95, -0.6]) tank.add(rod(V3(-3.95, 1.2, z), V3(-3.75, TY + RY + 0.3, z), 0.02, M.steel))
  for (let i = 0; i < 8; i++) {
    const t = i / 7
    const x = -3.95 + 0.2 * t
    const y = 1.25 + (TY + RY + 0.1 - 1.25) * t
    tank.add(rod(V3(x, y, -0.95), V3(x, y, -0.6), 0.014, M.steel))
  }
  ex(tank, 0, 0.6, 0)

  const pump = ex(grp(E, -4.0, 1.28, 0.25), -1.3, -0.2, 0.5)
  pump.userData.shape = 'pump'
  pump.userData.part = '抽水全动订做全动轴高压水泵'
  for (let i = 0; i < 6; i++) place(pump, box(0.027, 0.263, 0.037, M.steel), -0.175 + i * 0.067, 0, -0.203)
  for (const x of [-0.16, 0.16]) place(pump, cylZ(0.039, 0.127, M.copper), x, 0.126, -0.244)
  place(pump, cylX(0.162, 0.256, M.engine2), -0.332, 0, 0)
  place(pump, cylX(0.112, 0.087, M.chrome), -0.487, 0, 0)
  place(pump, box(0.5, 0.32, 0.4, pumpBlue, 0.04))
  for (let i = 0; i < 3; i++) place(pump, cylZ(0.055, 0.3, M.chrome), -0.12 + i * 0.12, 0.04, 0.32)
  place(pump, box(0.42, 0.12, 0.12, M.steel, 0.02), 0, 0.04, 0.5)
  place(pump, cyl(0.06, 0.06, 0.18, M.red), 0.15, 0.25, -0.05)
  place(pump, torus(0.07, 0.014, M.red, 18), 0.15, 0.35, -0.05, PI / 2)
  const reel = ex(grp(E, -4.12, 1.92, 0.05), -1.3, 0.3, 0)
  place(reel, cylZ(0.18, 1.0, M.steel))
  for (const z of [-0.5, 0.5]) place(reel, cylZ(0.38, 0.03, pumpBlue, 32), 0, 0, z)
  for (let i = 0; i < 9; i++) place(reel, torus(0.26, 0.04, std(0xffb020, 0.6, 0.1), 24), 0, 0, -0.4 + i * 0.1)
  place(reel, box(0.08, 0.7, 0.08, M.dark), 0.0, -0.38, 0.52)
  place(reel, box(0.08, 0.7, 0.08, M.dark), 0.0, -0.38, -0.52)
  E.add(
    tube(
      [
        [-2.9, 1.35, 0.35],
        [-3.3, 1.08, 0.45],
        [-3.8, 1.2, 0.45],
      ],
      0.055,
      M.hose,
    ),
  )
  E.add(
    tube(
      [
        [-4.1, 1.45, 0.4],
        [-4.3, 1.7, 0.5],
        [-4.2, 1.9, 0.5],
      ],
      0.04,
      M.hose,
    ),
  )
  E.add(
    tube(
      [
        [-4.2, 1.15, 0.25],
        [-4.35, 0.9, 0.2],
        [-4.4, 0.7, 0.0],
      ],
      0.045,
      M.steel,
    ),
  )
  E.add(
    tube(
      [
        [-3.9, 1.12, 0.55],
        [-2.0, 1.02, 0.62],
        [0.5, 1.02, 0.62],
        [2.6, 1.0, 0.6],
        [3.6, 0.92, 0.62],
        [4.42, 0.62, 0.4],
      ],
      0.04,
      M.steel,
      72,
    ),
  )
  for (const [x, y, z] of [
    [-3.3, 1.1, 0.45],
    [1.0, 1.02, 0.62],
  ]) {
    place(E, cyl(0.06, 0.06, 0.16, M.steel), x, y + 0.06, z)
    place(E, torus(0.08, 0.016, M.red, 18), x, y + 0.17, z, PI / 2)
  }
  const rbar = ex(grp(E, -4.48, 0.62, 0), -1.0, -0.2, 0)
  place(rbar, cylZ(0.045, 2.3, M.steel))
  for (let i = 0; i < 11; i++)
    place(rbar, cyl(0.025, 0.012, 0.09, M.chrome, 8), -0.03, -0.06, -1.05 + i * 0.21, 0, 0, -0.5)
  const fbar = ex(grp(E, 4.5, 0.6, 0), 2.6, -0.1, 0)
  place(fbar, cylZ(0.045, 2.1, M.steel))
  for (let i = 0; i < 7; i++) {
    const nz = cyl(0.05, 0.02, 0.12, M.chrome, 4)
    nz.scale.set(1.0, 1, 0.35)
    place(fbar, nz, 0.06, -0.04, -0.9 + i * 0.3, 0, 0, -1.1)
  }
  E.add(rod(V3(2.05, 1.0, 0.24), V3(-3.75, 1.2, 0.24), 0.035, M.chrome))
  place(E, box(0.22, 0.18, 0.18, pumpBlue, 0.03), 2.15, 1.05, 0.26)
  const aux = ex(grp(E, 1.3, 0.82, 0.9), 0.2, 0.2, 1.1)
  place(aux, box(0.45, 0.4, 0.36, std(0xd23b2b, 0.4, 0.4), 0.04))
  for (let i = 0; i < 6; i++) place(aux, box(0.47, 0.015, 0.2, M.dark), 0, -0.05 + i * 0.04, 0.05)
  place(aux, box(0.3, 0.14, 0.3, M.red, 0.04), 0, 0.28, 0)
  place(aux, cylZ(0.1, 0.1, M.steel), -0.25, -0.05, 0)
  const bat = ex(grp(E, -0.2, 0.82, -1.0), 0, 0.3, -1.0)
  bat.userData.shape = 'battery'
  place(bat, box(0.55, 0.3, 0.32, M.darker, 0.03))
  place(bat, box(0.56, 0.03, 0.33, M.blue), 0, 0.15, 0)
  for (const z of [-0.08, 0.08]) place(bat, cyl(0.025, 0.025, 0.05, z > 0 ? M.red : M.darker), 0.15, 0.17, z)
  ex(place(E, cyl(0.08, 0.1, 0.04, M.darker), 2.7, 3.24, -0.6), 0.9, 2.7, 0)
  E.add(
    tube(
      [
        [3.9, 1.1, -0.4],
        [2.5, 1.12, -0.38],
        [0.0, 1.12, -0.38],
        [-4.2, 1.12, -0.38],
      ],
      0.014,
      M.wire,
    ),
  )

  return finalize(root, A, {
    anchors: { [WHEELS]: A[WHEELS].children[1], [CHASSIS]: gb, [WORK]: pump, [LAMPS]: roof, [POWER]: eng },
    labelOff: {
      [SHELL]: [10, -70],
      [POWER]: [90, -30],
      [WHEELS]: [60, 80],
      [CHASSIS]: [-120, 110],
      [LAMPS]: [120, -50],
      [WORK]: [-150, -60],
    },
  })
}

// =====================================================================
// 3. 扫路车 / 扫地机
// =====================================================================
export function buildSweeper(opts: BuildModelOptions): BuiltVehicleModel {
  const M = baseMaterials({ paint: 0x4c586c, paint2: 0xf2f4f6, rim: 0xb9c1cb })
  const yellow = std(0xe3a51e, 0.4, 0.3)
  const { root, A } = makeAsm()
  const R = 0.27
  const TW = 0.17
  const W = 1.36
  const FX = 1.05
  const RX = -0.95

  A[SHELL].userData.dir = V3(0, 2.0, 0)
  const cab = ex(grp(A[SHELL]), 0.45, 0.15, 0)
  place(cab, box(0.92, 0.27, W, M.paint, 0.05), 1.22, 0.71, 0)
  for (const [x, z] of [
    [1.66, 1],
    [1.66, -1],
    [0.8, 1],
    [0.8, -1],
  ]) {
    place(cab, box(0.05, 1.05, 0.05, M.darker, 0.015), x, 1.36, z * (W / 2 - 0.02))
  }
  place(cab, box(0.04, 1.02, 0.04, M.darker, 0.01), 1.2, 1.36, W / 2 - 0.02)
  place(cab, box(0.04, 1.02, 0.04, M.darker, 0.01), 1.2, 1.36, -(W / 2 - 0.02))
  for (const s of [-1, 1]) {
    place(cab, box(0.38, 0.96, 0.01, M.glass), 1.0, 1.36, s * (W / 2 - 0.01))
    place(cab, box(0.42, 0.96, 0.01, M.glass), 1.43, 1.36, s * (W / 2 - 0.01))
    place(cab, box(0.88, 0.04, 0.02, M.darker), 1.23, 1.07, s * (W / 2 - 0.005))
    place(cab, box(0.03, 0.12, 0.03, M.darker), 1.25, 1.12, s * (W / 2 + 0.01))
    mirror(cab, M, V3(1.67, 1.45, s * 0.66), V3(1.8, 1.5, s * 0.86), [0.035, 0.22, 0.13])
    place(cab, fender(R + 0.05, 0.03, TW + 0.08, 0.05, PI - 0.05, M.darker), FX, R, s * 0.6)
  }
  place(cab, box(0.01, 0.98, W - 0.08, M.glass), 1.69, 1.37, 0, 0, 0, 0.04)
  place(cab, box(1.0, 0.08, W + 0.04, M.paint2, 0.03), 1.23, 1.9, 0)
  place(cab, box(0.08, 0.06, W - 0.04, M.darker), 1.7, 0.86, 0)
  place(cab, box(0.3, 0.08, 0.4, M.darker, 0.03), 1.05, 0.98, 0)
  place(cab, box(0.08, 0.42, 0.4, M.darker, 0.03), 0.9, 1.2, 0)
  place(cab, box(0.16, 0.16, W - 0.12, M.dark, 0.03), 1.58, 0.94, 0)
  place(cab, torus(0.13, 0.015, M.darker, 24), 1.42, 1.18, 0, 0, PI / 2 - 0.5)
  cab.add(rod(V3(1.42, 1.18, 0), V3(1.55, 0.98, 0), 0.015, M.darker))

  for (const s of [-1, 1]) {
    place(cab, box(0.905, 0.027, 0.029, yellow), 1.23, 0.787, s * 0.69)
    place(cab, box(0.876, 0.045, 0.049, M.dark), 1.236, 0.561, s * 0.68)
    place(cab, box(0.44, 0.039, 0.088, M.rim), 1.102, 0.512, s * 0.688)
    for (let i = 0; i < 6; i++) place(cab, box(0.064, 0.015, 0.013, M.rim), 0.948 + i * 0.095, 0.665, s * 0.685)
  }
  place(cab, box(0.04, 0.17, 0.714, M.frame, 0.017), 1.689, 0.711)
  for (let i = 0; i < 4; i++) place(cab, box(0.018, 0.012, 0.656, M.steel), 1.715, 0.655 + i * 0.035)
  const body = ex(grp(A[SHELL]), -0.25, 0.2, 0)
  place(body, box(2.33, 1.5, W, M.paint, 0.06), -0.385, 1.31, 0)
  const panel = std(0xffffff, 0.45, 0.15, { map: sweeperPanel(opts.code, opts.subtitle) })
  for (const s of [-1, 1]) {
    const zz = s * (W / 2 + 0.006)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 1.1), panel)
    place(body, p, -0.08, 1.3, zz, 0, s > 0 ? 0 : PI)
    place(body, box(1.55, 0.08, 0.016, yellow), -0.1, 1.92, zz)
    place(body, box(0.09, 1.25, 0.016, yellow), -0.84, 1.32, zz)
    place(body, box(1.5, 0.1, 0.012, M.paint2), -0.1, 0.66, zz)
    for (let i = 0; i < 6; i++) place(body, box(0.38, 0.08, 0.025, M.dark, 0.015), -1.2, 0.95 + i * 0.16, zz)
    place(body, box(0.05, 0.16, 0.02, M.steel, 0.01), 0.55, 1.1, zz + s * 0.01)
    place(body, fender(R + 0.05, 0.03, TW + 0.08, 0.05, PI - 0.05, M.darker), RX, R, s * 0.6)
  }
  place(body, box(0.012, 1.0, 1.1, M.paint2), -1.558, 1.15, 0)
  body.add(rod(V3(-1.58, 0.75, -0.45), V3(-1.58, 0.75, 0.45), 0.018, M.chrome))
  for (const z of [-0.2, 0.2]) body.add(rod(V3(-1.58, 0.75, z), V3(-1.58, 1.35, z * 0.4), 0.012, M.darker))
  const pl = plate(opts.code, M, '#ffffff', '#c2185b')
  pl.scale.set(0.6, 0.8, 1)
  place(body, pl, -1.57, 0.62, 0, 0, -PI / 2)

  A[POWER].userData.dir = V3(0, 0.15, 0)
  const motor = ex(grp(A[POWER], RX + 0.1, 0.32, 0.16), 0.0, 0.35, 0.75)
  motor.userData.part = '主刷电机'
  motor.userData.shape = 'motor'
  place(motor, cylZ(0.11, 0.26, M.steel))
  for (let i = 0; i < 5; i++) place(motor, cylZ(0.115, 0.012, M.darker), 0, 0, -0.1 + i * 0.05)
  place(motor, box(0.18, 0.16, 0.12, M.engine2, 0.02), 0, 0, -0.18)
  const hyd = ex(grp(A[POWER], 0.55, 0.62, -0.3), 0.3, 0.5, -0.7)
  place(hyd, box(0.3, 0.22, 0.2, M.dark, 0.02))
  place(hyd, filterCan(M, 0.04, 0.12, M.filterOrange), 0.08, 0.17, 0.0)
  place(hyd, filterCan(M, 0.035, 0.1, M.filterBlue), -0.08, 0.16, 0.0)
  place(A[POWER], cylX(0.06, 0.18, M.engine2), 0.35, 0.6, -0.12).userData.ex = V3(0.3, 0.5, -0.4)

  for (const s of [-1, 1]) {
    for (const x of [FX, RX])
      ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 4, spokes: 6 }), x, R, s * 0.6), 0, 0, s * 0.62)
  }

  const C = A[CHASSIS]
  for (const s of [-1, 1]) {
    place(C, box(3.0, 0.1, 0.05, M.frame), 0.05, 0.42, s * 0.36)
    place(C, cylZ(0.12, 0.05, M.engine), FX, R, s * 0.45)
    place(C, cylZ(0.13, 0.08, M.engine), RX, R, s * 0.45)
  }
  for (const x of [1.45, 0.6, -0.3, -1.3]) place(C, box(0.05, 0.08, 0.72, M.frame), x, 0.42, 0)
  place(C, cylZ(0.04, 1.0, M.frame), FX, R, 0)
  place(C, cylZ(0.05, 1.0, M.frame), RX, R, 0)
  place(C, sphere(0.1, M.engine), RX, R, 0)
  C.add(rod(V3(FX + 0.12, R, -0.42), V3(FX + 0.12, R, 0.42), 0.012, M.steel))
  place(C, box(0.08, 0.06, 0.24, M.engine2), FX + 0.12, R + 0.04, 0)
  C.add(rod(V3(FX + 0.12, R + 0.04, 0), V3(1.42, 0.95, 0), 0.015, M.steel))

  const L = A[LAMPS]
  const arrow = glow(0xffb11a, 1.6, { emissiveMap: arrowTexture(), map: arrowTexture() })
  for (const s of [-1, 1]) {
    ex(place(L, box(0.04, 0.1, 0.16, M.lightW, 0.02), 1.69, 0.74, s * 0.45), 1.0, 0.3, 0).userData.part =
      '大灯LED'
    ex(place(L, box(0.04, 0.07, 0.07, M.lightA, 0.015), 1.69, 0.74, s * 0.6), 1.0, 0.3, 0).userData.part =
      '转向灯LED'
    const ab = ex(grp(L, -1.57, 1.9, s * 0.3), -0.7, 0.6, 0)
    place(ab, box(0.08, 0.2, 0.42, M.darker, 0.02))
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.17), arrow)
    face.scale.x = s
    place(ab, face, -0.042, 0, 0, 0, -PI / 2)
    ex(place(L, box(0.03, 0.24, 0.1, M.lightR, 0.015), -1.57, 1.15, s * 0.6), -0.7, 0.2, 0)
  }
  const beacon = ex(grp(L, 1.3, 1.98, 0), 0.45, 1.6, 0)
  place(beacon, cyl(0.08, 0.09, 0.04, M.darker))
  place(beacon, sphere(0.075, M.lightA, 16), 0, 0.05, 0)
  const wf = ex(segFrame(1.71, 0.9, 1.67, 1.84, 0.02), 0.9, 0.35, 0)
  wf.userData.part = '雨刷'
  wf.userData.shape = 'wiper'
  L.add(wf)
  windshieldWipers(wf, M, W, 1)

  const E = A[WORK]
  E.userData.dir = V3(-0.1, 0.55, 0)
  const brushes: THREE.Object3D[] = []
  const bristleMat = std(0xe9b23a, 0.7, 0.05)
  for (const s of [-1, 1]) {
    const arm = ex(grp(E), 0.85, 0, s * 0.25)
    arm.userData.shape = 'brush'
    arm.userData.part = '中边刷'
    arm.add(rod(V3(1.25, 0.4, s * 0.3), V3(1.6, 0.2, s * 0.52), 0.02, M.dark))
    const br = grp(arm, 1.62, 0.07, s * 0.53)
    place(br, cyl(0.07, 0.07, 0.08, M.darker), 0, 0.08, 0)
    place(br, cyl(0.04, 0.04, 0.1, M.engine2), 0, 0.16, 0)
    const N = 40
    const geo = new THREE.CylinderGeometry(0.005, 0.005, 0.22, 4)
    geo.translate(0, -0.11, 0)
    const inst = new THREE.InstancedMesh(geo, bristleMat, N)
    const mtx = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    for (let i = 0; i < N; i++) {
      const a = (i / N) * PI * 2
      e.set(0, a, 1.25 + (i % 3) * 0.05, 'YXZ')
      q.setFromEuler(e)
      mtx.compose(V3(Math.cos(a) * 0.05, 0.06, -Math.sin(a) * 0.05), q, V3(1, 1, 1))
      inst.setMatrixAt(i, mtx)
    }
    br.add(inst)
    br.userData.spin = -s * 4
    brushes.push(br)
  }
  const roller = ex(grp(E, 0.1, 0.17, 0), 0, -0.05, 0)
  roller.userData.shape = 'roller'
  roller.userData.part = '主动滚刷'
  place(roller, cylZ(0.07, 0.95, M.darker))
  {
    const N = 96
    const geo = new THREE.BoxGeometry(0.008, 0.1, 0.03)
    geo.translate(0, 0.1, 0)
    const inst = new THREE.InstancedMesh(geo, bristleMat, N)
    const mtx = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    for (let i = 0; i < N; i++) {
      const a = (i / 12) * PI * 2 + Math.floor(i / 12) * 0.25
      q.setFromAxisAngle(V3(0, 0, 1), a)
      mtx.compose(V3(0, 0, -0.44 + Math.floor(i / 12) * 0.12), q, V3(1, 1, 1))
      inst.setMatrixAt(i, mtx)
    }
    roller.add(inst)
  }
  roller.userData.spinZ = 5
  brushes.push(roller)
  const hopper = ex(grp(E, -0.95, 1.22, 0), -0.25, 0.12, 0)
  place(hopper, box(1.05, 1.1, 1.12, std(0x3f6f58, 0.5, 0.4), 0.04))
  place(hopper, box(1.08, 0.05, 1.15, M.dark, 0.02), 0, 0.56, 0)
  for (let i = 0; i < 3; i++) place(hopper, box(1.06, 0.03, 1.13, M.dark), 0, -0.3 + i * 0.3, 0)
  const wt = ex(grp(E, 0.38, 1.58, 0), 0.5, 0.3, 0)
  place(wt, box(0.5, 0.6, 1.1, std(0x3aa0ff, 0.15, 0.2, { transparent: true, opacity: 0.6 }), 0.05))
  place(wt, cyl(0.05, 0.05, 0.06, M.darker), 0, 0.33, 0.3)
  const fan = ex(grp(E, 0.3, 0.95, 0.2), 0.3, 0.5, 0.4)
  place(fan, cylZ(0.2, 0.14, M.engine2))
  place(fan, cylZ(0.08, 0.2, M.darker))
  E.add(
    tube(
      [
        [0.1, 0.26, -0.2],
        [0.05, 0.6, -0.25],
        [-0.3, 1.1, -0.2],
        [-0.5, 1.4, -0.1],
      ],
      0.07,
      M.hose,
    ),
  )
  const bat = ex(grp(E, -0.75, 0.5, 0), -0.1, -0.15, -0.6)
  bat.userData.shape = 'battery'
  place(bat, box(0.95, 0.16, 0.66, M.blue, 0.03))
  for (let i = 0; i < 6; i++) place(bat, box(0.12, 0.02, 0.6, M.darker), -0.38 + i * 0.152, 0.09, 0)
  ex(place(E, box(0.2, 0.14, 0.1, M.darker, 0.02), 0.6, 0.6, 0.35), 0.3, 0.2, 0.5)
  E.add(
    tube(
      [
        [0.6, 0.6, 0.3],
        [0.0, 0.52, 0.3],
        [-0.5, 0.52, 0.2],
      ],
      0.012,
      M.wire,
    ),
  )

  return finalize(root, A, {
    anchors: {
      [WHEELS]: A[WHEELS].children[1],
      [CHASSIS]: C.children[0],
      [WORK]: hopper,
      [LAMPS]: beacon,
      [POWER]: motor,
    },
    labelOff: {
      [SHELL]: [0, -60],
      [POWER]: [80, 70],
      [WHEELS]: [80, 60],
      [CHASSIS]: [-150, 90],
      [LAMPS]: [120, -40],
      [WORK]: [-160, -50],
    },
    spinners: brushes,
  })
}

// =====================================================================
// 4. 电动三轮保洁/清运车（覆盖 196 辆双桶/四桶/自卸/清运三轮车）
// =====================================================================
export function buildTricycle(opts: BuildModelOptions): BuiltVehicleModel {
  const M = baseMaterials({ paint: 0x0c625e, paint2: 0xf0f4f8, stripe: 0xf5b301, rim: 0xc8d0da })

  const { root, A } = makeAsm()
  const R = 0.23
  const TW = 0.11
  const FX = 1.02
  const RX = -0.68

  // 车身外壳：前挡风篷 + 座椅 + 后货箱
  A[SHELL].userData.dir = V3(0, 1.35, 0)
  const frontShell = ex(grp(A[SHELL]), 0.45, 0.25, 0)
  place(frontShell, box(0.45, 0.46, 0.52, M.paint, 0.05), 0.72, 0.65, 0)
  place(frontShell, fender(R + 0.04, 0.02, TW + 0.04, 0.2, PI - 0.1, M.paint), FX, R, 0)
  // 简易遮雨车篷 + 挡风玻璃
  place(
    frontShell,
    box(0.012, 0.68, 0.74, std(0x557386, 0.12, 0.36, { transparent: true, opacity: 0.48, depthWrite: false })),
    0.85,
    1.25,
    0,
    0,
    0,
    0.15,
  )
  place(frontShell, box(0.75, 0.05, 0.82, M.paint2, 0.02), 0.52, 1.6, 0)
  for (const s of [-1, 1]) {
    frontShell.add(rod(V3(0.82, 0.88, s * 0.36), V3(0.78, 1.58, s * 0.36), 0.015, M.darker))
    frontShell.add(rod(V3(0.2, 0.78, s * 0.36), V3(0.2, 1.58, s * 0.36), 0.015, M.darker))
    mirror(frontShell, M, V3(0.82, 1.22, s * 0.36), V3(0.9, 1.26, s * 0.5), [0.025, 0.14, 0.09])
  }
  place(frontShell, box(0.32, 0.1, 0.38, M.darker, 0.03), 0.32, 0.78, 0) // 坐垫
  place(frontShell, box(0.08, 0.28, 0.36, M.darker, 0.02), 0.18, 0.96, 0)

  trikeTrim(frontShell, M, opts.code)
  const cargo = ex(grp(A[SHELL]), -0.45, 0.22, 0)
  const isDump = opts.variant === 'dump' || opts.variant === 'cargo' || opts.variant === 'tank'
  const bedLen = 1.26
  const bedW = 0.96
  bedTrim(cargo, M, -0.62, 0.49, 0.507, bedLen, isDump ? 0.42 : 0.28)
  place(cargo, box(bedLen, 0.05, bedW, M.paint, 0.01), -0.62, 0.48, 0)
  for (const s of [-1, 1]) {
    place(
      cargo,
      box(bedLen, isDump ? 0.42 : 0.28, 0.04, M.paint, 0.01),
      -0.62,
      isDump ? 0.7 : 0.63,
      s * (bedW / 2),
    )
    place(cargo, fender(R + 0.04, 0.025, TW + 0.05, 0.15, PI - 0.15, M.darker), RX, R, s * 0.44)
  }
  place(cargo, box(0.04, isDump ? 0.42 : 0.28, bedW, M.paint, 0.01), -1.24, isDump ? 0.7 : 0.63, 0)
  place(cargo, box(0.04, 0.5, bedW, M.paint, 0.01), 0.0, 0.73, 0)
  const pl = plate(opts.code, M, '#1b4fd1', '#ffffff')
  pl.scale.set(0.6, 0.7, 1)
  place(cargo, pl, -1.265, 0.36, 0, 0, -PI / 2)

  // 动力与电驱
  A[POWER].userData.dir = V3(0, -0.15, 0.65)
  const motor = ex(grp(A[POWER], RX + 0.15, R + 0.04, 0), 0, 0.2, 0.45)
  motor.userData.shape = 'motor'
  place(motor, cylZ(0.085, 0.22, M.steel))
  for (let i = 0; i < 4; i++) place(motor, cylZ(0.09, 0.01, M.darker), 0, 0, -0.07 + i * 0.045)

  // 三轮：前单轮 + 后双轮
  ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 4, spokes: 6 }), FX, R, 0), 0.55, 0, 0)
  for (const s of [-1, 1]) {
    ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 4, spokes: 6 }), RX, R, s * 0.44), 0, 0, s * 0.55)
  }

  // 底盘/车架/前叉/车把/后桥
  const C = A[CHASSIS]
  for (const s of [-1, 1]) {
    place(C, box(1.38, 0.07, 0.04, M.frame), -0.45, 0.42, s * 0.22)
    leafSpring(C, M, RX, 0.34, s * 0.22, 0.55, 3)
    place(C, cylZ(0.09, 0.05, M.engine), RX, R, s * 0.34)
  }
  C.add(rod(V3(0.22, 0.42, 0), V3(0.75, 0.68, 0), 0.03, M.frame))
  C.add(rod(V3(FX, R, -0.08), V3(0.75, 0.92, -0.08), 0.016, M.chrome))
  C.add(rod(V3(FX, R, 0.08), V3(0.75, 0.92, 0.08), 0.016, M.chrome))
  C.add(rod(V3(0.75, 0.92, -0.28), V3(0.75, 0.92, 0.28), 0.014, M.darker)) // 车把
  place(C, cylZ(0.035, 0.86, M.frame), RX, R, 0)
  place(C, sphere(0.075, M.engine), RX, R, 0)

  // 灯具与雨刮
  const L = A[LAMPS]
  const hl = ex(grp(L, 0.94, 0.78, 0), 0.85, 0.25, 0)
  hl.userData.shape = 'light'
  place(hl, cylX(0.075, 0.06, M.darker))
  place(hl, cylX(0.065, 0.02, M.lightW), 0.03, 0, 0)
  for (const s of [-1, 1]) {
    ex(place(L, box(0.03, 0.06, 0.07, M.lightA, 0.01), 0.92, 0.78, s * 0.2), 0.8, 0.25, 0)
    ex(place(L, box(0.03, 0.07, 0.14, M.lightR, 0.01), -1.26, 0.46, s * 0.34), -0.6, 0.15, 0)
  }
  const wf = ex(segFrame(0.84, 0.95, 0.8, 1.52, 0.02), 0.65, 0.45, 0)
  wf.userData.shape = 'wiper'
  L.add(wf)
  windshieldWipers(wf, M, 0.65, 1)

  // 电气/作业总成：电池组 + 控制器 + 环卫垃圾桶（2 桶或 4 桶）
  const E = A[WORK]
  E.userData.dir = V3(-0.15, 0.6, 0)
  const bat = ex(grp(E, 0.32, 0.54, 0), 0, 0.3, -0.55)
  bat.userData.shape = 'battery'
  place(bat, box(0.38, 0.18, 0.34, M.blue, 0.02))
  place(bat, box(0.39, 0.02, 0.35, M.darker), 0, 0.1, 0)
  ex(place(E, box(0.14, 0.08, 0.1, M.steel, 0.01), 0.55, 0.56, 0.18), 0.2, 0.2, 0.4)
  E.add(
    tube(
      [
        [0.55, 0.56, 0.15],
        [0.25, 0.5, 0.1],
        [-0.45, 0.4, 0.05],
      ],
      0.01,
      M.wire,
    ),
  )

  if (!isDump) {
    const binGroup = ex(grp(E), -0.2, 0.45, 0)
    const cols = opts.variant === 'four_bin' ? [-0.36, -0.88] : [-0.62]
    for (const bx of cols) {
      for (const s of [-1, 1]) {
        const bz = s * 0.22
        bin(binGroup, M, bx, 0.798, bz, 0.425, 0.388)
      }
    }
  }

  return finalize(root, A, {
    anchors: {
      [WHEELS]: A[WHEELS].children[1],
      [CHASSIS]: C.children[0],
      [WORK]: bat,
      [LAMPS]: hl,
      [POWER]: motor,
    },
    labelOff: {
      [SHELL]: [0, -55],
      [POWER]: [70, 50],
      [WHEELS]: [70, 65],
      [CHASSIS]: [-120, 75],
      [LAMPS]: [105, -30],
      [WORK]: [-130, -45],
    },
  })
}

// =====================================================================
// 5. 电动四轮八桶车 / 六桶车 / 巡逻车
// =====================================================================
export function buildFourWheelBin(opts: BuildModelOptions): BuiltVehicleModel {
  const M = baseMaterials({
    paint: opts.variant === 'patrol' ? 0xe3e9ed : 0xe3e9ed,
    paint2: 0xf0f4f8,
    stripe: 0x16b8c4,
  })

  const { root, A } = makeAsm()
  const R = 0.26
  const TW = 0.14
  const W = 1.38
  const FX = 1.25
  const RX = -1.05

  A[SHELL].userData.dir = V3(0, 1.65, 0)
  const cab = ex(grp(A[SHELL]), 0.5, 0.2, 0)
  cab.add(
    extrudeProfile(
      [
        [0.82, 0.48],
        [1.74, 0.48],
        [1.76, 1.05],
        [1.56, 1.72],
        [0.88, 1.72],
        [0.82, 1.6],
      ],
      W,
      M.paint,
      0.04,
    ),
  )
  const ws = segFrame(1.76, 1.08, 1.56, 1.7, 0.055)
  cab.add(ws)
  place(ws, box(0.022, (ws.userData.len as number) + 0.045, W * 0.956, M.darker, 0.01))
  place(ws, box(0.01, ws.userData.len as number, W * 0.91, M.glass), 0.016)
  electricCab(cab, A[LAMPS], M, opts.code)
  for (const s of [-1, 1]) {
    const zz = s * (W / 2 + 0.004)
    place(
      cab,
      flatShape(
        [
          [0.96, 1.08],
          [1.66, 1.08],
          [1.5, 1.64],
          [0.96, 1.64],
        ],
        M.glass,
      ),
      0,
      0,
      zz + s * 0.002,
    )
    mirror(cab, M, V3(1.58, 1.28, s * 0.68), V3(1.68, 1.32, s * 0.85), [0.035, 0.18, 0.1])
    place(cab, fender(R + 0.05, 0.025, TW + 0.06, 0.15, PI - 0.15, M.dark), FX, R, s * 0.58)
  }
  place(cab, plate(opts.code, M, '#1b4fd1', '#ffffff'), 1.857, 0.533, 0, 0, PI / 2)

  const body = ex(grp(A[SHELL]), -0.4, 0.2, 0)
  if (opts.variant === 'patrol') {
    place(body, box(1.55, 0.45, W, M.paint, 0.04), -0.3, 0.72, 0)
    place(body, box(1.65, 0.06, W + 0.02, M.paint2, 0.02), -0.3, 1.72, 0)
    for (const s of [-1, 1]) {
      body.add(rod(V3(0.45, 0.9, s * 0.62), V3(0.45, 1.7, s * 0.62), 0.018, M.darker))
      body.add(rod(V3(-1.05, 0.9, s * 0.62), V3(-1.05, 1.7, s * 0.62), 0.018, M.darker))
      place(body, box(0.4, 0.1, 0.35, M.darker, 0.02), -0.35, 0.95, s * 0.25)
    }
  } else {
    bedTrim(body, M, -0.42, 0.54, 0.716, 2.15, 0.33)
    place(body, box(2.15, 0.06, W, M.paint, 0.01), -0.42, 0.52, 0)
    for (const s of [-1, 1]) {
      place(body, box(2.15, 0.32, 0.04, M.steel, 0.01), -0.42, 0.71, s * (W / 2))
      place(body, fender(R + 0.05, 0.025, TW + 0.06, 0.15, PI - 0.15, M.dark), RX, R, s * 0.58)
    }
    place(body, box(0.04, 0.32, W, M.steel, 0.01), -1.5, 0.71, 0)
  }
  place(body, plate(opts.code, M, '#1b4fd1', '#ffffff'), -1.53, 0.42, 0, 0, -PI / 2)

  // 驱动电机
  A[POWER].userData.dir = V3(0, -0.2, 0.7)
  const motor = ex(grp(A[POWER], RX + 0.25, R + 0.04, 0), 0, 0.2, 0.55)
  motor.userData.shape = 'motor'
  place(motor, cylZ(0.1, 0.26, M.steel))
  for (let i = 0; i < 4; i++) place(motor, cylZ(0.105, 0.012, M.darker), 0, 0, -0.09 + i * 0.06)

  // 四轮
  for (const s of [-1, 1]) {
    for (const x of [FX, RX])
      ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 4, spokes: 6 }), x, R, s * 0.6), 0, 0, s * 0.65)
  }

  // 底盘
  const C = A[CHASSIS]
  for (const s of [-1, 1]) {
    place(C, box(3.05, 0.1, 0.05, M.frame), 0.1, 0.42, s * 0.36)
    leafSpring(C, M, RX, 0.34, s * 0.36, 0.75, 4)
    place(C, cylZ(0.11, 0.04, M.steel), FX, R, s * 0.46)
    place(C, cylZ(0.12, 0.06, M.engine), RX, R, s * 0.46)
  }
  for (const x of [1.4, 0.4, -0.6, -1.35]) place(C, box(0.05, 0.08, 0.72, M.frame), x, 0.42, 0)
  place(C, cylZ(0.045, 1.05, M.frame), FX, R, 0)
  place(C, cylZ(0.055, 1.05, M.frame), RX, R, 0)
  place(C, sphere(0.09, M.engine), RX, R, 0)

  // 灯具与雨刮
  const L = A[LAMPS]
  for (const s of [-1, 1]) {
    ex(place(L, box(0.04, 0.1, 0.18, M.lightW, 0.02), 1.77, 0.72, s * 0.48), 1.1, 0.3, 0)
    ex(place(L, box(0.04, 0.07, 0.08, M.lightA, 0.015), 1.77, 0.72, s * 0.62), 1.1, 0.3, 0)
    ex(place(L, box(0.03, 0.09, 0.16, M.lightR, 0.01), -1.52, 0.46, s * 0.5), -0.8, 0.2, 0)
  }
  const roof = ex(grp(L, 1.18, 1.8, 0), 0.4, 1.65, 0)
  place(roof, box(0.178, 0.035, 0.759, M.dark, 0.015), 0, 0.022)
  for (const s of [-1, 1])
    place(
      roof,
      box(0.147, 0.046, 0.287, opts.variant === 'patrol' ? M.lightR : M.orange, 0.017),
      0,
      0.058,
      s * 0.209,
    )
  const wf = ex(segFrame(1.76, 1.08, 1.56, 1.7, 0.082), 0.85, 1.5, 0)
  wf.userData.shape = 'wiper'
  L.add(wf)
  windshieldWipers(wf, M, W, 1)

  // 电气/作业：电池包 + 8 桶（4x2）
  const E = A[WORK]
  E.userData.dir = V3(-0.15, 0.65, 0)
  const bat = ex(grp(E, 0.25, 0.38, 0), 0, -0.15, -0.65)
  bat.userData.shape = 'battery'
  place(bat, box(0.82, 0.18, 0.62, M.blue, 0.03))
  for (let i = 0; i < 4; i++) place(bat, box(0.16, 0.02, 0.56, M.darker), -0.28 + i * 0.19, 0.1, 0)
  E.add(
    tube(
      [
        [0.6, 0.42, 0.1],
        [-0.1, 0.42, 0.1],
        [-0.8, 0.36, 0.05],
      ],
      0.012,
      M.wire,
    ),
  )

  if (opts.variant === 'eight_bin' || opts.variant === 'six_bin') {
    const bins = ex(grp(E), -0.25, 0.5, 0)
    for (const bx of opts.variant === 'six_bin' ? [0.15, -0.42, -0.99] : [0.35, -0.15, -0.65, -1.15]) {
      for (const s of [-1, 1]) {
        bin(bins, M, bx, 0.843, s * 0.317, 0.443, 0.557)
      }
    }
  }

  return finalize(root, A, {
    anchors: {
      [WHEELS]: A[WHEELS].children[1],
      [CHASSIS]: C.children[0],
      [WORK]: bat,
      [LAMPS]: roof,
      [POWER]: motor,
    },
    labelOff: {
      [SHELL]: [0, -60],
      [POWER]: [80, 55],
      [WHEELS]: [70, 65],
      [CHASSIS]: [-130, 80],
      [LAMPS]: [110, -40],
      [WORK]: [-140, -45],
    },
  })
}

// =====================================================================
// 6. 两轮电瓶车 / 摩托车
// =====================================================================
export function buildTwoWheel(opts: BuildModelOptions): BuiltVehicleModel {
  const isMoto = opts.variant === 'motorcycle'
  const M = baseMaterials({ paint: isMoto ? 0x26344a : 0x1e6fd9, paint2: 0xf0f4f8 })
  const { root, A } = makeAsm()
  const R = 0.22
  const TW = 0.08
  const FX = 0.62
  const RX = -0.58

  A[SHELL].userData.dir = V3(0, 0.95, 0)
  const body = ex(grp(A[SHELL]), 0, 0.25, 0)
  place(body, box(0.32, 0.38, 0.28, M.paint, 0.05), 0.46, 0.66, 0, 0, 0, 0.25)
  place(body, box(0.56, 0.14, 0.3, M.darker, 0.03), 0.02, 0.34, 0)
  place(body, box(0.68, 0.12, 0.28, M.darker, 0.04), -0.34, 0.68, 0) // 坐垫
  place(body, box(0.45, 0.24, 0.26, M.paint, 0.05), -0.36, 0.52, 0)
  place(body, box(0.32, 0.24, 0.3, M.dark, 0.04), -0.78, 0.78, 0) // 尾箱
  for (const s of [-1, 1])
    mirror(body, M, V3(0.42, 0.95, s * 0.18), V3(0.45, 1.06, s * 0.26), [0.02, 0.09, 0.07])
  const pl = plate(opts.code, M, isMoto ? '#f5c518' : '#1b4fd1', isMoto ? '#111' : '#fff')
  pl.scale.set(0.45, 0.55, 1)
  place(body, pl, -0.82, 0.48, 0, 0, -PI / 2)

  // 动力
  A[POWER].userData.dir = V3(0, -0.1, 0.5)
  const pwr = ex(grp(A[POWER], isMoto ? -0.05 : RX, isMoto ? 0.38 : R, 0), 0, 0.15, 0.4)
  place(pwr, cylZ(isMoto ? 0.12 : 0.09, 0.16, M.engine2))

  // 两轮
  ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 4, spokes: 6 }), FX, R, 0), 0.45, 0, 0)
  ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 4, spokes: 6 }), RX, R, 0), -0.45, 0, 0)

  // 底盘/车架/前叉/链条
  const C = A[CHASSIS]
  C.add(rod(V3(FX, R, 0), V3(0.42, 0.95, 0), 0.022, M.chrome))
  C.add(rod(V3(0.42, 0.95, -0.24), V3(0.42, 0.95, 0.24), 0.014, M.darker))
  C.add(rod(V3(0.4, 0.65, 0), V3(0.05, 0.3, 0), 0.024, M.frame))
  C.add(rod(V3(0.05, 0.3, 0), V3(RX, R, 0), 0.022, M.frame))
  place(C, cylZ(0.075, 0.02, M.steel), FX, R, 0.05)
  place(C, cylZ(0.075, 0.02, M.steel), RX, R, 0.05)

  // 灯光
  const L = A[LAMPS]
  const hl = ex(grp(L, 0.62, 0.78, 0), 0.5, 0.2, 0)
  hl.userData.shape = 'light'
  place(hl, cylX(0.065, 0.05, M.darker))
  place(hl, cylX(0.055, 0.02, M.lightW), 0.025, 0, 0)
  ex(place(L, box(0.03, 0.06, 0.12, M.lightR, 0.01), -0.68, 0.64, 0), -0.45, 0.15, 0)

  // 电气/电池
  const E = A[WORK]
  E.userData.dir = V3(0, 0.45, -0.45)
  const bat = ex(grp(E, 0.0, 0.36, 0), 0, 0.2, -0.4)
  bat.userData.shape = 'battery'
  place(bat, box(0.32, 0.16, 0.2, M.blue, 0.02))
  E.add(
    tube(
      [
        [0.15, 0.4, 0],
        [-0.45, 0.32, 0],
      ],
      0.01,
      M.wire,
    ),
  )

  return finalize(root, A, {
    anchors: {
      [WHEELS]: A[WHEELS].children[0],
      [CHASSIS]: C.children[0],
      [WORK]: bat,
      [LAMPS]: hl,
      [POWER]: pwr,
    },
    labelOff: {
      [SHELL]: [0, -50],
      [POWER]: [65, 50],
      [WHEELS]: [65, 60],
      [CHASSIS]: [-110, 70],
      [LAMPS]: [95, -30],
      [WORK]: [-110, -40],
    },
  })
}

// =====================================================================
// 7. 乘用轿车 / 客车 / 厢式车
// =====================================================================
export function buildSedanVan(opts: BuildModelOptions): BuiltVehicleModel {
  const isVan = opts.variant === 'van' || opts.variant === 'bus'
  const isMini = opts.variant === 'mini'
  const M = baseMaterials({ paint: isMini ? 0x5ca4e6 : 0xe9eef5, stripe: 0xe3e9ed })
  const { root, A } = makeAsm()
  const R = 0.29
  const TW = 0.17
  const W = isMini ? 1.46 : 1.72
  const FX = isMini ? 0.95 : opts.variant === 'bus' ? 2.1 : 1.32
  const RX = isMini ? -0.95 : opts.variant === 'bus' ? -2.1 : -1.25

  A[SHELL].userData.dir = V3(0, 1.5, 0)
  const body = ex(grp(A[SHELL]), 0, 0.35, 0)
  const profile: [number, number][] = isVan
    ? [
        [RX - 0.65, 0.35],
        [FX + 0.65, 0.35],
        [FX + 0.7, 0.95],
        [FX + 0.45, 1.78],
        [RX - 0.6, 1.78],
        [RX - 0.68, 0.95],
      ]
    : isMini
      ? [
          [RX - 0.45, 0.35],
          [FX + 0.45, 0.35],
          [FX + 0.5, 0.85],
          [FX + 0.25, 1.48],
          [RX - 0.35, 1.48],
          [RX - 0.48, 0.85],
        ]
      : [
          [RX - 0.7, 0.35],
          [FX + 0.75, 0.35],
          [FX + 0.78, 0.82],
          [FX + 0.25, 0.94],
          [-0.15, 1.42],
          [RX - 0.2, 1.42],
          [RX - 0.65, 0.94],
        ]
  body.add(extrudeProfile(profile, W, M.paint, 0.05))
  const ws = isVan
    ? segFrame(FX + 0.69, 1, FX + 0.48, 1.715, 0.055)
    : isMini
      ? segFrame(FX + 0.49, 0.878, FX + 0.27, 1.43, 0.055)
      : segFrame(FX + 0.24, 0.958, -0.12, 1.4, 0.056)
  body.add(ws)
  place(ws, box(0.01, ws.userData.len as number, W * 0.84, M.glass))
  for (const s of [-1, 1]) {
    if (isVan) {
      const count = opts.variant === 'bus' ? 6 : 3
      const step = (FX - RX + 0.52) / count
      for (let i = 0; i < count; i++) {
        place(
          body,
          box(step - 0.06, 0.58, 0.02, M.darker, 0.01),
          RX - 0.26 + step * (i + 0.5),
          1.32,
          s * (W / 2 + 0.01),
        )
      }
      place(body, box(FX - RX + 1, 0.09, 0.018, M.stripe), 0, 0.84, s * (W / 2 + 0.01))
    } else place(body, box(1.2, 0.42, 0.01, M.glass), 0.1, 1.16, s * (W / 2 + 0.004))
    mirror(
      body,
      M,
      V3(FX * 0.65, 1.0, s * (W / 2)),
      V3(FX * 0.65, 1.04, s * (W / 2 + 0.14)),
      [0.04, 0.12, 0.16],
    )
  }
  place(body, plate(opts.code, M, '#1b4fd1', '#ffffff'), FX + 0.62, 0.48, 0, 0, PI / 2)
  place(body, plate(opts.code, M, '#1b4fd1', '#ffffff'), RX - 0.66, 0.54, 0, 0, -PI / 2)

  A[POWER].userData.dir = V3(1.1, 0.4, 0)
  const eng = grp(A[POWER], FX * 0.85, 0.66, 0)
  eng.userData.shape = 'engine'
  engineBlock(eng, M, 0.65)
  radiator(A[POWER], M, FX + 0.32, 0.66, 0.34, 0.6)

  for (const s of [-1, 1]) {
    for (const x of [FX, RX])
      ex(place(A[WHEELS], wheel(R, TW, M, { lugs: 5, spokes: 8 }), x, R, s * (W / 2 - 0.06)), 0, 0, s * 0.75)
  }

  const C = A[CHASSIS]
  for (const s of [-1, 1]) {
    place(C, box(FX - RX + 0.8, 0.09, 0.06, M.frame), (FX + RX) / 2, 0.36, s * 0.42)
    place(C, cylZ(0.14, 0.025, M.steel), FX, R, s * 0.52)
    place(C, cylZ(0.14, 0.025, M.steel), RX, R, s * 0.52)
  }
  place(C, cylZ(0.04, W - 0.25, M.frame), FX, R, 0)
  place(C, cylZ(0.045, W - 0.25, M.frame), RX, R, 0)
  C.add(rod(V3(FX - 0.1, 0.42, 0), V3(RX + 0.1, R, 0), 0.03, M.steel))

  const L = A[LAMPS]
  for (const s of [-1, 1]) {
    ex(place(L, box(0.05, 0.1, 0.22, M.lightW, 0.02), FX + 0.6, 0.68, s * (W * 0.35)), 1.0, 0.3, 0)
    ex(place(L, box(0.04, 0.1, 0.2, M.lightR, 0.02), RX - 0.62, 0.74, s * (W * 0.36)), -0.9, 0.25, 0)
  }
  const wf = ex(segFrame(FX + 0.35, 0.92, FX + 0.1, 1.4, 0.055), 0.8, 1.1, 0)
  wf.userData.shape = 'wiper'
  L.add(wf)
  windshieldWipers(wf, M, W)

  const E = A[WORK]
  E.userData.dir = V3(0, 0.4, -0.6)
  const bat = ex(grp(E, FX * 0.55, 0.72, -0.42), 0, 0.3, -0.5)
  bat.userData.shape = 'battery'
  place(bat, box(0.28, 0.18, 0.18, M.darker, 0.02))
  place(bat, box(0.29, 0.02, 0.19, M.blue), 0, 0.09, 0)
  E.add(
    tube(
      [
        [FX * 0.55, 0.7, -0.4],
        [0, 0.42, -0.3],
        [RX, 0.42, -0.3],
      ],
      0.01,
      M.wire,
    ),
  )

  return finalize(root, A, {
    anchors: {
      [WHEELS]: A[WHEELS].children[0],
      [CHASSIS]: C.children[0],
      [WORK]: bat,
      [LAMPS]: L.children[0],
      [POWER]: eng,
    },
    labelOff: {
      [SHELL]: [0, -55],
      [POWER]: [80, -40],
      [WHEELS]: [70, 65],
      [CHASSIS]: [-120, 80],
      [LAMPS]: [110, -35],
      [WORK]: [-130, -45],
    },
  })
}
