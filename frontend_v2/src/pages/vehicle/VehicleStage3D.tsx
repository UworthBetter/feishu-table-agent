import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { fmtFen } from '../../lib/format'
import type { AssemblyHeatInfo } from './model'
import { ASSEMBLIES, ASSEMBLY_COLORS, type AssemblyName } from './three/classify'
import { applyRim, type RimUniformRef } from './three/kit'
import { resolve3DModel } from './three/modelRegistry'
import type { BuiltVehicleModel } from './three/models'

interface Props {
  vehicleId: string
  vehicleType: string | null
  model3dKey: string | null
  isMotor: boolean
  assemblyHeat: Record<AssemblyName, AssemblyHeatInfo>
  selectedAssembly: AssemblyName | null
  orderHighlightAssemblies: AssemblyName[]
  onSelectAssembly: (asm: AssemblyName | null) => void
}

interface AssemblyMatState {
  hi: RimUniformRef<THREE.Color>
  dim: RimUniformRef<number>
  dimTarget: number
  list: THREE.MeshStandardMaterial[]
  outline: THREE.LineSegments[] | null
}

interface PreparedModel extends BuiltVehicleModel {
  pickables: THREE.Object3D[]
  exList: { o: THREE.Object3D; i: number }[]
  mats: Record<AssemblyName, AssemblyMatState>
  shellMats: THREE.MeshStandardMaterial[]
}

interface LabelPos {
  name: AssemblyName
  ax: number
  ay: number
  lx: number
  ly: number
  left: boolean
  visible: boolean
  color: string
  count: number
}

const HOME_DIR = new THREE.Vector3(0.95, 0.52, 1.25).normalize()
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))

function disposeBuiltModel(scene: THREE.Scene, m: PreparedModel | null) {
  if (!m) return
  scene.remove(m.root)
  m.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const mat = mesh.material
    if (mat) {
      const arr = Array.isArray(mat) ? mat : [mat]
      for (const mm of arr) {
        const std = mm as THREE.MeshStandardMaterial
        std.map?.dispose()
        std.emissiveMap?.dispose()
        mm.dispose()
      }
    }
  })
}

function prepareBuiltModel(raw: BuiltVehicleModel): PreparedModel {
  const pickables: THREE.Object3D[] = []
  const exList: { o: THREE.Object3D; i: number }[] = []
  const mats = {} as Record<AssemblyName, AssemblyMatState>
  let shellMats: THREE.MeshStandardMaterial[] = []

  for (const [i, n] of ASSEMBLIES.entries()) {
    const g = raw.A[n]
    const hi: RimUniformRef<THREE.Color> = { value: new THREE.Color(0, 0, 0) }
    const dim: RimUniformRef<number> = { value: 1 }
    const cache = new Map<THREE.Material, THREE.MeshStandardMaterial>()
    mats[n] = { hi, dim, dimTarget: 1, list: [], outline: null }

    g.traverse((o) => {
      if (o.userData.ex) exList.push({ o, i })
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      o.userData.assembly = n
      pickables.push(o)

      const origMat = mesh.material as THREE.MeshStandardMaterial
      let cloned = cache.get(origMat)
      if (!cloned) {
        cloned = origMat.clone()
        applyRim(cloned, hi, dim)
        cloned.userData.orig = {
          transparent: cloned.transparent,
          opacity: cloned.opacity,
          depthWrite: cloned.depthWrite,
        }
        cache.set(origMat, cloned)
        mats[n].list.push(cloned)
      }
      mesh.material = cloned
    })

    if (n === ASSEMBLIES[0]) {
      shellMats = mats[n].list
      const meshes: THREE.Mesh[] = []
      g.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) meshes.push(mesh)
      })
      const edgeMat = new THREE.LineBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.55 })
      for (const o of meshes) {
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 32), edgeMat)
        e.visible = false
        e.raycast = () => {}
        e.userData.xrayEdge = true
        o.add(e)
      }
    }
  }

  return { ...raw, pickables, exList, mats, shellMats }
}

function ensureOutline(m: PreparedModel, n: AssemblyName) {
  const mm = m.mats[n]
  if (mm.outline) return
  const mat = new THREE.LineBasicMaterial({ color: ASSEMBLY_COLORS[n], transparent: true, opacity: 0.9, depthTest: true })
  mm.outline = []
  const meshes: THREE.Mesh[] = []
  m.A[n].traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) meshes.push(mesh)
  })
  for (const o of meshes) {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 40), mat)
    e.raycast = () => {}
    e.renderOrder = 2
    o.add(e)
    mm.outline.push(e)
  }
}

export function VehicleStage3D({
  vehicleId,
  vehicleType,
  model3dKey,
  isMotor,
  assemblyHeat,
  selectedAssembly,
  orderHighlightAssemblies,
  onSelectAssembly,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const [explodePct, setExplodePct] = useState(0)
  const [shellMode, setShellMode] = useState<'solid' | 'xray'>('solid')
  const [hoverAsm, setHoverAsm] = useState<{ name: AssemblyName; x: number; y: number } | null>(null)
  const [labels, setLabels] = useState<LabelPos[]>([])
  const [webglFailed, setWebglFailed] = useState(false)

  const resolvedModel = useMemo(() => resolve3DModel(model3dKey, isMotor), [model3dKey, isMotor])

  // 持有可变状态供动画循环读取
  const runtimeRef = useRef({
    explodeValue: 0,
    explodeTarget: 0,
    shellMode: 'solid' as 'solid' | 'xray',
    selected: null as AssemblyName | null,
    hover: null as AssemblyName | null,
    orderHighlight: [] as AssemblyName[],
    heat: assemblyHeat,
    follow: true,
    model: null as PreparedModel | null,
    home: null as { a: { pos: THREE.Vector3; target: THREE.Vector3 }; b: { pos: THREE.Vector3; target: THREE.Vector3 } } | null,
    tween: null as { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; start: number; dur: number } | null,
    scene: null as THREE.Scene | null,
    camera: null as THREE.PerspectiveCamera | null,
    controls: null as OrbitControls | null,
    halo: null as THREE.Mesh | null,
    halo2: null as THREE.Mesh | null,
    onSelect: onSelectAssembly,
    resetCamera: () => {},
    focusAssembly: (_n: AssemblyName) => {},
  })

  runtimeRef.current.selected = selectedAssembly
  runtimeRef.current.orderHighlight = orderHighlightAssemblies
  runtimeRef.current.heat = assemblyHeat
  runtimeRef.current.shellMode = shellMode
  runtimeRef.current.onSelect = onSelectAssembly

  // 1. 初始化 WebGL 场景
  useEffect(() => {
    const stage = stageRef.current
    const canvas = canvasRef.current
    if (!stage || !canvas) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    } catch {
      setWebglFailed(true)
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.setClearColor(0x000000, 0)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    scene.environmentIntensity = 0.55

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200)
    camera.position.set(7, 4, 8)
    const controls = new OrbitControls(camera, canvas)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.minDistance = 1.6
    controls.maxDistance = 36
    controls.maxPolarAngle = Math.PI * 0.49
    controls.addEventListener('start', () => {
      runtimeRef.current.follow = false
    })

    scene.add(new THREE.HemisphereLight(0xa8ccff, 0x0b1630, 0.75))
    const key = new THREE.DirectionalLight(0xffffff, 2.3)
    key.position.set(7, 12, 8)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 })
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.02
    scene.add(key)
    const back = new THREE.DirectionalLight(0x48c8ff, 2.0)
    back.position.set(-9, 5, -7)
    scene.add(back)
    const fill = new THREE.DirectionalLight(0x7a8cff, 0.7)
    fill.position.set(-5, 3, 9)
    scene.add(fill)

    const ground = new THREE.Group()
    scene.add(ground)
    const shadowGeo = new THREE.PlaneGeometry(60, 60)
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.45 })
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat)
    shadowPlane.rotation.x = -Math.PI / 2
    shadowPlane.receiveShadow = true
    ground.add(shadowPlane)

    const gridGeo = new THREE.PlaneGeometry(36, 36)
    const gridMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0x2aa8ff) }, uTime: { value: 0 } },
      vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `
        varying vec2 vP; uniform vec3 uColor; uniform float uTime;
        float gridLine(vec2 p, float s, float w){ vec2 g = abs(fract(p/s - 0.5) - 0.5) / fwidth(p/s); return 1.0 - min(min(g.x,g.y)/w, 1.0); }
        void main(){
          float d = length(vP);
          float fade = smoothstep(15.0, 2.0, d);
          float g1 = gridLine(vP, 0.5, 1.0) * 0.22;
          float g2 = gridLine(vP, 2.5, 1.4) * 0.55;
          float ring = smoothstep(0.06, 0.0, abs(fract(d*0.25 - uTime*0.08) - 0.5) - 0.44) * 0.12;
          float glow = smoothstep(8.0, 0.0, d) * 0.12;
          float a = (max(g1, g2) + ring) * fade + glow;
          gl_FragColor = vec4(uColor * (0.7 + glow * 3.0), a);
        }`,
    })
    const grid = new THREE.Mesh(gridGeo, gridMat)
    grid.rotation.x = -Math.PI / 2
    grid.position.y = 0.002
    ground.add(grid)

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x35c6ff,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const haloGeo = new THREE.RingGeometry(1, 1.04, 80)
    const halo = new THREE.Mesh(haloGeo, haloMat)
    halo.rotation.x = -Math.PI / 2
    halo.position.y = 0.004
    ground.add(halo)

    const halo2Geo = new THREE.RingGeometry(1, 1.012, 80)
    const halo2 = new THREE.Mesh(halo2Geo, haloMat)
    halo2.rotation.x = -Math.PI / 2
    halo2.position.y = 0.004
    ground.add(halo2)

    runtimeRef.current.scene = scene
    runtimeRef.current.camera = camera
    runtimeRef.current.controls = controls
    runtimeRef.current.halo = halo
    runtimeRef.current.halo2 = halo2

    const _cam = new THREE.PerspectiveCamera()
    const _p = new THREE.Vector3()
    const _b = new THREE.Box3()
    const _v = new THREE.Vector3()

    const applyExplodeToModel = (m: PreparedModel, t: number) => {
      const N = ASSEMBLIES.length
      const stag = 0.06
      const ease = ASSEMBLIES.map((_, i) => easeIO(clamp01((t - i * stag) / (1 - (N - 1) * stag))))
      ASSEMBLIES.forEach((n, i) => m.A[n].position.copy(m.A[n].userData.dir as THREE.Vector3).multiplyScalar(ease[i]))
      for (const { o, i } of m.exList) {
        o.position.copy(o.userData.base as THREE.Vector3).addScaledVector(o.userData.ex as THREE.Vector3, ease[i])
      }
    }

    const vehiclePoints = (m: PreparedModel, t: number) => {
      const saved = runtimeRef.current.explodeValue
      applyExplodeToModel(m, t)
      m.root.updateMatrixWorld(true)
      const pts: THREE.Vector3[] = []
      const b = new THREE.Box3()
      for (const n of ASSEMBLIES) {
        for (const ch of m.A[n].children) {
          b.setFromObject(ch)
          if (b.isEmpty()) continue
          for (let i = 0; i < 8; i++) {
            pts.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z))
          }
        }
      }
      applyExplodeToModel(m, saved)
      m.root.updateMatrixWorld(true)
      return pts
    }

    const ndcBounds = (pts: THREE.Vector3[], pos: THREE.Vector3, target: THREE.Vector3) => {
      _cam.copy(camera)
      _cam.position.copy(pos)
      _cam.lookAt(target)
      _cam.updateMatrixWorld(true)
      const r = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
      for (const p of pts) {
        _p.copy(p).project(_cam)
        if (_p.z > 1) _p.set(Math.sign(_p.x || 1) * 9, Math.sign(_p.y || 1) * 9, 0)
        r.minX = Math.min(r.minX, _p.x)
        r.maxX = Math.max(r.maxX, _p.x)
        r.minY = Math.min(r.minY, _p.y)
        r.maxY = Math.max(r.maxY, _p.y)
      }
      return r
    }

    const frameFit = (pts: THREE.Vector3[], dir: THREE.Vector3, fillX: number, fillY: number, oy = 0) => {
      const box3 = new THREE.Box3().setFromPoints(pts)
      const target = box3.getCenter(new THREE.Vector3())
      const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      let D = Math.max(1.5, box3.getSize(new THREE.Vector3()).length() / tanH)
      const right = new THREE.Vector3()
      const up = new THREE.Vector3()
      for (let i = 0; i < 10; i++) {
        const pos = target.clone().addScaledVector(dir, D)
        const b = ndcBounds(pts, pos, target)
        right.setFromMatrixColumn(_cam.matrixWorld, 0)
        up.setFromMatrixColumn(_cam.matrixWorld, 1)
        const halfH = D * tanH
        const halfW = halfH * Math.max(0.5, camera.aspect)
        target.addScaledVector(right, ((b.minX + b.maxX) / 2) * halfW)
        target.addScaledVector(up, ((b.minY + b.maxY) / 2 - oy) * halfH)
        D *= Math.max((b.maxX - b.minX) / 2 / fillX, (b.maxY - b.minY) / 2 / fillY)
      }
      return { pos: target.clone().addScaledVector(dir, D), target, D }
    }

    runtimeRef.current.resetCamera = () => {
      const h = runtimeRef.current.home
      if (!h) return
      const k = easeIO(clamp01(runtimeRef.current.explodeValue))
      const pos = h.a.pos.clone().lerp(h.b.pos, k)
      const target = h.a.target.clone().lerp(h.b.target, k)
      runtimeRef.current.tween = {
        p0: camera.position.clone(),
        t0: controls.target.clone(),
        p1: pos,
        t1: target,
        start: performance.now(),
        dur: 750,
      }
      runtimeRef.current.follow = true
    }

    runtimeRef.current.focusAssembly = (name: AssemblyName) => {
      const m = runtimeRef.current.model
      if (!m) return
      runtimeRef.current.follow = false
      const pts = vehiclePoints(m, runtimeRef.current.explodeValue)
      const dir = camera.position.clone().sub(controls.target).normalize()
      dir.y = THREE.MathUtils.clamp(dir.y, 0.25, 0.72)
      dir.normalize()
      const whole = frameFit(pts, dir, 0.72, 0.7, -0.04)
      m.A[name].updateMatrixWorld(true)
      const c = new THREE.Box3().setFromObject(m.A[name]).getCenter(new THREE.Vector3())
      let best: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null
      outer: for (const zoom of [1.35, 1.25, 1.15, 1.05, 1.0]) {
        for (const a of [0.65, 0.45, 0.25, 0.1, 0]) {
          const target = whole.target.clone().lerp(c, a)
          const pos = target.clone().addScaledVector(dir, whole.D / zoom)
          const b = ndcBounds(pts, pos, target)
          if (b.minX >= -0.96 && b.maxX <= 0.96 && b.minY >= -0.92 && b.maxY <= 0.86) {
            best = { pos, target }
            break outer
          }
        }
      }
      best ??= whole
      runtimeRef.current.tween = {
        p0: camera.position.clone(),
        t0: controls.target.clone(),
        p1: best.pos,
        t1: best.target,
        start: performance.now(),
        dur: 800,
      }
    }

    // 射线拾取与鼠标交互
    const ray = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    let downAt: [number, number] | null = null

    const pickAt = (clientX: number, clientY: number): AssemblyName | null => {
      const m = runtimeRef.current.model
      if (!m) return null
      const r = canvas.getBoundingClientRect()
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      const hits = ray.intersectObjects(m.pickables, false)
      if (!hits.length) return null
      if (runtimeRef.current.shellMode === 'xray') {
        const inner = hits.find((h) => h.object.userData.assembly !== ASSEMBLIES[0])
        if (inner) return inner.object.userData.assembly as AssemblyName
      }
      return hits[0].object.userData.assembly as AssemblyName
    }

    const onMove = (ev: PointerEvent) => {
      const hit = pickAt(ev.clientX, ev.clientY)
      runtimeRef.current.hover = hit
      canvas.style.cursor = hit ? 'pointer' : 'grab'
      if (hit) {
        const r = stage.getBoundingClientRect()
        setHoverAsm({ name: hit, x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 12 })
      } else {
        setHoverAsm(null)
      }
    }
    const onLeave = () => {
      runtimeRef.current.hover = null
      setHoverAsm(null)
      canvas.style.cursor = 'grab'
    }
    const onDown = (ev: PointerEvent) => {
      downAt = [ev.clientX, ev.clientY]
    }
    const onUp = (ev: PointerEvent) => {
      if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return
      const hit = pickAt(ev.clientX, ev.clientY)
      runtimeRef.current.onSelect(hit === runtimeRef.current.selected ? null : hit)
    }

    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointerup', onUp)

    const updateSize = () => {
      const w = stage.clientWidth
      const h = stage.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(updateSize)
    ro.observe(stage)
    updateSize()

    let rafId = 0
    let lastT = performance.now()
    let elapsed = 0
    let lastLabelSync = 0

    const animate = () => {
      rafId = requestAnimationFrame(animate)
      const now = performance.now()
      const dt = Math.min((now - lastT) / 1000, 0.05)
      lastT = now
      elapsed += dt

      const rt = runtimeRef.current
      const diff = rt.explodeTarget - rt.explodeValue
      if (Math.abs(diff) > 0.0005) rt.explodeValue += diff * (1 - Math.exp(-dt * 7))
      else rt.explodeValue = rt.explodeTarget

      const m = rt.model
      if (m) {
        applyExplodeToModel(m, rt.explodeValue)

        // 高亮与热区逻辑：维修单选中 > 总成选中 > 悬停 > 历史报修热区
        const orderSet = new Set(rt.orderHighlight)
        const hasFocus = Boolean(rt.selected) || orderSet.size > 0
        for (const n of ASSEMBLIES) {
          const c = new THREE.Color(ASSEMBLY_COLORS[n])
          const isOrderHit = orderSet.has(n)
          const isSel = rt.selected === n || isOrderHit
          const isHover = rt.hover === n
          const heatInfo = rt.heat[n]
          const hasHeat = (heatInfo?.repairCount ?? 0) > 0
          const pulse = hasHeat ? 0.08 + Math.sin(elapsed * 3.0) * 0.04 : 0
          const k = isSel ? 0.34 : isHover ? 0.24 : pulse
          if (hasHeat && !isSel && !isHover) {
            c.set(heatInfo.worstLight === 'red' ? '#f43f5e' : '#f5b301')
          }
          m.mats[n].hi.value.copy(c).multiplyScalar(k)
          m.mats[n].dimTarget = hasFocus && !isSel && !isHover ? 0.32 : 1
          if (isSel) ensureOutline(m, n)
          if (m.mats[n].outline) m.mats[n].outline!.forEach((l) => (l.visible = isSel))
          m.mats[n].dim.value += (m.mats[n].dimTarget - m.mats[n].dim.value) * (1 - Math.exp(-dt * 10))
        }

        for (const s of m.spinners) {
          if (s.userData.spin) s.rotation.y += (s.userData.spin as number) * dt
          if (s.userData.spinZ) s.rotation.z += (s.userData.spinZ as number) * dt
        }
      }

      if (rt.tween) {
        const tw = rt.tween
        const k = easeIO(clamp01((now - tw.start) / tw.dur))
        camera.position.lerpVectors(tw.p0, tw.p1, k)
        controls.target.lerpVectors(tw.t0, tw.t1, k)
        if (k >= 1) rt.tween = null
      } else if (rt.follow && rt.home) {
        const k = easeIO(clamp01(rt.explodeValue))
        camera.position.lerpVectors(rt.home.a.pos, rt.home.b.pos, k)
        controls.target.lerpVectors(rt.home.a.target, rt.home.b.target, k)
      }

      controls.enabled = !rt.tween
      controls.update()

      gridMat.uniforms.uTime.value = elapsed
      haloMat.opacity = 0.26 + Math.sin(elapsed * 2) * 0.08
      renderer.render(scene, camera)

      // 约 20fps 更新悬浮标签坐标，减少 React 重绘开销
      if (m && now - lastLabelSync > 48) {
        lastLabelSync = now
        const w = stage.clientWidth
        const h = stage.clientHeight
        const vis = clamp01((rt.explodeValue - 0.12) / 0.28)
        if (vis <= 0.01 && !rt.selected && rt.orderHighlight.length === 0) {
          setLabels((prev) => (prev.length ? [] : prev))
        } else {
          const items: (LabelPos & { lh: number; lw: number })[] = []
          for (const n of ASSEMBLIES) {
            const g = m.A[n]
            const anchor = (g.userData.anchor as THREE.Object3D) || g
            _b.setFromObject(anchor)
            if (_b.isEmpty()) continue
            _b.getCenter(_v).project(camera)
            if (_v.z > 1) continue
            const ax = (_v.x * 0.5 + 0.5) * w
            const ay = (-_v.y * 0.5 + 0.5) * h
            const [ox, oy] = (g.userData.labelOff as [number, number]) || [80, -40]
            const k = 0.4 + 0.6 * vis
            const left = ox < 0
            const lw = 152
            const lh = 26
            const lx = left ? Math.min(Math.max(ax + ox * k, lw + 12), w - 12) : Math.max(Math.min(ax + ox * k, w - lw - 12), 12)
            const ly = Math.min(Math.max(ay + oy * k, 58), h - 68)
            const isActive = vis > 0.05 || rt.selected === n || rt.orderHighlight.includes(n)
            items.push({
              name: n,
              ax,
              ay,
              lx,
              ly,
              left,
              visible: isActive,
              color: ASSEMBLY_COLORS[n],
              count: rt.heat[n]?.repairCount ?? 0,
              lw,
              lh,
            })
          }
          setLabels(items.map(({ lw: _lw, lh: _lh, ...rest }) => rest))
        }
      }
    }

    rafId = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointerup', onUp)
      disposeBuiltModel(scene, runtimeRef.current.model)
      runtimeRef.current.model = null
      controls.dispose()
      shadowGeo.dispose()
      shadowMat.dispose()
      gridGeo.dispose()
      gridMat.dispose()
      haloGeo.dispose()
      halo2Geo.dispose()
      haloMat.dispose()
      envTex.dispose()
      pmrem.dispose()
      renderer.dispose()
    }
  }, [])

  // 2. 切换车辆或车型时重建 3D 模型
  useEffect(() => {
    const rt = runtimeRef.current
    const scene = rt.scene
    const camera = rt.camera
    const controls = rt.controls
    if (!scene || !camera || !controls) return

    disposeBuiltModel(scene, rt.model)
    const built = resolvedModel.build({ code: vehicleId, subtitle: vehicleType || resolvedModel.archetypeLabel })
    const prepared = prepareBuiltModel(built)
    scene.add(prepared.root)
    rt.model = prepared

    // 应用外壳透视态
    const xray = rt.shellMode === 'xray'
    for (const mat of prepared.shellMats) {
      const o = mat.userData.orig as { transparent: boolean; opacity: number; depthWrite: boolean }
      mat.transparent = xray ? true : o.transparent
      mat.opacity = xray ? Math.min(o.opacity, 0.13) : o.opacity
      mat.depthWrite = xray ? false : o.depthWrite
      if (mat.userData.rimMul) (mat.userData.rimMul as RimUniformRef<number>).value = xray ? 2.6 : 1
      mat.needsUpdate = true
    }
    prepared.A[ASSEMBLIES[0]].traverse((o) => {
      if (o.userData.xrayEdge) o.visible = xray
    })

    // 计算组装态与爆炸态首页相机位置
    const computeFitAt = (t: number) => {
      const N = ASSEMBLIES.length
      const stag = 0.06
      const ease = ASSEMBLIES.map((_, i) => easeIO(clamp01((t - i * stag) / (1 - (N - 1) * stag))))
      ASSEMBLIES.forEach((n, i) => prepared.A[n].position.copy(prepared.A[n].userData.dir as THREE.Vector3).multiplyScalar(ease[i]))
      for (const { o, i } of prepared.exList) {
        o.position.copy(o.userData.base as THREE.Vector3).addScaledVector(o.userData.ex as THREE.Vector3, ease[i])
      }
      prepared.root.updateMatrixWorld(true)
      const box3 = new THREE.Box3().setFromObject(prepared.root)
      const center = box3.getCenter(new THREE.Vector3())
      const radius = Math.max(1.2, box3.getSize(new THREE.Vector3()).length() * 0.5)
      const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * (t > 0 ? 0.92 : 0.86)
      return {
        pos: center.clone().addScaledVector(HOME_DIR, dist),
        target: center,
      }
    }

    const a = computeFitAt(0)
    const b = computeFitAt(1)
    computeFitAt(rt.explodeValue)

    const size = new THREE.Box3().setFromObject(prepared.root).getSize(new THREE.Vector3())
    const ringScale = Math.max(size.x, size.z) * 0.62
    rt.halo?.scale.setScalar(ringScale)
    rt.halo2?.scale.setScalar(ringScale * 1.25)

    rt.home = { a, b }
    rt.follow = true
    rt.tween = null
    const k = easeIO(clamp01(rt.explodeValue))
    camera.position.lerpVectors(a.pos, b.pos, k)
    controls.target.lerpVectors(a.target, b.target, k)
    controls.update()
  }, [vehicleId, vehicleType, resolvedModel])

  // 3. 同步透视切换
  useEffect(() => {
    const m = runtimeRef.current.model
    if (!m) return
    const x = shellMode === 'xray'
    for (const mat of m.shellMats) {
      const o = mat.userData.orig as { transparent: boolean; opacity: number; depthWrite: boolean }
      mat.transparent = x ? true : o.transparent
      mat.opacity = x ? Math.min(o.opacity, 0.13) : o.opacity
      mat.depthWrite = x ? false : o.depthWrite
      if (mat.userData.rimMul) (mat.userData.rimMul as RimUniformRef<number>).value = x ? 2.6 : 1
      mat.needsUpdate = true
    }
    m.A[ASSEMBLIES[0]].traverse((o) => {
      if (o.userData.xrayEdge) o.visible = x
    })
  }, [shellMode])

  // 4. 选中总成时平滑聚焦
  useEffect(() => {
    if (selectedAssembly) {
      runtimeRef.current.focusAssembly(selectedAssembly)
    }
  }, [selectedAssembly])

  const updateExplode = (pct: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(pct)))
    setExplodePct(clamped)
    runtimeRef.current.explodeTarget = clamped / 100
  }

  return (
    <section className="glass relative flex min-h-[540px] flex-col overflow-hidden">
      {/* 顶部 HUD */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="h-2.5 w-2.5 rounded-full bg-glow-cyan shadow-[0_0_10px_#5eead4]" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[15px] font-semibold text-ink-100">{vehicleId}</span>
              <span className="chip bg-glow-azure/15 text-glow-cyan">{resolvedModel.archetypeLabel}</span>
            </div>
            <p className="truncate text-[11px] text-ink-500">
              左键拖拽旋转 · 滚轮缩放 · 点击总成高亮定位与查看维修记录
            </p>
          </div>
        </div>

        {/* 拆解 / 透视 / 复位控制 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-space-950/60 px-3 py-1.5">
            <span className="text-[11px] text-ink-500">拆解</span>
            <input
              type="range"
              min={0}
              max={100}
              value={explodePct}
              onChange={(e) => updateExplode(Number(e.target.value))}
              className="h-1.5 w-24 cursor-pointer accent-glow-cyan"
            />
            <span className="w-9 text-right font-mono text-[11px] text-glow-cyan">{explodePct}%</span>
          </div>

          <button
            type="button"
            onClick={() => updateExplode(explodePct > 50 ? 0 : 100)}
            className={`btn h-8 px-3 text-[12px] ${explodePct > 50 ? 'btn-primary' : 'btn-ghost'}`}
          >
            {explodePct > 50 ? '还原组装' : '爆炸拆解'}
          </button>

          <div className="flex rounded-xl border border-white/[0.06] bg-space-950/60 p-0.5 text-[11.5px]">
            <button
              type="button"
              onClick={() => setShellMode('solid')}
              className={`rounded-lg px-2.5 py-1 transition-colors ${
                shellMode === 'solid' ? 'bg-glow-azure/25 text-ink-100' : 'text-ink-500 hover:text-ink-300'
              }`}
            >
              实体外观
            </button>
            <button
              type="button"
              onClick={() => setShellMode('xray')}
              className={`rounded-lg px-2.5 py-1 transition-colors ${
                shellMode === 'xray' ? 'bg-glow-cyan/20 text-glow-cyan' : 'text-ink-500 hover:text-ink-300'
              }`}
            >
              透视拆解
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onSelectAssembly(null)
              runtimeRef.current.resetCamera()
            }}
            className="btn btn-ghost h-8 px-2.5 text-[11.5px]"
          >
            视角复位
          </button>
        </div>
      </div>

      {/* Three.js 画布舞台 */}
      <div ref={stageRef} className="relative min-h-[410px] flex-1 overflow-hidden bg-[radial-gradient(600px_360px_at_50%_48%,rgba(51,140,237,0.12),transparent_72%)]">
        {webglFailed ? (
          <div className="grid h-full place-items-center p-8 text-center">
            <div>
              <p className="text-[14px] text-ink-100">当前环境不支持 3D 硬件渲染</p>
              <p className="mt-1 text-[12px] text-ink-500">下方车辆档案、折旧预警、合规倒计时与维修时间轴均可正常使用</p>
            </div>
          </div>
        ) : (
          <canvas ref={canvasRef} className="block h-full w-full outline-none" />
        )}

        {/* 悬浮引导线与总成标签 */}
        {labels.length > 0 && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full">
            {labels
              .filter((l) => l.visible)
              .map((l) => {
                const exX = l.ax + (l.lx - l.ax) * 0.55
                return (
                  <g key={l.name} opacity={selectedAssembly && selectedAssembly !== l.name ? 0.45 : 0.9}>
                    <polyline
                      fill="none"
                      stroke={l.color}
                      strokeWidth={1.2}
                      points={`${l.ax},${l.ay} ${exX},${l.ly} ${l.lx},${l.ly}`}
                    />
                    <circle cx={l.ax} cy={l.ay} r={3.5} fill={l.color} />
                  </g>
                )
              })}
          </svg>
        )}

        {labels
          .filter((l) => l.visible)
          .map((l) => (
            <button
              key={l.name}
              type="button"
              onClick={() => onSelectAssembly(selectedAssembly === l.name ? null : l.name)}
              style={{
                left: l.lx,
                top: l.ly,
                transform: `translate(${l.left ? '-100%' : '0'}, -50%)`,
                borderColor: selectedAssembly === l.name ? l.color : `${l.color}55`,
              }}
              className="absolute z-10 flex items-center gap-1.5 rounded-lg border bg-space-950/88 px-2.5 py-1 text-[11px] backdrop-blur transition-opacity hover:border-glow-cyan"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
              <span className="font-medium text-ink-100">{l.name}</span>
              <span className="font-mono text-[10px] text-ink-300">{l.count > 0 ? `${l.count}次` : '正常'}</span>
            </button>
          ))}

        {/* 悬停浮窗 */}
        {hoverAsm && (
          <div
            style={{ left: hoverAsm.x, top: hoverAsm.y, borderColor: ASSEMBLY_COLORS[hoverAsm.name] }}
            className="pointer-events-none absolute z-20 rounded-xl border bg-space-950/92 px-3 py-2 text-[11.5px] shadow-xl backdrop-blur"
          >
            <div className="font-semibold text-ink-100">{hoverAsm.name}</div>
            <div className="mt-0.5 text-ink-300">
              {assemblyHeat[hoverAsm.name]?.repairCount > 0
                ? `累计换修 ${assemblyHeat[hoverAsm.name].repairCount} 次 · ${fmtFen(assemblyHeat[hoverAsm.name].totalSpendFen)}`
                : '暂无历史报修记录 · 点击高亮'}
            </div>
          </div>
        )}
      </div>

      {/* 底部 6 大总成快捷胶囊 */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.05] px-4 py-2.5">
        {ASSEMBLIES.map((asm) => {
          const info = assemblyHeat[asm]
          const active = selectedAssembly === asm || orderHighlightAssemblies.includes(asm)
          const c = ASSEMBLY_COLORS[asm]
          return (
            <button
              key={asm}
              type="button"
              onClick={() => onSelectAssembly(selectedAssembly === asm ? null : asm)}
              style={active ? { borderColor: c, background: `${c}1f` } : undefined}
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11.5px] transition-all ${
                active ? 'text-ink-100' : 'border-white/[0.06] bg-space-950/40 text-ink-300 hover:border-white/20'
              }`}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: c }} />
              <span>{asm}</span>
              {info && info.repairCount > 0 && (
                <span
                  className="rounded-full px-1.5 py-px font-mono text-[10px] font-semibold"
                  style={{
                    color: info.worstLight === 'red' ? '#f43f5e' : '#f5b301',
                    background: info.worstLight === 'red' ? 'rgba(244,63,94,0.16)' : 'rgba(245,179,1,0.16)',
                  }}
                >
                  {info.repairCount}
                </span>
              )}
            </button>
          )
        })}
        {(selectedAssembly || orderHighlightAssemblies.length > 0) && (
          <button
            type="button"
            onClick={() => onSelectAssembly(null)}
            className="ml-auto text-[11px] text-glow-cyan hover:underline"
          >
            清除部位高亮
          </button>
        )}
      </div>
    </section>
  )
}
