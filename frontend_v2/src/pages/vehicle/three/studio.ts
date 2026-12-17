import * as T from 'three'
import { V3, canvasTexture, place } from './kit'
import type { BuiltVehicleModel } from './models'
import { ASSEMBLIES } from './classify'

// Soft contact footprint below the chassis, with separate patches at each tire.
export function lightStudio(scene: T.Scene, car: BuiltVehicleModel, bounds: T.Box3) {
  const center = bounds.getCenter(V3()),
    size = bounds.getSize(V3()),
    span = Math.max(size.x, size.z)
  const key = new T.DirectionalLight(0xfff0d9, 2.45)
  key.position.copy(center).addScaledVector(V3(0.5, 1, -0.32), span)
  key.target.position.copy(center)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  const r = span * 0.78
  Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.05, far: span * 3 })
  key.shadow.normalBias = span * 0.0018
  key.shadow.bias = -0.00025
  key.shadow.radius = 3
  const rim = new T.DirectionalLight(0xc9e7ff, 3.35)
  rim.position.set(-4, 3, 4)
  scene.add(key, key.target, rim, new T.HemisphereLight(0xe0edff, 0x735d4e, 0.84))
  const floor = new T.Mesh(
    new T.PlaneGeometry(span * 3, span * 3),
    new T.ShadowMaterial({ color: 0x03080f, opacity: 0.31, depthWrite: false }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(center.x, bounds.min.y - 0.002, center.z)
  floor.receiveShadow = true
  scene.add(floor)
  const footprint = canvasTexture(256, 256, (ctx) => {
    const sh = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
    sh.addColorStop(0, '#000000')
    sh.addColorStop(0.47, '#000000ad')
    sh.addColorStop(0.8, '#0000002a')
    sh.addColorStop(1, '#00000000')
    ctx.fillStyle = sh
    ctx.fillRect(0, 0, 256, 256)
  })
  function patch(x: number, z: number, w: number, d: number, opacity: number) {
    const m = new T.MeshBasicMaterial({
      color: 0x020810,
      map: footprint,
      transparent: true,
      depthWrite: false,
      opacity,
      toneMapped: false,
    })
    place(scene, new T.Mesh(new T.PlaneGeometry(w, d), m), x, bounds.min.y, z, -Math.PI / 2)
  }
  patch(center.x, center.z, size.x * 1.49, size.z * 1.69, 0.84)
  for (const wheel of car.A[ASSEMBLIES[2]].children) {
    const p = wheel.getWorldPosition(V3()),
      radius = wheel.userData.radius
    if (radius && p.y < radius * 1.5) patch(p.x, p.z, radius * 2.2, radius * 1.16, 0.96)
  }
  car.root.traverseVisible((o) => {
    if (!(o as T.Mesh).isMesh) return
    const m = (o as T.Mesh).material as T.MeshStandardMaterial
    o.castShadow = !m.transparent
    o.receiveShadow = true
  })
  return key
}

// Project individual mesh bounds, avoiding the empty corners of the combined box.
export function framePoints(root: T.Group) {
  const points: T.Vector3[] = []
  root.traverseVisible((o) => {
    const m = o as T.Mesh
    if (!m.isMesh || (m as T.InstancedMesh).isInstancedMesh) return
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
    const { min, max } = m.geometry.boundingBox!
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y])
        for (const z of [min.z, max.z]) {
          points.push(V3(x, y, z).applyMatrix4(m.matrixWorld))
        }
  })
  return points
}
export function framing(
  points: T.Vector3[],
  camera: T.PerspectiveCamera,
  center: T.Vector3,
  dir: T.Vector3,
  width: number,
) {
  const target = center.clone()
  const right = V3()
      .crossVectors(V3(0, 1, 0), dir)
      .normalize(),
    up = V3().crossVectors(dir, right)
  const tan = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
  const narrow = camera.aspect < 1.15
  let distance = width * 2.5
  const delta = V3()
  for (let n = 0; n < 6; n++) {
    let l = Infinity,
      r = -Infinity,
      b = Infinity,
      t = -Infinity
    for (const p of points) {
      delta.copy(p).sub(target)
      const depth = (distance - delta.dot(dir)) * tan
      const x = delta.dot(right) / (depth * camera.aspect),
        y = delta.dot(up) / depth
      l = Math.min(l, x)
      r = Math.max(r, x)
      b = Math.min(b, y)
      t = Math.max(t, y)
    }
    target.addScaledVector(right, ((r + l) * distance * tan * camera.aspect) / 2)
    target.addScaledVector(up, ((t + b) / 2 - 0.005) * distance * tan)
    distance *= Math.max((r - l) / (narrow ? 1.79 : 1.66), (t - b) / (narrow ? 1.1 : 1.25))
  }
  return { target, distance }
}
