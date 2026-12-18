import * as T from 'three'
import { fitsWheel, type Part } from '../catalog'
import { type AssemblyName } from './classify'
import { partMesh } from './parts'
import { V3 } from './kit'

export type Surface = {
  mesh: T.Mesh
  asm: AssemblyName
  slot: string
  base: T.MeshStandardMaterial
  owner: T.Object3D
}

// Shape families alone are insufficient: a window motor must never remove the drivetrain.
const detachable: Record<string, RegExp> = {
  mirror: /^(?:装载机|原装汽车专用)?(?:反光镜|后视镜|倒车镜)$/,
  tire: /轮胎|外胎|真空胎|直空胎/,
  rim: /钢圈|轮毂/,
  motor: /^(主电机|电机)$/,
  battery: /^(?:骆驼|水)?电(?:池|瓶)(?:组)?$/,
  light: /^(?:LED)?大灯总成$/,
  filter: /^(?:装载机)?机油滤芯/,
  wiper: /^雨刮器总成$/,
  engine: /^发动机(?:总成)?$/,
  brush: /^(?:边刷|扫刷|扫盘)$/,
  roller: /^滚刷$/,
}
export function eligible(s: Surface, p: Part, slot: string | null) {
  if (s.asm !== p.assembly || (s.slot && slot && !s.slot.includes(slot)) || !fitsWheel(p, s.slot)) return false
  if (s.mesh.userData.part) return s.mesh.userData.part === p.name
  return !!p.shape && p.shape === s.mesh.userData.shape && !!detachable[p.shape]?.test(p.name)
}

// Find a minimum-length set of leaders without assigning two items the same destination.
// The inspection plane is established once. Orbiting then exposes true depth.
function locate(points: T.Vector3[], aspect: number) {
  const compact = aspect < 1.13
  const slots = [-1, 1].flatMap((sign) =>
    [0.435, 0.006, -0.424].map(
      (y) => new T.Vector3(sign * (Math.abs(y) < 0.1 ? 0.783 : 0.716), y + (compact ? 0.027 : 0), 0),
    ),
  )
  let best: number[] = [],
    cost = Infinity
  function search(chosen: number[], sum: number) {
    if (sum >= cost) return
    if (chosen.length === points.length) {
      cost = sum
      best = [...chosen]
      return
    }
    const a = points[chosen.length]
    slots.forEach((b, i) => {
      if (chosen.includes(i)) return
      chosen.push(i)
      search(chosen, sum + (a.x - b.x) ** 2 + (a.y - b.y) ** 2)
      chosen.pop()
    })
  }
  search([], 0)
  return best.map((i) => slots[i])
}

export function prepareExplosion(
  items: Part[],
  surfaces: Surface[],
  slot: string | null,
  camera: T.PerspectiveCamera,
  center: T.Vector3,
  width: number,
  targetDistance: number,
  container: T.Group,
  host: HTMLElement,
  pick: (p: Part) => void,
) {
  const taken = new Set<T.Mesh>()
  const front = camera.getWorldDirection(V3()).negate()
  const right = V3().setFromMatrixColumn(camera.matrixWorld, 0)
  const up = V3().setFromMatrixColumn(camera.matrixWorld, 1)
  const hh = targetDistance * Math.tan(T.MathUtils.degToRad(camera.fov / 2))
  const hw = hh * camera.aspect
  const anchor = (s: Surface) => new T.Box3().setFromObject(s.mesh).getCenter(V3())
  const entries = items.map((item) => {
    const local = surfaces.filter(
      (s) => s.asm === item.assembly && (!slot || !s.slot || s.slot.includes(slot)) && fitsWheel(item, s.slot),
    )
    const matches = local.filter((s) => !taken.has(s.mesh) && eligible(s, item, slot))
    const nearest = matches.sort((a, b) => anchor(b).dot(front) - anchor(a).dot(front))[0]
    const selected = nearest ? matches.filter((s) => s.owner === nearest.owner) : []
    const pos = new T.Box3()
    const group = new T.Group()
    const proxy = selected.length === 0
    const original = selected.map(({ mesh, base }) => {
      taken.add(mesh)
      pos.expandByObject(mesh)
      return {
        mesh,
        base,
        local: mesh.matrix.clone(),
        world: mesh.matrixWorld.clone(),
        inverse: mesh.parent!.matrixWorld.clone().invert(),
        auto: mesh.matrixAutoUpdate,
      }
    })
    let origin = pos.getCenter(V3())
    if (proxy) {
      const related = local.find((s) => s.mesh.userData.shape === item.shape)
      if (related) origin = anchor(related)
      else {
        local.forEach((s) => pos.expandByObject(s.mesh))
        origin = pos.isEmpty() ? center.clone() : pos.getCenter(V3())
      }
      const model = partMesh(item.shape!)
      model.rotateY(-0.49)
      group.add(model)
      group.quaternion.copy(camera.quaternion)
      pos.setFromObject(group)
      model.position.sub(pos.getCenter(V3()).applyQuaternion(group.quaternion.clone().invert()))
      group.traverse((o) => {
        if ((o as T.Mesh).isMesh) o.userData.item = item
      })
      container.add(group)
    }
    const dimensions = pos.getSize(V3())
    const diameter = Math.max(...dimensions.toArray(), 0.0001)
    const line = new T.Line(
      new T.BufferGeometry().setFromPoints([origin, origin]),
      new T.LineDashedMaterial({
        dashSize: width * 0.012,
        gapSize: width * 0.008,
        color: 0x9fcfdb,
        transparent: true,
        opacity: 0.69,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      }),
    )
    line.frustumCulled = false
    line.renderOrder = 6
    container.add(line)
    const dot = new T.Mesh(
      new T.SphereGeometry(width * 0.008, 12, 8),
      new T.MeshBasicMaterial({ color: 0x83edff, depthTest: false, toneMapped: false, transparent: true }),
    )
    dot.position.copy(origin)
    dot.renderOrder = 7
    container.add(dot)
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'vh-pin'
    el.title = item.name + (proxy ? ' · 总成位置示意' : ' · 原位拆解')
    el.textContent = item.name
    el.onclick = () => pick(item)
    el.hidden = true
    host.appendChild(el)
    const from = origin.clone().sub(center)
    const span = Math.min(hh * 0.266, hw * 0.268) * (items.length <= 3 ? 1.14 : 1)
    const scale = span / diameter
    return {
      item,
      proxy,
      group,
      origin,
      original,
      line,
      dot,
      el,
      scale,
      span,
      here: origin.clone(),
      projected: V3(from.dot(right) / hw, from.dot(up) / hh, 0),
    }
  })
  const slots = locate(
    entries.map((e) => e.projected),
    camera.aspect,
  )
  const shift = new T.Matrix4(),
    world = new T.Matrix4()
  const point = V3()
  function advance(t: number, active: string) {
    entries.forEach((e, i) => {
      const { origin, here, original, line, dot, group } = e
      const delay = 0.045 * i
      const a = T.MathUtils.clamp((t - delay) / (1 - 0.045 * (entries.length - 1)), 0, 1)
      const k = a * a * (3 - 2 * a)
      const chosen = e.item.name === active
      const dest = slots[i]
      const depth = width * (0.06 + 0.04 * (i % 3))
      const perspective = 1 - depth / targetDistance
      here
        .copy(center)
        .addScaledVector(right, hw * dest.x * perspective)
        .addScaledVector(up, hh * dest.y * perspective)
        .addScaledVector(front, depth)
        .lerp(origin, 1 - k)
      // Clear the mounting location before magnifying a small component for inspection.
      const size = e.scale * (chosen ? 1.11 : 1)
      if (e.proxy) {
        group.visible = k > 0.005
        group.position.copy(here)
        group.scale.setScalar(size * Math.min(1, k * 1.75))
      } else {
        const scale = T.MathUtils.lerp(1, size, k * k)
        shift
          .makeScale(scale, scale, scale)
          .setPosition(here.x - scale * origin.x, here.y - scale * origin.y, here.z - scale * origin.z)
        for (const ref of original) {
          ref.mesh.matrixAutoUpdate = false
          ref.mesh.matrix.multiplyMatrices(ref.inverse, world.multiplyMatrices(shift, ref.world))
          ref.mesh.matrixWorldNeedsUpdate = true
          ref.mesh.userData.item = e.item
        }
      }
      line.visible = dot.visible = k > 0.07
      line.material.opacity = Math.min(k * 1.6, 1) * (chosen ? 0.95 : 0.65)
      line.material.color.set(chosen ? 0x52eeff : 0xa2c9d4)
      line.geometry.attributes.position.setXYZ(1, here.x, here.y, here.z)
      line.geometry.attributes.position.needsUpdate = true
      const distances = line.geometry.getAttribute('lineDistance')
      if (!distances) line.computeLineDistances()
      else {
        distances.setX(1, origin.distanceTo(here))
        distances.needsUpdate = true
      }
      e.el.classList.toggle('chosen', chosen)
      e.el.style.opacity = String(T.MathUtils.smoothstep(k, 0.56, 0.93))
    })
  }
  function labels() {
    const w = host.clientWidth,
      h = host.clientHeight
    const busy: { x: number; y: number }[] = []
    for (const e of entries) {
      point.copy(e.here).project(camera)
      const x = T.MathUtils.clamp(((1 + point.x) * w) / 2, Math.min(77, w * 0.155), w - Math.min(77, w * 0.155))
      let y = ((1 - point.y) * h) / 2 + Math.min(h * 0.092, (h * e.span) / (3.5 * hh) + 12)
      y = Math.min(y, h - (window.innerWidth <= 1160 ? 95 : 64))
      for (const b of busy)
        if (Math.abs(b.x - x) < Math.min(133, w * 0.29) && Math.abs(b.y - y) < 29) y = b.y - 29
      e.el.hidden =
        Number(e.el.style.opacity) < 0.05 || Math.abs(point.x) > 1.03 || Math.abs(point.y) > 0.99 || y < 64
      if (!e.el.hidden) busy.push({ x, y })
      e.el.style.left = x + 'px'
      e.el.style.top = y + 'px'
    }
  }
  function destroy() {
    for (const e of entries) {
      for (const ref of e.original) {
        ref.mesh.matrix.copy(ref.local)
        ref.mesh.matrixAutoUpdate = ref.auto
        ref.mesh.matrixWorldNeedsUpdate = true
        ref.mesh.material = ref.base
        delete ref.mesh.userData.item
      }
      e.el.remove()
    }
  }
  return { advance, labels, destroy, contains: (mesh: T.Mesh) => taken.has(mesh) }
}
