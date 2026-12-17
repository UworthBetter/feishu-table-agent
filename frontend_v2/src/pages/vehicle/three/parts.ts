import * as T from 'three'
import type { Shape } from '../catalog'
import { baseMaterials, box, cyl, cylX, cylZ, place, rod, torus, tube, V3 } from './kit'

// Each root represents exactly one name in the selected catalog. Surface details
// (tread, cooling ribs, contacts...) never become independently selectable items.
export function partMesh(shape: Shape) {
  const g = new T.Group(),
    m = baseMaterials()
  const steel = m.steel,
    dark = m.dark,
    silver = m.rim,
    gold = m.copper
  function radial(n: number, r: number, make: () => T.Mesh, z = 0) {
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * Math.PI) / n
      place(g, make(), r * Math.cos(a), r * Math.sin(a), z, 0, 0, a)
    }
  }
  switch (shape) {
    case 'mount':
      place(g, box(0.85, 0.09, 0.46, steel, 0.02), 0, -0.18)
      for (const z of [-0.14, 0.14]) {
        place(g, box(0.36, 0.26, 0.07, m.engine2, 0.025), 0, -0.01, z)
        place(g, torus(0.135, 0.051, silver), 0, 0.13, z)
      }
      break
    case 'pin':
      place(g, cyl(0.082, 0.082, 0.78, steel))
      place(g, cyl(0.132, 0.132, 0.035, silver), 0, 0.4)
      place(g, cylZ(0.024, 0.18, dark), 0, -0.31)
      g.rotation.z = 0.87
      break
    case 'tire':
      place(g, torus(0.395, 0.116, m.tire, 64))
      for (const s of [-1, 1]) {
        place(g, torus(0.39, 0.012, m.lug, 64), 0, 0, s * 0.115)
        radial(38, 0.498, () => box(0.044, 0.05, 0.125, m.lug, 0.004).rotateX(0.4 * s), s * 0.05)
      }
      break
    case 'tube':
    case 'seal':
    case 'belt':
      place(g, torus(0.39, shape === 'tube' ? 0.084 : 0.036, m.rubber, 56))
      if (shape === 'belt') g.scale.y = 0.47
      break
    case 'rim':
    case 'gear':
    case 'bearing':
    case 'brake':
      place(g, cylZ(0.4, 0.14, shape === 'gear' ? steel : silver, 48))
      place(g, cylZ(0.32, 0.148, dark, 48))
      place(g, cylZ(0.14, 0.21, m.hub))
      place(g, torus(0.39, 0.028, m.chrome), 0, 0, 0.072)
      if (shape === 'rim') radial(7, 0.225, () => box(0.23, 0.064, 0.16, silver, 0.01))
      if (shape === 'bearing') radial(12, 0.23, () => new T.Mesh(new T.SphereGeometry(0.057), m.chrome), 0.066)
      if (shape === 'gear') {
        radial(24, 0.412, () => box(0.12, 0.055, 0.136, steel, 0.005))
        radial(6, 0.22, () => cylZ(0.052, 0.17, gold))
      }
      if (shape === 'brake') {
        place(g, cylZ(0.35, 0.155, steel))
        radial(18, 0.28, () => cylZ(0.014, 0.17, dark))
        place(g, box(0.18, 0.39, 0.25, m.red, 0.045), 0.32, 0.04, 0.05, 0, 0, 0.18)
      }
      break
    case 'bolt':
    case 'nozzle':
      place(g, cyl(0.15, 0.15, 0.14, shape === 'bolt' ? steel : gold, 6), 0, 0.25)
      place(g, cyl(0.081, 0.081, 0.56, steel))
      for (let i = 0; i < 10; i++) place(g, cyl(0.092, 0.084, 0.015, silver), 0, i * 0.032 - 0.27)
      if (shape === 'nozzle') place(g, cyl(0.046, 0.1, 0.23, gold), 0, 0.415)
      g.rotation.z = -0.74
      break
    case 'filter':
      place(g, cyl(0.27, 0.27, 0.61, m.filterOrange))
      for (let i = 0; i < 48; i++) {
        const a = (i * Math.PI) / 24
        place(g, box(0.019, 0.56, 0.03, m.yellow), 0.272 * Math.sin(a), 0, 0.272 * Math.cos(a), 0, a)
      }
      for (const s of [-1, 1]) place(g, cyl(0.296, 0.296, 0.056, steel), 0, s * 0.31)
      place(g, cyl(0.134, 0.134, 0.07, dark), 0, 0.323)
      break
    case 'battery':
    case 'controller':
      place(g, box(0.84, 0.54, 0.44, shape === 'battery' ? dark : steel, 0.046))
      if (shape === 'controller') {
        for (let x = -0.34; x < 0.36; x += 0.066) place(g, box(0.027, 0.48, 0.09, silver), x, 0, 0.23)
        for (let y = -0.14; y < 0.15; y += 0.09) place(g, box(0.12, 0.06, 0.19, dark), -0.44, y, 0.03)
      } else {
        place(g, box(0.86, 0.07, 0.46, m.blue, 0.018), 0, 0.27)
        for (const s of [-1, 1])
          place(g, cyl(0.055, 0.061, 0.08, s === 1 ? m.red : silver), s * 0.29, 0.34, 0.11)
        place(g, box(0.49, 0.18, 0.011, m.white), 0, 0.024, 0.225)
      }
      break
    case 'motor':
    case 'pump':
    case 'engine':
      if (shape === 'engine') {
        place(g, box(0.73, 0.56, 0.47, m.engine, 0.04))
        for (let i = 0; i < 4; i++) place(g, cyl(0.08, 0.08, 0.18, steel), -0.27 + i * 0.18, 0.31, 0)
        place(g, cylZ(0.14, 0.11, dark), -0.17, -0.07, 0.26)
      } else {
        place(g, cylX(0.235, 0.61, m.engine))
        for (let i = 0; i < 10; i++) place(g, cylX(0.254, 0.025, steel), -0.28 + i * 0.056)
        place(g, cylX(0.21, 0.11, silver), 0.33)
        place(g, cylX(0.066, 0.25, gold), 0.46)
        if (shape === 'pump') {
          place(g, cyl(0.078, 0.083, 0.23, m.blue), -0.14, 0.3)
          place(g, cyl(0.122, 0.122, 0.04, silver), -0.14, 0.42)
          place(g, box(0.5, 0.07, 0.44, m.frame, 0.016), 0, -0.26)
        }
      }
      break
    case 'ram':
    case 'shaft':
      place(g, cylX(0.082, 0.9, m.chrome))
      place(g, cylX(0.13, 0.5, shape === 'ram' ? m.orange : steel), -0.17)
      for (const s of [-1, 1]) place(g, torus(0.092, 0.035, steel), s * 0.51)
      g.rotation.z = 0.36
      break
    case 'light':
      place(g, cylZ(0.32, 0.34, dark))
      place(g, cylZ(0.282, 0.035, m.lightW), 0, 0, 0.175)
      place(g, torus(0.3, 0.036, silver), 0, 0, 0.19)
      break
    case 'hose':
      g.add(
        tube(
          [
            [-0.47, 0.21, 0],
            [-0.13, 0.21, 0.12],
            [0.06, -0.2, 0.04],
            [0.44, -0.21, -0.05],
          ],
          0.057,
          dark,
        ),
      )
      for (const s of [-1, 1]) place(g, cylX(0.084, 0.14, gold, 6), s * 0.46, -s * 0.21, s > 0 ? -0.05 : 0)
      break
    case 'spring':
      g.add(
        tube(
          Array.from(
            { length: 141 },
            (_, i) =>
              [0.19 * Math.cos(i * 0.36), i * 0.006 - 0.42, 0.19 * Math.sin(i * 0.36)] as [
                number,
                number,
                number,
              ],
          ),
          0.028,
          m.yellow,
          160,
        ),
      )
      break
    case 'brush':
      place(g, cyl(0.35, 0.35, 0.085, m.blue), 0, 0.19)
      for (let i = 0; i < 60; i++) {
        const a = (i * Math.PI) / 30
        g.add(
          rod(
            V3(0.31 * Math.cos(a), 0.15, 0.31 * Math.sin(a)),
            V3(0.5 * Math.cos(a), -0.18, 0.5 * Math.sin(a)),
            0.022,
            dark,
          ),
        )
      }
      break
    case 'roller':
      place(g, cylX(0.056, 1.12, m.steel))
      for (let i = 0; i < 20; i++) place(g, cylX(0.21, 0.034, i % 2 ? m.blue : dark), i * 0.044 - 0.42)
      break
    case 'wiper':
      place(g, box(1, 0.04, 0.05, m.rubber))
      g.add(
        tube(
          [
            [-0.46, 0.025, 0],
            [0, 0.11, 0],
            [0.46, 0.025, 0],
          ],
          0.022,
          steel,
        ),
      )
      place(g, box(0.15, 0.08, 0.08, dark), 0, 0.12)
      break
    case 'mirror':
      place(g, box(0.48, 0.65, 0.12, dark, 0.053), 0, 0.14)
      place(g, box(0.42, 0.6, 0.06, m.steel, 0.029), 0, 0.14, 0.051)
      g.add(rod(V3(0, 0, -0.04), V3(0.34, -0.44, -0.14), 0.035, steel))
      break
    case 'fan':
      place(g, cylZ(0.112, 0.2, dark))
      radial(7, 0.27, () => box(0.38, 0.15, 0.036, silver, 0.015).rotateX(0.54))
      break
    case 'radiator':
    case 'panel':
      place(g, box(0.87, 0.63, 0.09, steel, 0.034))
      for (let i = 0; i < (shape === 'radiator' ? 19 : 4); i++)
        place(g, box(0.03, 0.58, 0.03, dark), -0.39 + i * (shape === 'radiator' ? 0.043 : 0.26), 0, 0.05)
      break
  }
  const size = new T.Box3().setFromObject(g).getSize(V3())
  g.scale.multiplyScalar(0.93 / Math.max(size.x, size.y, size.z))
  return g
}
