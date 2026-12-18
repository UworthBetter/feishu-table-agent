import { partMesh } from './parts'
import * as T from 'three'
import { ASSEMBLIES } from './classify'
import {
  baseMaterials,
  box,
  cyl,
  cylX,
  cylZ,
  extrudeProfile,
  place,
  plate,
  rod,
  std,
  torus,
  tube,
  V3,
  wheel,
} from './kit'
import type { BuildModelOptions, BuiltVehicleModel } from './models'

// Local +X points forward. Shared chassis are scaled as one unit, including pick targets.
const [shell, power, wheels, chassis, lamps, work] = ASSEMBLIES
const sides = [-1, 1]

export function loader(opts: BuildModelOptions): BuiltVehicleModel {
  const root = new T.Group()
  const A = Object.fromEntries(ASSEMBLIES.map((n) => [n, place(root, new T.Group())])) as BuiltVehicleModel['A']
  const m = baseMaterials({ paint: 0xf1aa25, rim: 0xf0bb41 })
  const S = A[shell],
    E = A[work]
  place(A[chassis], box(3.3, 0.38, 1.34, m.frame, 0.08), 0, 0.73, 0)
  place(A[power], box(1.48, 1.06, 1.48, m.paint, 0.11), -1.34, 1.31, 0)
  place(S, box(1.36, 1.49, 1.38, m.paint, 0.055), -0.06, 1.97, 0)
  place(S, box(1.52, 0.13, 1.56, m.paint, 0.03), -0.06, 2.76, 0)
  place(S, box(1.42, 1.12, 1.41, m.dark, 0.04), -0.06, 2.08, 0)
  place(S, box(1.435, 1, 1.43, m.glass, 0.04), -0.06, 2.08, 0)
  place(A[power], cyl(0.058, 0.07, 0.8, m.frame), -1.51, 2.04, 0.44)
  place(A[lamps], cyl(0.08, 0.08, 0.14, m.lightA), -0.46, 2.89, 0)
  for (const s of sides) {
    for (const x of [-1.25, 1.18]) {
      place(A[wheels], wheel(0.65, 0.41, m, { heavy: true, lugs: 10 }), x, 0.65, s * 0.86)
      place(S, box(0.075, 1.22, 0.065, m.paint), x * 0.51, 2.09, s * 0.72)
    }
    for (let i = 0; i < 6; i++)
      place(A[power], box(0.65, 0.05, 0.04, m.dark), -1.56, 1.32 + i * 0.076, s * 0.74)
    place(A[lamps], box(0.08, 0.14, 0.22, m.lightW), 0.65, 2.6, s * 0.48)
    E.add(rod(V3(0.36, 1.64, 0.51 * s), V3(2.37, 0.5, 0.51 * s), 0.12, m.paint))
    E.add(rod(V3(0.73, 0.84, 0.36 * s), V3(1.5, 1, 0.36 * s), 0.075, m.chrome))
    E.add(rod(V3(0.73, 0.84, 0.36 * s), V3(1.1, 0.91, 0.36 * s), 0.095, m.dark))
    place(
      E,
      extrudeProfile(
        [
          [2.18, 1],
          [2.32, 0.07],
          [3.22, 0.08],
          [2.56, 0.84],
        ],
        0.055,
        m.paint,
        0.01,
      ),
      0,
      0,
      s * 1.08,
    )
  }
  place(E, box(0.13, 1, 2.18, m.paint), 2.27, 0.55, 0, 0, 0, 0.15)
  place(E, box(1.02, 0.12, 2.2, m.engine), 2.78, 0.09, 0)
  for (let i = 0; i < 7; i++) place(E, box(0.29, 0.09, 0.13, m.steel), 3.28, 0.07, -0.96 + i * 0.32)
  place(S, plate(opts.code, m, '#ffbc23', '#161616'), -2.1, 1.18, 0, 0, -Math.PI / 2)
  if (opts.variant === 'large') root.scale.set(1.16, 1.09, 1.15)
  return { root, A, spinners: [] }
}

export function fitBody(car: BuiltVehicleModel, key: string) {
  const { A, root } = car
  const S = A[shell],
    E = A[work]
  const m = baseMaterials(),
    green = std(0x098a82),
    gold = m.yellow
  if (key.startsWith('tricycle_')) {
    if (['tricycle_washer', 'tricycle_drain', 'tricycle_sprinkler'].includes(key)) {
      place(E, cylX(0.38, 1.06, m.white), -0.63, 1.01, 0)
      for (const x of [-0.96, -0.32]) place(E, cylX(0.39, 0.055, green), x, 1.01, 0)
      place(E, cyl(0.095, 0.095, 0.06, m.dark), -0.54, 1.4, 0)
      if (key === 'tricycle_sprinkler') place(E, cylZ(0.026, 1.28, m.steel), -1.36, 0.45, 0)
      else {
        for (let z = -0.2; z < 0.2; z += 0.038)
          place(E, torus(0.18, 0.02, key === 'tricycle_drain' ? gold : m.blue), -1.33, 0.85, z)
        place(E, cylZ(0.04, 0.54, m.chrome), -1.33, 0.85, 0)
      }
    } else if (key === 'tricycle_cart') {
      for (const z of [-0.48, 0.48]) place(S, box(1.32, 0.055, 0.06, green), -0.63, 1.06, z)
    } else if (key === 'tricycle_dump') {
      for (const z of [-0.5, 0.5])
        for (let i = 0; i < 4; i++) place(S, box(0.05, 0.44, 0.04, m.steel), -1.18 + i * 0.37, 0.71, z)
      E.add(rod(V3(-1.14, 0.42, 0), V3(-0.25, 0.54, 0), 0.055, gold))
    }
  }
  if (key.startsWith('four_wheel_')) {
    const isBin = key.endsWith('_bin')
    if (isBin || key === 'four_wheel_cargo') {
      place(E, box(0.06, 0.6, 1.32, m.engine2, 0.01), -1.59, 0.86, 0).userData.part = '液压尾板(不含油缸)'
      for (const s of sides) {
        const ram = place(E, partMesh('ram'), -1.385, 0.62, 0.54 * s, 0, 0, Math.atan2(0.48, -0.47))
        ram.scale.setScalar(0.657)
        ram.userData.part = '尾板油缸'
        const pin = place(E, partMesh('pin'), -1.62, 0.86, 0.54 * s, Math.PI / 2)
        pin.scale.setScalar(0.23)
        pin.userData.part = '尾板油缸插销'
        const bracket = place(E, partMesh('mount'), -1.15, 0.348, 0.54 * s)
        bracket.scale.setScalar(0.236)
        bracket.userData.part = '尾板油缸底座'
        place(E, box(0.06, 0.6, 0.06, m.steel), -1.64, 0.86, s * 0.54)
        if (!isBin) place(E, box(0.42, 0.05, 0.08, green), -1.78, 0.68, 0.45 * s)
      }
    } else for (const s of sides) place(S, box(2.12, 0.44, 0.06, m.paint, 0.02), -0.42, 1.05, s * 0.69)
  }
  if (key === 'sweeper_electric') root.scale.set(1.12, 1.06, 1)
  if (key === 'water_sprinkler') {
    for (const s of sides) E.add(rod(V3(-4.44, 0.76, s * 0.8), V3(-4.68, 0.59, s * 1.55), 0.045, m.steel))
    place(E, cylZ(0.085, 2.84, m.paint), -4.57, 0.84, 0)
  }
  if (key === 'van_special') place(S, box(0.34, 0.13, 1.06, m.blue, 0.04), 0.9, 1.87, 0)
  if (key === 'sedan_mini') {
    A[power].clear()
    place(A[power], box(1.5, 0.13, 1.14, m.engine, 0.04), 0, 0.32, 0)
    place(A[power], cylZ(0.16, 0.54, m.steel), 0.94, 0.42, 0)
  }
  return car
}

// Interchangeable work bodies on the light/medium truck frame.
export function truckBody(car: BuiltVehicleModel, key: string) {
  const { A, root } = car
  const S = A[shell],
    E = A[work],
    cargo = S.children[1]
  const m = baseMaterials(),
    green = std(0x118e87),
    silver = m.paint2
  const compactor = ['garbage_compactor', 'electric_compactor', 'food_waste'].includes(key)
  const sweep = ['sweeper_truck', 'wash_sweeper'].includes(key)
  const covered =
    key.startsWith('special_') ||
    key.startsWith('work_') ||
    ['refuse_transfer', 'box_truck_light', 'maintenance_truck'].includes(key)
  if (key === 'tow_truck' || sweep || covered || compactor) {
    cargo.clear()
    place(cargo, box(3.86, 0.12, 1.99, m.frame), -0.83, 0.91, 0)
    E.children[0].visible = false
  }
  if (compactor) {
    const tint = key === 'electric_compactor' ? green : m.blue
    const body = extrudeProfile(
      [
        [-2.07, 0.98],
        [1.03, 0.98],
        [0.92, 2.64],
        [-1.88, 2.64],
        [-2.22, 1.56],
      ],
      1.93,
      silver,
      0.04,
    )
    cargo.add(body)
    cargo.add(
      extrudeProfile(
        [
          [-2.95, 0.63],
          [-2.24, 0.65],
          [-1.89, 2.61],
          [-2.44, 2.42],
          [-2.9, 1.72],
        ],
        1.92,
        tint,
        0.045,
      ),
    )
    for (const s of sides) {
      place(cargo, box(2.93, 0.22, 0.025, tint), -0.55, 1.43, s * 0.98)
      for (const x of [-1.55, -0.8, -0.05, 0.7])
        place(cargo, box(0.07, 1.05, 0.04, m.steel), x, 2.07, s * 0.99, 0, 0, -0.14)
      E.add(rod(V3(-1.53, 2.49, s), V3(-2.7, 1.14, s), 0.061, m.yellow))
      place(E, box(0.4, 0.08, 0.11, m.yellow), -3.08, 0.78, s * 0.51)
    }
    place(E, box(0.09, 0.75, 1.4, m.dark), -2.97, 1.1, 0)
    if (key === 'food_waste') place(E, box(0.85, 1.14, 0.36, green, 0.045), 0.42, 1.49, -1.14)
    if (key === 'electric_compactor') {
      A[power].clear()
      place(A[power], box(1.42, 0.43, 1.65, m.blue, 0.04), 0.08, 0.63, 0)
    }
  } else if (sweep || covered) {
    const work = key.startsWith('work_') || key === 'maintenance_truck'
    const h = sweep ? 1.41 : work ? 1.04 : 1.65
    const tint = sweep ? green : work ? m.orange : m.blue
    place(cargo, box(3.71, h, 1.9, silver, 0.075), -0.83, 0.97 + h / 2, 0)
    for (const s of sides) {
      place(cargo, box(3.61, 0.21, 0.035, tint), -0.83, 1.24, s * 0.96)
      for (let i = 0; i < 4; i++)
        place(cargo, box(0.028, h - 0.17, 0.03, m.engine2), -2.32 + i * 0.93, 0.97 + h / 2, s * 0.965)
      if (sweep) {
        E.add(rod(V3(0.61, 0.79, s * 0.74), V3(0.85, 0.25, s * 1.12), 0.047, m.frame))
        place(E, cyl(0.27, 0.42, 0.18, m.darker, 42), 0.85, 0.13, s * 1.12)
        place(E, cyl(0.29, 0.29, 0.065, m.yellow), 0.85, 0.25, s * 1.12)
        for (let i = 0; i < 32; i++) {
          const a = (i * Math.PI) / 16
          E.add(
            rod(
              V3(0.85 + 0.26 * Math.cos(a), 0.21, s * 1.12 + 0.26 * Math.sin(a)),
              V3(0.85 + 0.44 * Math.cos(a), 0.025, s * 1.12 + 0.44 * Math.sin(a)),
              0.014,
              m.engine,
            ),
          )
        }
        E.add(
          tube(
            [
              [0.17, 0.21, 0.87 * s],
              [-0.21, 0.53, 1.07 * s],
              [-0.41, 1.68, 1.03 * s],
              [-0.41, 1.83, 0.88 * s],
            ],
            0.087,
            m.dark,
          ),
        )
      }
    }
    if (key === 'wash_sweeper') place(E, cylZ(0.055, 2.36, m.steel), 3.15, 0.43, 0)
    if (work) place(E, box(0.49, 0.15, 1.12, m.orange, 0.05), -0.13, 2.1, 0)
    if (key === 'refuse_transfer') place(E, box(0.18, 1.55, 1.66, green, 0.03), -2.75, 1.76, 0)
  } else if (key === 'tow_truck') {
    place(E, box(4.42, 0.13, 1.97, m.steel), -1.13, 1.09, 0, 0, 0, 0.055)
    for (const s of sides) place(E, box(4.41, 0.1, 0.1, m.yellow), -1.13, 1.21, s * 0.95, 0, 0, 0.055)
    place(E, cylZ(0.19, 1.17, m.frame), 0.73, 1.45, 0)
  } else if (key === 'pickup_truck') {
    cargo.scale.set(0.92, 0.92, 0.91)
    cargo.position.x = 0.09
    S.children[0].scale.y = 0.87
    place(S, box(0.86, 0.46, 1.71, m.paint, 0.09), 3.18, 0.96, 0)
    root.scale.set(0.86, 0.9, 0.94)
  } else if (key === 'flatbed_truck_light') cargo.scale.y = 0.8
  else if (key === 'dump_truck_heavy') {
    for (const s of sides) {
      place(A[wheels], wheel(0.36, 0.38, m, { heavy: true }), -1.81, 0.36, s * 0.78)
      place(cargo, box(3.86, 0.43, 0.06, m.engine2), -0.83, 1.72, s * 0.98)
    }
  } else if (key === 'farm_dump') {
    for (const s of sides) place(cargo, box(3.86, 0.25, 0.06, green), -0.83, 1.64, s * 0.98)
  }
  if (key.endsWith('medium')) root.scale.set(1.12, 1.1, 1.05)
  if (key.endsWith('heavy')) root.scale.set(1.26, 1.17, 1.12)
  return car
}
