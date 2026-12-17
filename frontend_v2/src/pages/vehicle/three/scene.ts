import { originalRig } from './assembly'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { ASSEMBLIES, type AssemblyName } from './classify'
import { resolve3DModel } from './modelRegistry'
import { prepareExplosion, eligible, type Surface } from './explosion'
import { framing, framePoints, lightStudio } from './studio'
import { fitsWheel, labelOf, type Part } from '../catalog'
import { V3 } from './kit'

export type View = '整车' | '透视' | '清单拆解' | '报修热度'
export interface Selection {
  view: View
  highlights: AssemblyName[]
  slot: string | null
  parts: Part[]
  catalog: Part[]
  active: string
  assemblyView: boolean
  playback: (progress: number, playing: boolean) => void
  heat: Record<AssemblyName, number>
  onHit: (asm: AssemblyName | null, part?: Part, slot?: string) => void
}
function dispose(root: T.Object3D) {
  root.traverse((obj) => {
    const m = obj as T.Mesh
    m.geometry?.dispose()
    if (m.material)
      for (const mat of [m.material].flat()) {
        ;(mat as T.MeshStandardMaterial).map?.dispose()
        mat.dispose()
      }
    if ((m as T.InstancedMesh).isInstancedMesh) (m as T.InstancedMesh).dispose()
  })
}

export function mountScene(host: HTMLDivElement, key: string, id: string, subtitle: string) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(Math.max(1.25, devicePixelRatio), 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  const canvas = renderer.domElement
  host.appendChild(canvas)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(28, 1, 0.02, 150)
  const pmrem = new T.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const env = pmrem.fromScene(room, 0.04)
  room.dispose()
  pmrem.dispose()
  scene.environment = env.texture
  scene.environmentIntensity = 0.71
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.maxPolarAngle = Math.PI * 0.49
  const car = resolve3DModel(key).build({ code: id, subtitle })
  const bounds = new T.Box3().setFromObject(car.root)
  const center = bounds.getCenter(V3()),
    size = bounds.getSize(V3())
  const width = Math.max(size.x, size.z)
  const keyLight = lightStudio(scene, car, bounds)
  keyLight.shadow.autoUpdate = false
  keyLight.shadow.needsUpdate = true
  const points = framePoints(car.root)
  const parts = new T.Group()
  scene.add(car.root, parts)
  const surfaces: Surface[] = []
  for (const asm of ASSEMBLIES) {
    const group = car.A[asm]
    for (const node of group.children) {
      let slot = ''
      if (asm === ASSEMBLIES[2]) {
        const { x, z } = node.position
        slot = (z > 0.01 ? '右' : z < -0.01 ? '左' : '') + (x > 0 ? '前' : '后')
        if (node.rotation.x && Math.abs(z) < 0.01) slot = '备'
      }
      node.traverseVisible((o) => {
        const mesh = o as T.Mesh
        if (!mesh.isMesh) return
        const base = mesh.material as T.MeshStandardMaterial
        let ancestor: T.Object3D | null = mesh
        let owner: T.Object3D = mesh
        while (ancestor && ancestor !== group) {
          if (ancestor.userData.part) {
            owner = ancestor
            mesh.userData.part = ancestor.userData.part
            break
          }
          if (ancestor.userData.shape) {
            owner = slot ? node : ancestor
            mesh.userData.shape = ancestor.userData.shape
            break
          }
          ancestor = ancestor.parent
        }
        mesh.userData.asm = asm
        mesh.userData.slot = slot
        surfaces.push({ mesh, asm, slot, base, owner })
      })
    }
  }
  const variants = new Map<T.MeshStandardMaterial, Map<string, T.MeshStandardMaterial>>()
  function shade(base: T.MeshStandardMaterial, tint: string) {
    if (!tint) return base
    let map = variants.get(base)
    if (!map) {
      map = new Map()
      variants.set(base, map)
    }
    let m = map.get(tint)
    if (!m) {
      m = base.clone()
      if (tint === 'glass') {
        m.transparent = true
        m.opacity = 0.145
        m.depthWrite = false
      } else if (tint === 'context') {
        m.color.multiplyScalar(0.54)
        m.envMapIntensity *= 0.62
        m.emissiveIntensity *= 0.42
      } else {
        m.emissive.set(tint)
        m.emissiveIntensity = 0.45
      }
      map.set(tint, m)
    }
    return m
  }
  let state: Selection

  let progress = 0,
    zoom = 1,
    frame = 0,
    distance = 1,
    page = '',
    previousSlot = '',
    ready = false
  let plan: ReturnType<typeof prepareExplosion> | undefined
  let expanded: ReturnType<typeof originalRig>['fit'] | undefined
  const resting = V3()
  let destination = 0,
    auto = false
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const split = () => state?.view === '清单拆解'
  const fullDistance = () => expanded?.distance ?? distance * (camera.aspect < 1.12 ? 2.09 : 1.73)
  const signature = () =>
    split()
      ? state.assemblyView
        ? 'assembly'
        : JSON.stringify([state.slot, ...state.parts.map((p) => p.name)])
      : ''
  const direction = V3()
  const turnAxis = V3(0, 1, 0)
  const pins: { node: HTMLButtonElement; at: T.Vector3 }[] = []
  for (const [i, x, y] of [
    [0, 0.245, 0.68],
    [2, 0.25, 0.19],
    [5, -0.28, 0.54],
  ]) {
    const asm = ASSEMBLIES[i]
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'vh-hotspot'
    button.setAttribute('aria-label', labelOf(asm))
    button.setAttribute('data-label', labelOf(asm))
    button.onclick = () => state.onHit(asm)
    button.hidden = true
    host.appendChild(button)
    const at = center.clone().setY(bounds.min.y + size.y * y)
    at.x += size.x * x
    at.z -= size.z * 0.324
    pins.push({ node: button, at })
  }
  const projected = V3()
  function render() {
    if (!ready) return
    renderer.render(scene, camera)
    plan?.labels()
    pins.forEach(({ node, at }, i) => {
      projected.copy(at).project(camera)
      node.hidden =
        !!plan ||
        !!state.highlights.length ||
        state.view !== '整车' ||
        Math.abs(projected.x) > 0.88 ||
        Math.abs(projected.y) > 0.61 ||
        !state.catalog.some((p) => p.assembly === ASSEMBLIES[[0, 2, 5][i]])
      node.style.left = (projected.x + 1) * 50 + '%'
      node.style.top = (1 - projected.y) * 50 + '%'
    })
  }
  function color() {
    const part = state.catalog.find((p) => p.name === state.active)
    const exact = part && surfaces.some((s) => eligible(s, part, state.slot))
    for (const surface of surfaces) {
      const { mesh, asm, slot, base } = surface
      const hit = exact
        ? eligible(surface, part!, state.slot)
        : state.highlights.includes(asm) && (!slot || !state.slot || slot.includes(state.slot))
      const transparent =
        asm === ASSEMBLIES[0] &&
        (state.view === '透视' ||
          (!hit && !split() && state.highlights.some((n) => [1, 3, 5].includes(ASSEMBLIES.indexOf(n)))))
      const heat = state.heat[asm]
      const tint =
        state.view === '报修热度'
          ? heat >= 2
            ? '#e3411a'
            : heat
              ? '#b77710'
              : ''
          : transparent
            ? 'glass'
            : hit && !split()
              ? '#078ec5'
              : ''
      mesh.material = expanded
        ? state.active
          ? mesh.userData.item?.name === state.active
            ? shade(base, '#0089b3')
            : shade(base, 'context')
          : base
        : plan && progress > 0.22
          ? shade(
              base,
              plan.contains(mesh) ? (mesh.userData.item?.name === state.active ? '#006e96' : '') : 'context',
            )
          : shade(base, tint)
    }
  }
  function removePlan() {
    plan?.destroy()
    plan = undefined
    expanded = undefined
    dispose(parts)
    parts.clear()
    car.root.updateMatrixWorld(true)
    page = ''
    keyLight.shadow.needsUpdate = true
  }
  function createPlan() {
    if (!split() || !state.parts.length) return
    camera.updateMatrixWorld(true)
    if (state.assemblyView) {
      const rig = originalRig(car, state.catalog, camera, host, center, width, (p) =>
        state.onHit(p.assembly, p),
      )
      expanded = rig.fit
      plan = rig
    } else
      plan = prepareExplosion(
        state.parts,
        surfaces,
        state.slot,
        camera,
        controls.target,
        width,
        fullDistance(),
        parts,
        host,
        (p) => state.onHit(p.assembly, p),
      )
    page = signature()
  }
  function show(t: number) {
    const before = progress
    progress = T.MathUtils.clamp(t, 0, 1)
    const ease = progress * progress * (3 - 2 * progress)
    const range = T.MathUtils.lerp(distance, fullDistance(), ease) * zoom
    direction.copy(camera.position).sub(controls.target).normalize()
    if (expanded)
      direction.applyAxisAngle(turnAxis, 0.21 * (Math.sin(Math.PI * progress) - Math.sin(Math.PI * before)))
    controls.target.copy(resting).lerp(expanded?.target ?? resting, ease)
    camera.position.copy(controls.target).addScaledVector(direction, range)
    camera.lookAt(controls.target)
    camera.updateMatrixWorld()
    plan?.advance(progress, state.active)
    if (expanded && progress !== before) keyLight.shadow.needsUpdate = true
    if (before > 0.22 !== progress > 0.22 || progress === 0 || progress === 1) {
      color()
      keyLight.shadow.needsUpdate = true
    }
    state.playback(progress, auto)
    render()
  }
  function home() {
    if (!state || !host.clientWidth || !host.clientHeight) return
    const w = host.clientWidth,
      h = host.clientHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    const dir = V3(0.86, 0.446, state.slot?.startsWith('右') ? 1 : -1).normalize()
    const fit = framing(points, camera, center, dir, width)
    distance = fit.distance
    zoom = 1
    controls.minDistance = distance * 0.27
    controls.maxDistance = fullDistance() * 2.1
    resting.copy(fit.target)
    controls.target.copy(fit.target)
    camera.position.copy(fit.target).addScaledVector(dir, distance)
    ready = false
    controls.update()
    camera.updateMatrixWorld(true)
    ready = true
    if (plan && split()) {
      removePlan()
      createPlan()
      color()
    }
    show(progress)
  }
  function stop() {
    auto = false
    cancelAnimationFrame(frame)
  }
  function animate(to: number, done?: () => void) {
    stop()
    destination = to
    const start = performance.now(),
      origin = progress
    const duration = Math.abs(to - origin) * (to > origin ? (expanded ? 2450 : 1690) : 1480)
    auto = true
    function tick(now: number) {
      const t = reduceMotion.matches || !duration ? 1 : Math.min(1, Math.max(0, (now - start) / duration))
      auto = t < 1
      show(T.MathUtils.lerp(origin, to, t))
      if (auto) frame = requestAnimationFrame(tick)
      else done?.()
    }
    tick(start)
  }
  function open() {
    removePlan()
    createPlan()
    color()
    if (plan) animate(1)
    else show(0)
  }
  function update(next: Selection) {
    state = next
    if (!ready || previousSlot !== (next.slot ?? '')) {
      previousSlot = next.slot ?? ''
      home()
    }
    if (signature() !== page) {
      stop()
      if (plan && progress > 0) animate(0, open)
      else open()
    } else {
      show(progress)
      color()
      render()
    }
  }
  function seek(value: number) {
    stop()
    if (page !== signature()) {
      removePlan()
      createPlan()
    }
    destination = value >= 1 ? 0 : 1
    show(value)
  }
  function toggle() {
    if (page !== signature()) {
      stop()
      seek(0)
      animate(1)
      return
    }
    if (auto) {
      stop()
      state.playback(progress, false)
    } else if (plan) animate(progress >= 1 ? 0 : progress <= 0 ? 1 : destination)
  }
  const ray = new T.Raycaster()
  function pick(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((e.clientY - rect.top) / rect.height) * 2,
      ),
      camera,
    )
    const hits = ray.intersectObjects([parts, car.root], true)
    return hits.find(
      ({ object }) =>
        (object as T.Mesh).isMesh &&
        object.visible &&
        (!split() || object.userData.item) &&
        ((object as T.Mesh).material as T.MeshStandardMaterial).opacity > 0.12,
    )?.object.userData
  }
  let start = [0, 0]
  canvas.onpointerdown = (e) => {
    start = [e.clientX, e.clientY]
  }
  canvas.onpointerup = (e) => {
    if (Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 5) return
    const hit = pick(e)
    if (hit?.item) state.onHit(hit.item.assembly, hit.item)
    else if (hit?.asm) {
      const matches = state.catalog.filter(
        (p) =>
          p.assembly === hit.asm &&
          fitsWheel(p, hit.slot) &&
          (hit.part ? p.name === hit.part : p.shape && p.shape === hit.shape),
      )
      state.onHit(hit.asm, matches.length === 1 ? matches[0] : undefined, hit.slot)
    } else if (!split()) state.onHit(null)
  }
  controls.addEventListener('change', () => {
    if (!ready) return
    zoom =
      camera.position.distanceTo(controls.target) /
      T.MathUtils.lerp(distance, fullDistance(), progress * progress * (3 - 2 * progress))
    render()
  })
  const resize = new ResizeObserver(home)
  resize.observe(host)
  return {
    home,
    update,
    seek,
    toggle,
    zoom: (factor: number) => {
      camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target)
      controls.update()
      render()
    },
    destroy: () => {
      resize.disconnect()
      controls.dispose()
      stop()
      removePlan()
      pins.forEach((p) => p.node.remove())
      surfaces.forEach((s) => {
        s.mesh.material = s.base
      })
      variants.forEach((map) => map.forEach((m) => m.dispose()))
      keyLight.shadow.dispose()
      dispose(scene)
      env.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
