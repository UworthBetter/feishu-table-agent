import * as T from 'three'
import {
  box,
  canvasTexture,
  cylX,
  cylZ,
  extrudeProfile,
  place,
  rod,
  std,
  torus,
  V3,
  type BaseMaterials,
} from './kit'

// Cosmetic details stay attached to their parent. Only catalog-bound meshes can travel.
const sides = [-1, 1]
export function fleetMark(group: T.Group, id: string, x: number, y: number, z: number, length: number) {
  const map = canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = '#153345'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#21c2b1'
    for (let i = 0; i < 3; i++) {
      g.beginPath()
      g.moveTo(8 + i * 32, 104)
      g.lineTo(45 + i * 32, 24)
      g.lineTo(68 + i * 32, 24)
      g.lineTo(31 + i * 32, 104)
      g.fill()
    }
    g.fillStyle = '#f7faff'
    g.font = 'bold 78px "Microsoft YaHei", sans-serif'
    g.textBaseline = 'middle'
    g.textAlign = 'center'
    g.fillText(id, 317, 67, 346)
  })
  const decal = std(0xffffff, 0.43, 0.08, { map })
  for (const s of sides)
    place(
      group,
      new T.Mesh(new T.PlaneGeometry(length, length / 4), decal),
      x,
      y,
      s * z,
      0,
      s === 1 ? 0 : Math.PI,
    )
}

export function bin(group: T.Group, m: BaseMaterials, x: number, y: number, z: number, w: number, d: number) {
  const g = place(group, new T.Group(), x, y, z)
  // Tapered injection-moulded body, raised lid, reinforcing lip and grips.
  const green = std(0x126354, 0.38, 0.13),
    lid = std(0x17473f, 0.44, 0.12)
  const body = box(w, 0.57, d, green, 0.032)
  const pos = body.geometry.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const scale = 0.932 + pos.getY(i) * 0.245
    pos.setX(i, pos.getX(i) * scale)
    pos.setZ(i, pos.getZ(i) * scale)
  }
  body.geometry.computeVertexNormals()
  g.add(body)
  for (const yy of [0.215, 0.263]) place(g, box(w + 0.018, 0.018, d + 0.017, green, 0.007), 0, yy)
  place(g, box(w + 0.027, 0.042, d + 0.029, lid, 0.016), 0, 0.293)
  place(g, box(w - 0.046, 0.025, d - 0.045, lid, 0.012), 0, 0.318)
  for (const s of sides) {
    place(g, box(0.05, 0.044, d * 0.46, lid, 0.009), s * (w * 0.5), 0.28, 0)
    place(g, box(0.18, 0.024, 0.035, m.frame, 0.008), 0, 0.274, s * (d * 0.5 + 0.024))
    place(g, box(0.12, 0.022, 0.006, m.paint2), 0, 0.15, s * d * 0.495)
    for (const xx of [-w * 0.36, w * 0.36])
      place(g, box(0.015, 0.16, 0.015, green, 0.005), xx, 0.155, s * d * 0.483)
  }
}

export function bedTrim(
  parent: T.Group,
  m: BaseMaterials,
  x: number,
  y: number,
  z: number,
  len: number,
  height: number,
) {
  const n = Math.round(len / 0.39)
  for (const s of sides) {
    const g = place(parent, new T.Group(), x, y, z * s)
    for (const h of [0, height]) place(g, box(len + 0.018, 0.032, 0.039, m.engine2, 0.006), 0, h)
    for (let i = 0; i <= n; i++) {
      const xx = len * (i / n - 0.5)
      place(g, box(0.034, height, 0.023, m.rim, 0.004), xx, height / 2, s * 0.01)
      for (const yy of [0.038, height - 0.038]) place(g, cylZ(0.008, 0.01, m.dark, 8), xx, yy, s * 0.025)
      if (i === n) continue
      place(g, box(len / n - 0.042, 0.024, 0.008, i % 2 ? m.red : m.white), xx + len / n / 2, 0.038, s * 0.009)
      place(g, box(len / n - 0.072, 0.02, 0.009, m.hub, 0.004), xx + len / n / 2, height * 0.72, s * 0.008)
    }
    for (const a of [-0.39, 0.39]) {
      place(g, box(0.1, 0.055, 0.033, m.hub, 0.005), a * len, 0.001, s * 0.02)
      place(g, cylX(0.014, 0.126, m.chrome), a * len, 0.012, s * 0.04)
    }
  }
}

export function electricCab(cab: T.Group, lamps: T.Group, m: BaseMaterials, code: string) {
  const ink = m.darker
  const frost = std(0xd6e2e9, 0.23, 0.34)
  const band = std(0x007f8e, 0.26, 0.45)
  // Lower valance and stepped bumper. The registration plate sits proud of the grille.
  place(cab, box(0.15, 0.18, 1.414, ink, 0.038), 1.766, 0.494)
  place(cab, box(0.08, 0.049, 1.28, m.rim, 0.014), 1.805, 0.446)
  place(cab, box(0.075, 0.177, 0.76, m.dark, 0.027), 1.813, 0.707)
  for (let i = 0; i < 4; i++) place(cab, box(0.024, 0.012, 0.693, m.steel, 0.004), 1.852, 0.65 + 0.038 * i)
  place(cab, box(0.026, 0.056, 1.31, band, 0.009), 1.801, 0.937)
  place(cab, box(0.023, 0.017, 1.31, m.chrome, 0.004), 1.807, 0.895)
  place(cab, box(0.023, 0.041, 1.285, m.dark, 0.006), 1.805, 1.032)
  place(cab, box(0.821, 0.068, 1.441, frost, 0.03), 1.2, 1.757)
  for (let i = -3; i <= 3; i++) place(cab, box(0.51, 0.015, 0.035, frost, 0.007), 1.16, 1.795, i * 0.16)
  place(cab, box(0.086, 0.047, 1.37, m.frame, 0.018), 1.615, 1.718)
  for (const s of sides) {
    const z = 0.704 * s
    const frame = extrudeProfile(
      [
        [0.9, 1.025],
        [1.712, 1.025],
        [1.53, 1.677],
        [0.9, 1.677],
      ],
      0.014,
      ink,
      0.006,
    )
    place(cab, frame, 0, 0, z)
    place(
      cab,
      extrudeProfile(
        [
          [0.941, 1.063],
          [1.665, 1.063],
          [1.504, 1.64],
          [0.941, 1.64],
        ],
        0.012,
        m.glass,
        0.005,
      ),
      0,
      0,
      z + s * 0.012,
    )
    place(cab, box(0.02, 0.61, 0.017, ink), 1.092, 1.349, s * 0.728)
    place(cab, box(0.81, 0.031, 0.025, m.hub, 0.006), 1.309, 1.015, s * 0.713)
    for (const x of [0.895, 1.71]) place(cab, box(0.009, 0.529, 0.011, m.frame), x, 0.768, z)
    place(cab, box(0.816, 0.059, 0.012, band), 1.303, 0.94, z)
    place(cab, box(0.114, 0.033, 0.032, ink, 0.012), 0.997, 0.986, s * 0.718)
    place(cab, box(0.088, 0.015, 0.018, m.rim, 0.004), 0.994, 0.991, s * 0.739)
    place(cab, box(0.458, 0.041, 0.101, ink, 0.011), 1.016, 0.433, s * 0.672)
    for (let i = 0; i < 6; i++) place(cab, box(0.029, 0.014, 0.087, m.steel), 0.856 + i * 0.06, 0.457, s * 0.68)
    place(cab, box(0.048, 0.217, 0.283, ink, 0.022), 1.803, 0.706, s * 0.54)
    place(cab, box(0.041, 0.152, 0.235, m.rim, 0.019), 1.831, 0.712, s * 0.54)
    const light = place(lamps, new T.Group(), 1.863, 0.715, s * 0.54)
    light.userData.shape = 'light'
    for (const a of [-1, 1]) {
      place(light, cylX(0.053, 0.025, m.frame), 0, 0, a * 0.051)
      place(light, cylX(0.038, 0.029, m.lensW), 0.004, 0, a * 0.051)
      place(light, cylX(0.023, 0.033, m.lightW), 0.006, 0, a * 0.051)
      place(light, torus(0.043, 0.004, m.chrome), 0.014, 0, a * 0.051, 0, Math.PI / 2)
    }
    place(light, box(0.026, 0.024, 0.195, m.lightA, 0.006), -0.012, -0.086)
    place(cab, box(0.089, 0.029, 0.021, m.lightA, 0.009), 1.598, 0.836, s * 0.71)
    place(cab, box(0.625, 0.23, 0.123, m.hub, 0.023), 0.097, 0.36, s * 0.53)
    for (const a of [-1, 1])
      place(cab, box(0.032, 0.224, 0.135, m.steel, 0.006), 0.096 + a * 0.212, 0.36, s * 0.53)
    place(cab, box(0.044, 0.201, 0.18, m.rubber), -0.344, 0.282, s * 0.565)
    cab.add(rod(V3(1.678, 1.038, s * 0.698), V3(1.69, 1.253, s * 0.85), 0.009, m.hub))
  }
  fleetMark(cab, code, 1.29, 0.804, 0.714, 0.439)
}

export function trikeTrim(g: T.Group, m: BaseMaterials, code: string) {
  place(g, box(0.42, 0.052, 0.542, m.frame, 0.017), 0.736, 0.471)
  place(g, box(0.068, 0.112, 0.406, m.dark, 0.018), 0.953, 0.585)
  for (let i = 0; i < 4; i++) place(g, box(0.016, 0.009, 0.37, m.rim), 0.99, 0.548 + i * 0.024)
  place(g, box(0.53, 0.054, 0.61, m.frame, 0.013), 0.471, 0.437)
  place(g, box(0.786, 0.042, 0.86, m.frame, 0.019), 0.515, 1.573)
  place(g, box(0.802, 0.056, 0.87, m.paint2, 0.024), 0.52, 1.615)
  for (const s of sides) {
    place(g, box(0.394, 0.052, 0.018, m.stripe), 0.718, 0.724, 0.26 * s)
    place(g, box(0.346, 0.118, 0.024, m.frame, 0.009), 0.325, 0.641, 0.245 * s)
    place(g, box(0.339, 0.022, 0.064, m.chrome, 0.01), 0.568, 0.463, 0.296 * s)
    place(g, box(0.102, 0.056, 0.043, m.lightA, 0.017), 0.828, 1.614, 0.421 * s)
    g.add(rod(V3(0.943, 0.433, 0.165 * s), V3(0.846, 0.957, 0.154 * s), 0.014, m.steel))
    g.add(rod(V3(0.91, 0.94, 0.373 * s), V3(0.805, 1.568, 0.373 * s), 0.017, m.dark))
    g.add(rod(V3(0.182, 0.89, 0.24 * s), V3(0.467, 0.89, 0.24 * s), 0.014, m.chrome))
    g.add(rod(V3(0.467, 0.89, 0.24 * s), V3(0.506, 0.82, 0.24 * s), 0.014, m.chrome))
    g.add(rod(V3(0.75, 0.92, 0.208 * s), V3(0.71, 0.93, 0.342 * s), 0.022, m.rubber))
    place(g, cylZ(0.027, 0.024, m.steel), 1.02, 0.23, s * 0.099)
    place(g, box(0.049, 0.181, 0.14, m.rubber), -0.937, 0.204, s * 0.422)
  }
  fleetMark(g, code, 0.72, 0.614, 0.264, 0.315)
}
