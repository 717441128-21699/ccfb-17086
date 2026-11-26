import * as THREE from 'three'
import type { SwordSpec, TargetSpec } from './types'

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  draw(ctx, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

export function grassSideTexture(wet: boolean): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = wet ? '#8d7c49' : '#c9a85e'
    ctx.fillRect(0, 0, s, s)
    for (let y = 0; y < s; y += 5) {
      ctx.strokeStyle = wet ? `rgba(48,42,24,${0.18 + Math.random() * 0.22})` : `rgba(92,65,25,${0.12 + Math.random() * 0.18})`
      ctx.lineWidth = 1 + Math.random() * 2
      ctx.beginPath()
      ctx.moveTo(0, y + Math.random() * 3)
      for (let x = 0; x <= s; x += 24) ctx.lineTo(x, y + Math.sin(x * 0.03 + y) * 3 + Math.random() * 2)
      ctx.stroke()
    }
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = wet ? 'rgba(220,205,140,.16)' : 'rgba(255,235,170,.22)'
      ctx.fillRect(Math.random() * s, Math.random() * s, 8 + Math.random() * 24, 1)
    }
  })
}

export function grassCapTexture(wet: boolean): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    const c = s / 2
    ctx.fillStyle = wet ? '#c8b577' : '#efd79a'
    ctx.fillRect(0, 0, s, s)
    for (let r = 18; r < c; r += 13 + Math.random() * 5) {
      ctx.strokeStyle = wet ? 'rgba(83,67,31,.55)' : 'rgba(126,91,38,.48)'
      ctx.lineWidth = 2 + Math.random() * 2
      ctx.beginPath()
      ctx.arc(c + Math.sin(r) * 5, c + Math.cos(r * 0.7) * 4, r, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(91,65,27,.65)'
    ctx.lineWidth = 5
    ctx.beginPath()
    for (let a = 0; a < Math.PI * 8; a += 0.08) {
      const r = 5 + a * 9.2
      const x = c + Math.cos(a) * r
      const y = c + Math.sin(a) * r
      if (a === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  })
}

export function bambooSideTexture(old: boolean): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, s, 0)
    if (old) {
      grad.addColorStop(0, '#6f7445')
      grad.addColorStop(0.45, '#a4a568')
      grad.addColorStop(1, '#686d3e')
    } else {
      grad.addColorStop(0, '#347a43')
      grad.addColorStop(0.45, '#6fbd68')
      grad.addColorStop(1, '#2f7040')
    }
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, s, s)
    for (let x = 0; x < s; x += 7) {
      ctx.strokeStyle = `rgba(230,255,190,${0.05 + Math.random() * 0.12})`
      ctx.lineWidth = 1 + Math.random()
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.bezierCurveTo(x + Math.sin(x) * 10, s * 0.3, x - 8, s * 0.7, x + 4, s)
      ctx.stroke()
    }
    for (let i = 0; i < 120; i++) {
      ctx.strokeStyle = 'rgba(30,60,25,.18)'
      ctx.beginPath()
      const x = Math.random() * s
      const y = Math.random() * s
      ctx.moveTo(x, y)
      ctx.lineTo(x + 20 + Math.random() * 60, y + Math.random() * 4 - 2)
      ctx.stroke()
    }
  })
}

export function bambooCapTexture(): THREE.CanvasTexture {
  return canvasTexture(512, (ctx, s) => {
    const c = s / 2
    ctx.fillStyle = '#e8d79c'
    ctx.fillRect(0, 0, s, s)
    for (let r = 12; r < c; r += 18) {
      ctx.strokeStyle = 'rgba(116,91,43,.38)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(c, c, r, 0, Math.PI * 2)
      ctx.stroke()
    }
    for (let i = 0; i < 180; i++) {
      const a = Math.random() * Math.PI * 2
      const r = Math.random() * c * 0.9
      ctx.strokeStyle = 'rgba(91,116,54,.35)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(c + Math.cos(a) * r * 0.2, c + Math.sin(a) * r * 0.2)
      ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r)
      ctx.stroke()
    }
  })
}

export interface TargetVisual {
  root: THREE.Group
  body: THREE.Mesh
  bodyGeometry: THREE.CylinderGeometry
  outerMaterial: THREE.MeshStandardMaterial
  capMaterial: THREE.MeshStandardMaterial
  decor: THREE.Group
}

export function createTargetVisual(spec: TargetSpec): TargetVisual {
  const root = new THREE.Group()
  const isGrass = spec.kind.startsWith('grass')
  const wet = spec.kind === 'grass-soaked'
  const old = spec.kind === 'bamboo-old'

  const bodyGeometry = new THREE.CylinderGeometry(
    spec.radius * (isGrass ? 0.96 : 0.9),
    spec.radius,
    spec.height,
    64,
    8,
    false,
  )

  const sideMap = isGrass ? grassSideTexture(wet) : bambooSideTexture(old)
  if (sideMap) {
    sideMap.wrapS = sideMap.wrapT = THREE.RepeatWrapping
    sideMap.repeat.set(isGrass ? 2 : 1.4, isGrass ? 1.1 : 2.4)
  }
  const capMap = isGrass ? grassCapTexture(wet) : bambooCapTexture()
  capMap.wrapS = capMap.wrapT = THREE.RepeatWrapping
  capMap.repeat.set(1, 1)

  const outerMaterial = new THREE.MeshStandardMaterial({
    map: sideMap,
    color: 0xffffff,
    roughness: isGrass ? 0.96 : 0.72,
    metalness: 0,
  })
  const capMaterial = new THREE.MeshStandardMaterial({
    map: capMap,
    color: 0xffffff,
    roughness: 0.92,
    side: THREE.DoubleSide,
  })

  const body = new THREE.Mesh(bodyGeometry, [outerMaterial, capMaterial, capMaterial] as unknown as THREE.Material)
  body.castShadow = true
  body.receiveShadow = true
  root.add(body)

  const decor = new THREE.Group()
  if (isGrass) {
    const ringMat = new THREE.MeshStandardMaterial({ color: wet ? 0x67572f : 0x9b7436, roughness: 1 })
    for (let i = 1; i <= spec.layers; i++) {
      const r = spec.radius * (0.25 + (i / spec.layers) * 0.72)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0025, 6, 80), ringMat)
      ring.rotation.x = Math.PI / 2
      ring.position.y = spec.height / 2 + 0.004
      decor.add(ring)
    }
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x5c3d22, roughness: 1 })
    for (const y of [-spec.height * 0.28, spec.height * 0.26]) {
      const rope = new THREE.Mesh(new THREE.TorusGeometry(spec.radius * 1.01, 0.008, 8, 64), ropeMat)
      rope.rotation.x = Math.PI / 2
      rope.position.y = y
      rope.castShadow = true
      decor.add(rope)
    }
  } else {
    const nodeMat = new THREE.MeshStandardMaterial({ color: old ? 0x6d6135 : 0x3d703d, roughness: 0.86 })
    for (let i = 0; i < spec.nodes; i++) {
      const y = -spec.height / 2 + ((i + 1) / (spec.nodes + 1)) * spec.height
      const node = new THREE.Mesh(
        new THREE.CylinderGeometry(spec.radius * 1.12, spec.radius * 1.1, 0.045, 64),
        nodeMat,
      )
      node.position.y = y
      node.castShadow = true
      node.receiveShadow = true
      decor.add(node)
      const ridge = new THREE.Mesh(new THREE.TorusGeometry(spec.radius * 1.11, 0.006, 8, 64), nodeMat)
      ridge.rotation.x = Math.PI / 2
      ridge.position.y = y + 0.024
      decor.add(ridge)
    }
  }
  root.add(decor)
  return { root, body, bodyGeometry, outerMaterial, capMaterial, decor }
}

export interface SwordVisual {
  group: THREE.Group
  bladeMesh: THREE.Mesh
  applyBend: (bendRad: number) => void
  dispose: () => void
}

export function createSwordVisual(sword: SwordSpec): SwordVisual {
  const group = new THREE.Group()
  const shape = new THREE.Shape()
  const segments = 28
  const widthAt = (t: number) => 0.034 * (1 - Math.pow(t, 2.4) * 0.96) + 0.004

  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const x = sword.length * t
    const y = sword.curvature * t * t - widthAt(t) * 0.52
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  for (let i = segments; i >= 0; i--) {
    const t = i / segments
    const x = sword.length * t
    const y = sword.curvature * t * t + widthAt(t) * 0.48
    shape.lineTo(x, y)
  }
  shape.closePath()

  const bladeGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.0014,
    bevelSize: 0.0012,
    bevelSegments: 1,
    steps: 1,
  })
  bladeGeometry.translate(0, 0, -0.003)
  const basePositions = new Float32Array(bladeGeometry.getAttribute('position').array as Float32Array)

  const bladeMaterial = new THREE.MeshStandardMaterial({
    color: 0xdde8f0,
    metalness: 0.88,
    roughness: 0.22,
    emissive: new THREE.Color(sword.color).multiplyScalar(0.04),
  })
  const bladeMesh = new THREE.Mesh(bladeGeometry, bladeMaterial)
  bladeMesh.castShadow = true
  group.add(bladeMesh)

  const edgeLineGeometry = new THREE.BufferGeometry()
  const edgePoints: THREE.Vector3[] = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    edgePoints.push(new THREE.Vector3(sword.length * t, sword.curvature * t * t - widthAt(t) * 0.55, 0.006))
  }
  edgeLineGeometry.setFromPoints(edgePoints)
  const edgeLine = new THREE.Line(
    edgeLineGeometry,
    new THREE.LineBasicMaterial({ color: sword.color, transparent: true, opacity: 0.8 }),
  )
  group.add(edgeLine)

  const guard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.009, 32),
    new THREE.MeshStandardMaterial({ color: 0x2b2118, metalness: 0.55, roughness: 0.38 }),
  )
  guard.rotation.z = Math.PI / 2
  guard.position.x = -0.006
  guard.castShadow = true
  group.add(guard)

  const handleMat = new THREE.MeshStandardMaterial({ color: 0x241713, roughness: 0.82 })
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.255, 18), handleMat)
  handle.rotation.z = Math.PI / 2
  handle.position.x = -0.137
  handle.castShadow = true
  group.add(handle)

  const wrapMat = new THREE.MeshStandardMaterial({ color: sword.color, roughness: 0.65 })
  for (let i = 0; i < 9; i++) {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.0205, 0.0022, 6, 18), wrapMat)
    wrap.rotation.y = Math.PI / 2
    wrap.position.x = -0.035 - i * 0.025
    group.add(wrap)
  }
  const pommel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.021, 0.026, 18),
    new THREE.MeshStandardMaterial({ color: 0x6b4a22, metalness: 0.7, roughness: 0.32 }),
  )
  pommel.rotation.z = Math.PI / 2
  pommel.position.x = -0.272
  pommel.castShadow = true
  group.add(pommel)

  let lastBend = 0
  const applyBend = (bendRad: number) => {
    if (Math.abs(bendRad - lastBend) < 0.0008) return
    lastBend = bendRad
    const attr = bladeGeometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < attr.count; i++) {
      const bx = basePositions[i * 3]
      const by = basePositions[i * 3 + 1]
      const t = THREE.MathUtils.clamp(bx / sword.length, 0, 1)
      attr.setY(i, by + bendRad * t * t * sword.length)
    }
    attr.needsUpdate = true
    bladeGeometry.computeVertexNormals()

    const lineAttr = edgeLineGeometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const x = sword.length * t
      const baseY = sword.curvature * t * t - widthAt(t) * 0.55
      lineAttr.setY(i, baseY + bendRad * t * t * sword.length)
    }
    lineAttr.needsUpdate = true
  }

  const dispose = () => {
    bladeGeometry.dispose()
    edgeLineGeometry.dispose()
    bladeMaterial.dispose()
  }

  return { group, bladeMesh, applyBend, dispose }
}

export interface DisposableLike {
  dispose(): void
}

export function createDojoEnvironment(scene: THREE.Scene): DisposableLike[] {
  const disposables: DisposableLike[] = []
  const woodTex = canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = '#7a4f2d'
    ctx.fillRect(0, 0, s, s)
    for (let x = 0; x < s; x += 64) {
      ctx.fillStyle = x % 128 === 0 ? '#8a5c35' : '#6e4527'
      ctx.fillRect(x, 0, 62, s)
      ctx.strokeStyle = 'rgba(35,20,10,.55)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, s)
      ctx.stroke()
      for (let i = 0; i < 24; i++) {
        ctx.strokeStyle = 'rgba(45,25,12,.18)'
        ctx.beginPath()
        const y = Math.random() * s
        ctx.moveTo(x + 5, y)
        ctx.bezierCurveTo(x + 20, y + 12, x + 42, y - 12, x + 58, y + 4)
        ctx.stroke()
      }
    }
  })
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping
  woodTex.repeat.set(4, 4)

  const floorMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.72, metalness: 0 })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd8c39a, roughness: 0.96 })
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(10, 4.2), wallMat)
  backWall.position.set(0, 2.1, -2.2)
  backWall.receiveShadow = true
  scene.add(backWall)

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4b2e1b, roughness: 0.78 })
  for (const x of [-2.4, 2.4]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.4, 0.18), woodMat)
    pillar.position.set(x, 1.7, -2.05)
    pillar.castShadow = true
    pillar.receiveShadow = true
    scene.add(pillar)
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.18, 0.2), woodMat)
  beam.position.set(0, 3.25, -2.04)
  beam.castShadow = true
  scene.add(beam)

  // 靶桩
  const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.052, 1.05, 16), woodMat)
  stake.position.set(0, 0.525, 0)
  stake.castShadow = true
  stake.receiveShadow = true
  scene.add(stake)
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.055, 0.07), woodMat)
  cross.position.set(0, 0.82, 0)
  cross.castShadow = true
  cross.receiveShadow = true
  scene.add(cross)

  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0xffe0a3, emissive: 0xffa84d, emissiveIntensity: 1.4 }),
  )
  lamp.position.set(-1.6, 2.85, 0.55)
  scene.add(lamp)
  const point = new THREE.PointLight(0xffb36b, 18, 5, 1.8)
  point.position.copy(lamp.position)
  scene.add(point)

  disposables.push(woodTex, floorMat, wallMat, woodMat)
  return disposables
}
