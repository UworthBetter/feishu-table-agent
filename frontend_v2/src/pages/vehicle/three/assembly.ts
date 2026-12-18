import * as T from 'three'
import { ASSEMBLIES, ASSEMBLY_COLORS } from './classify'
import { V3 } from './kit'
import { framing, framePoints } from './studio'
import type { BuiltVehicleModel } from './models'
import type { Part } from '../catalog'

export const samples = [
  { code: '苏U90657', key: 'dump_truck_light', name: '自卸货车' },
  { code: '苏EYG508', key: 'washer_truck', name: '高压清洗车' },
  { code: '粉07', key: 'sweeper_electric', name: '电动扫路车' },
]

// Original vehicle_3d_demo rig: local ex vectors, parent layer directions,
// six staggered cubic tracks, camera fit at both endpoints.
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
export function originalRig(
  car: BuiltVehicleModel,
  catalog: Part[],
  camera: T.PerspectiveCamera,
  host: HTMLElement,
  center: T.Vector3,
  width: number,
  pick: (p: Part) => void,
) {
  const byName = new Map(catalog.filter((p) => p.shape).map((p) => [p.name, p]))
  const motions: { node: T.Object3D; base: T.Vector3; delta: T.Vector3; index: number }[] = []
  const bound = new Map<T.Mesh, Part>()
  const pins = new Map<Part, { mesh: T.Mesh; point: T.Vector3 }>()
  const bases = car.spinners.map((s) => s.rotation.clone())
  const names = [
    '反光镜',
    '空气滤芯',
    '主刷电机',
    '轮胎',
    '载重全钢丝轮胎',
    '扫地车轮胎',
    '压盘总成三级减震',
    '压盘总成',
    'LED大灯总成',
    '转向语音喇叭',
    '中边刷',
    '主动滚刷',
    '抽水全动订做全动轴高压水泵',
    '骆驼电瓶',
    '电瓶',
    '机油滤芯',
  ]
  function move(node: T.Object3D, delta: T.Vector3, index: number) {
    if (delta.lengthSq()) motions.push({ node, base: node.position.clone(), delta, index })
  }
  const shell = car.A[ASSEMBLIES[0]]
  // Static structures move together as a cutaway. Only a named, verified part gets
  // an independent track, a leader or a clickable material.
  ASSEMBLIES.forEach((asm, i) => {
    const layer = car.A[asm]
    const rootDelta: T.Vector3 = layer.userData.dir ?? V3()
    if (i === 0 || i === 1 || i === 5) move(layer, rootDelta, i)
    const tire = ['轮胎', '载重全钢丝轮胎', '扫地车轮胎'].map((n) => byName.get(n)).find(Boolean)
    for (const child of layer.children) {
      if (!child.visible) continue
      if (i === 0 && child.userData.ex) move(child, child.userData.ex, i)
      if (i === 4 && !child.userData.part) {
        // Keep the lights attached to their mounting panels during the lift.
        const mount = shell.children.find(
          (node) => node.userData.ex && Math.sign(node.userData.ex.x) === Math.sign(child.position.x),
        )
        if (child.position.x > 0 || mount)
          move(child, shell.userData.dir.clone().add(mount?.userData.ex ?? V3()), 0)
        else move(child, car.A[ASSEMBLIES[5]].userData.dir, 5)
      }
      function bind(node: T.Object3D, item: Part) {
        node.traverseVisible((m) => {
          const mesh = m as T.Mesh
          if (!mesh.isMesh) return
          mesh.userData.item = item
          bound.set(mesh, item)
          if (!pins.has(item)) {
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
            pins.set(item, { mesh, point: mesh.geometry.boundingBox!.getCenter(V3()) })
          }
        })
      }
      child.traverseVisible((node) => {
        const shape = node.userData.shape
        if (i === 2 && shape === 'tire' && tire) {
          const dir = child.userData.ex as T.Vector3
          if (!dir) return
          const origin = node.getWorldPosition(V3())
          const local = node.parent!.worldToLocal(origin.clone().add(dir)).sub(node.position)
          move(node, local, i)
          bind(node, tire)
          return
        }
        if ((node as T.Mesh).isMesh && !node.userData.part) return
        // A labeled subassembly carries the pick id on all its render meshes.
        // Apply its translation once, at the root.
        if (node.parent?.userData.part) return
        const name = node.userData.part
        let item = byName.get(name)
        if (!item && shape === 'mirror') item = byName.get('反光镜')
        if (!item && shape === 'battery') item = byName.get('电瓶') ?? byName.get('骆驼电瓶')
        if (!item) return
        const d = node.userData.ex?.clone() ?? V3()
        if (shape === 'mirror') d.set(0.12, 0.08, Math.sign(node.children[0].position.z) * width * 0.087)
        if (name === '机油滤芯') d.set(0.55, 0.52, -width * 0.25)
        if (name === '空气滤芯') d.set(0.075, 0.04, -width * 0.29)
        if (name?.includes('压盘')) d.z = -width * 0.21
        if (name?.endsWith('高压水泵')) d.set(-1.6, -0.35, -1.14)
        if (shape === 'roller') d.set(0.2, -0.08, -1.12)
        move(node, d, i)
        bind(node, item)
      })
    }
  })
  function apply(t: number) {
    const ease = ASSEMBLIES.map((_, i) => easeIO(T.MathUtils.clamp((t - i * 0.06) / 0.7, 0, 1)))
    for (const m of motions) m.node.position.copy(m.base).addScaledVector(m.delta, ease[m.index])
    car.spinners.forEach((node, i) => {
      node.rotation.y = bases[i].y + (node.userData.spin || 0) * t * 2
      node.rotation.z = bases[i].z + (node.userData.spinZ || 0) * t * 2
    })
    car.root.updateMatrixWorld(true)
  }
  apply(1)
  const dir = camera.getWorldDirection(V3()).negate()
  const fit = framing(framePoints(car.root), camera, center, dir, width)
  fit.distance *= camera.aspect < 1.13 ? 1.19 : 1.09
  apply(0)
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.classList.add('vh-guides')
  host.appendChild(svg)
  const labels = names
    .map((n) => byName.get(n))
    .filter((p): p is Part => !!p && pins.has(p))
    .slice(0, 6)
    .map((item) => {
      const pin = pins.get(item)!
      const el = document.createElement('button')
      el.className = 'vh-pin vh-anchor'
      el.type = 'button'
      el.textContent = item.name.endsWith('高压水泵') ? '高压水泵' : item.name
      el.title = item.name
      el.onclick = () => pick(item)
      el.hidden = true
      const color = ASSEMBLY_COLORS[item.assembly]
      el.style.setProperty('--pin', color)
      const line = document.createElementNS(ns, 'polyline')
      const dot = document.createElementNS(ns, 'circle')
      line.setAttribute('stroke', color)
      line.setAttribute('fill', 'none')
      dot.setAttribute('r', '3.5')
      dot.setAttribute('fill', color)
      svg.append(line, dot)
      host.appendChild(el)
      return { item, el, line, dot, pin, at: V3() }
    })
  let progress = 0
  function positionLabels() {
    const w = host.clientWidth,
      h = host.clientHeight
    const alpha = T.MathUtils.smoothstep(progress, 0.47, 0.83)
    svg.style.opacity = String(alpha)
    const offset = w < 470 ? 11 : 17
    const y0 = w < 470 ? 88 : 99,
      y1 = h - (window.innerWidth <= 1160 ? 100 : 76)
    for (const p of labels) {
      p.at.copy(p.pin.point).applyMatrix4(p.pin.mesh.matrixWorld).project(camera)
      p.el.hidden = alpha === 0 || Math.abs(p.at.x) > 1 || Math.abs(p.at.y) > 1
      p.line.style.display = p.dot.style.display = p.el.hidden ? 'none' : ''
    }
    const sorted = labels.filter((p) => !p.el.hidden).sort((a, b) => a.at.x - b.at.x)
    for (const left of [true, false]) {
      const half = Math.ceil(sorted.length / 2)
      const side = (left ? sorted.slice(0, half) : sorted.slice(half)).sort((a, b) => b.at.y - a.at.y)
      side.forEach(({ el, at, line, dot }, i) => {
        const x = left ? offset : w - offset
        const y = y0 + (y1 - y0) * (side.length === 1 ? 0.5 : i / (side.length - 1))
        el.style.left = x + 'px'
        el.style.top = y + 'px'
        el.style.opacity = String(alpha)
        el.style.transform = 'translate(' + (left ? '0' : '-100%') + ',-50%)'
        const ax = ((at.x + 1) * w) / 2,
          ay = ((1 - at.y) * h) / 2
        const edge = left ? w * 0.19 : w * 0.81
        line.setAttribute('points', [x, y, edge, y, ax, ay].join(' '))
        dot.setAttribute('cx', String(ax))
        dot.setAttribute('cy', String(ay))
      })
    }
  }
  return {
    fit,
    contains: (mesh: T.Mesh) => bound.has(mesh),
    labels: positionLabels,
    advance(t: number, active: string) {
      progress = t
      apply(t)
      for (const p of labels) p.el.classList.toggle('chosen', p.item.name === active)
    },
    destroy() {
      apply(0)
      for (const mesh of bound.keys()) delete mesh.userData.item
      for (const p of labels) p.el.remove()
      svg.remove()
    },
  }
}
