import * as THREE from 'three'
import * as CANNON from 'cannon-es'
import { SwingInput } from './input'
import { createDojoEnvironment, createSwordVisual, createTargetVisual, type DisposableLike, type SwordVisual, type TargetVisual } from './visuals'
import { createSplitHalves } from './splitting'
import {
  acuteAngleDeg,
  bladeLocalPoint,
  clamp,
  computeEdgeDamage,
  computeResistance,
  DEG,
  effectiveBladeEnergy,
  estimateBendRad,
  hasujiProfile,
  lineAngleDeg,
  makeRecordId,
  scoreCut,
} from './cutting'
import type { CutFrame, CutRecord, HudState, SwordCondition, SwordSpec, TargetSpec } from './types'

interface ContactSample {
  t: number
  point: THREE.Vector3
  velocity: THREE.Vector2
  speed: number
  bladeAngleDeg: number
  betaDeg: number
  penetration: number
}

interface ActiveCut {
  targetId: string
  startElapsedMs: number
  startPoint: THREE.Vector3
  dir: THREE.Vector2
  cutAngleDeg: number
  requiredDepth: number
  contactT: number
  depth: number
  travel: number
  frames: CutFrame[]
  hitNodes: number[]
  stuckTimer: number
  noContactTimer: number
  stallCount: number
  stuckAnnounced: boolean
  chipDamage: number
  rollDamage: number
  bendAdded: number
  maxBeta: number
  totalResistance: number
  lastSpeed: number
  lastEnergy: number
  lastBetaDeg: number
  lastVelocityAngleDeg: number
  lastBladeAngleDeg: number
  lastResistanceN: number
  lastSideForceN: number
  lastFiberMul: number
  lastLayerMul: number
  lastNodeMul: number
  finished: boolean
}

interface PhysicsPiece {
  body: CANNON.Body
  object: THREE.Object3D
}

export interface DojoGameOptions {
  container: HTMLElement
  sword: SwordSpec
  target: TargetSpec
  condition: SwordCondition
  hasujiLimit: number
  guide: boolean
  examId?: string | null
  onHud?: (hud: HudState) => void
  onFinalized?: (record: CutRecord) => void
  onConditionChange?: (condition: SwordCondition) => void
  onMessage?: (message: string, tone?: 'info' | 'good' | 'bad' | 'warn') => void
}

const SAMPLE_COUNT = 42

export class DojoGame {
  private container: HTMLElement
  private options: DojoGameOptions
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private world: CANNON.World
  private pieceMaterial!: CANNON.Material
  private input: SwingInput
  private resizeObserver: ResizeObserver
  private clock = new THREE.Clock()
  private raf = 0
  private disposed = false
  private envDisposables: DisposableLike[] = []

  private sword: SwordSpec
  private target: TargetSpec
  private condition: SwordCondition
  private hasujiLimit: number
  private guide: boolean

  private swordVisual!: SwordVisual
  private targetVisual!: TargetVisual
  private targetPosition = new THREE.Vector3()
  private targetLocked = false

  private rootPos = new THREE.Vector3(-0.28, 1.52, 0)
  private rootVel = new THREE.Vector3()
  private angle = -42 * DEG
  private angularVel = 0
  private desiredAngle = -42 * DEG
  private idleTimer = 0
  private elasticBend = 0

  private samplePoints: THREE.Vector3[] = []
  private prevSamplePoints: THREE.Vector3[] = []

  private activeCut: ActiveCut | null = null
  private gash: THREE.Mesh | null = null
  private pieces: PhysicsPiece[] = []
  private trailLine!: THREE.Line
  private trailPositions: THREE.Vector3[] = []
  private guideLine!: THREE.Line
  private contactMarker!: THREE.Mesh

  private elapsed = 0
  private fps = 60
  private fpsTimer = 0
  private fpsFrames = 0
  private lastHudEmit = 0
  private lastMessage = ''

  constructor(options: DojoGameOptions) {
    this.options = options
    this.container = options.container
    this.sword = options.sword
    this.target = options.target
    this.condition = options.condition
    this.hasujiLimit = options.hasujiLimit
    this.guide = options.guide

    const width = Math.max(1, this.container.clientWidth)
    const height = Math.max(1, this.container.clientHeight)

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(width, height, false)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.domElement.className = 'dojo-canvas'
    this.container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 50)
    this.camera.position.set(0.12, 1.62, 3.25)
    this.camera.lookAt(0, 1.3, 0)

    this.scene.background = new THREE.Color(0x17110d)
    this.scene.fog = new THREE.Fog(0x17110d, 4.2, 8.5)

    const hemi = new THREE.HemisphereLight(0xffe6bd, 0x2b2118, 1.65)
    this.scene.add(hemi)
    const sun = new THREE.DirectionalLight(0xffd6a0, 3.1)
    sun.position.set(2.4, 4.4, 3.2)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.left = -2.4
    sun.shadow.camera.right = 2.4
    sun.shadow.camera.top = 3.2
    sun.shadow.camera.bottom = -0.8
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 9
    this.scene.add(sun)
    const rim = new THREE.DirectionalLight(0x8fc7ff, 0.8)
    rim.position.set(-3, 2.4, -2)
    this.scene.add(rim)

    this.envDisposables = createDojoEnvironment(this.scene)

    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) })
    this.world.broadphase = new CANNON.SAPBroadphase(this.world)
    ;(this.world.solver as CANNON.GSSolver).iterations = 8
    const groundMat = new CANNON.Material('ground')
    const pieceMat = new CANNON.Material('piece')
    this.world.addContactMaterial(new CANNON.ContactMaterial(groundMat, pieceMat, { friction: 0.72, restitution: 0.08 }))
    this.world.addContactMaterial(new CANNON.ContactMaterial(pieceMat, pieceMat, { friction: 0.45, restitution: 0.04 }))
    const groundBody = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Plane() })
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0)
    this.world.addBody(groundBody)
    this.pieceMaterial = pieceMat

    this.input = new SwingInput(this.renderer.domElement, this.camera)

    this.createTrailAndMarker()
    this.createSword()
    this.createTarget(this.target)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.container)

    this.clock.start()
    ;(window as unknown as { __dojoGame?: DojoGame }).__dojoGame = this
    this.animate()
    this.emitMessage('移动鼠标或左摇杆挥刀；按住左键 / RT 可加强送刀', 'info')
  }

  // ---------- scene construction ----------

  private createTrailAndMarker() {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Array(40 * 3).fill(0), 3))
    this.trailLine = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.58 }),
    )
    this.trailLine.frustumCulled = false
    this.scene.add(this.trailLine)

    this.guideLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({ color: 0x7cd7ff, dashSize: 0.055, gapSize: 0.04, transparent: true, opacity: 0.55 }),
    )
    this.guideLine.visible = this.guide
    this.scene.add(this.guideLine)

    this.contactMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.026, 0.038, 28),
      new THREE.MeshBasicMaterial({ color: 0xff5a4e, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false }),
    )
    this.contactMarker.visible = false
    this.contactMarker.renderOrder = 5
    this.scene.add(this.contactMarker)
  }

  private createSword() {
    if (this.swordVisual) {
      this.scene.remove(this.swordVisual.group)
      this.swordVisual.dispose()
    }
    this.swordVisual = createSwordVisual(this.sword)
    this.scene.add(this.swordVisual.group)
    this.rootPos.set(-0.28, 1.52, 0)
    this.rootVel.set(0, 0, 0)
    this.angle = -42 * DEG
    this.desiredAngle = this.angle
    this.angularVel = 0
    this.elasticBend = 0
    this.swordVisual.applyBend(this.condition.permanentBend)
    this.updateSwordObject()
    this.samplePoints = Array.from({ length: SAMPLE_COUNT + 1 }, (_, i) => this.sampleWorldPoint(i / SAMPLE_COUNT))
    this.prevSamplePoints = this.samplePoints.map((p) => p.clone())
    this.input.resetPosition(-0.28, 1.52)
  }

  private disposeHierarchy(object: THREE.Object3D) {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined
      const materials = Array.isArray(material) ? material : material ? [material] : []
      for (const mat of materials) {
        const standard = mat as THREE.MeshStandardMaterial
        standard.map?.dispose()
        mat.dispose()
      }
    })
  }

  private clearTargetObjects() {
    if (this.targetVisual) {
      this.scene.remove(this.targetVisual.root)
      this.disposeHierarchy(this.targetVisual.root)
    }
    if (this.gash) {
      this.scene.remove(this.gash)
      this.gash.geometry.dispose()
      ;(this.gash.material as THREE.Material).dispose()
      this.gash = null
    }
    for (const p of this.pieces) {
      this.scene.remove(p.object)
      this.disposeHierarchy(p.object)
      this.world.removeBody(p.body)
    }
    this.pieces = []
  }

  private createTarget(spec: TargetSpec) {
    this.clearTargetObjects()
    this.target = spec
    this.targetVisual = createTargetVisual(spec)
    this.targetPosition.set(0, 0.86 + spec.height / 2, 0)
    this.targetVisual.root.position.copy(this.targetPosition)
    this.scene.add(this.targetVisual.root)
    this.targetLocked = false
    this.activeCut = null
  }

  setTarget(spec: TargetSpec) {
    this.createTarget(spec)
    this.resetSwordOnly()
  }

  setSword(spec: SwordSpec, condition?: SwordCondition) {
    this.sword = spec
    if (condition) this.condition = condition
    this.createSword()
  }

  setCondition(condition: SwordCondition) {
    this.condition = condition
    this.swordVisual?.applyBend(this.elasticBend + this.condition.permanentBend)
  }

  setHasujiLimit(v: number) {
    this.hasujiLimit = v
  }

  setGuide(v: boolean) {
    this.guide = v
    if (this.guideLine) this.guideLine.visible = v
  }

  resetTarget() {
    if (this.activeCut && !this.activeCut.finished) {
      this.finalizeCut(false, '重置时刀仍停在靶中')
    }
    this.createTarget(this.target)
    this.resetSwordOnly()
  }

  private resetSwordOnly() {
    this.rootPos.set(-0.28, 1.52, 0)
    this.rootVel.set(0, 0, 0)
    this.angle = -42 * DEG
    this.desiredAngle = this.angle
    this.angularVel = 0
    this.elasticBend = 0
    this.trailPositions = []
    this.input.resetPosition(-0.28, 1.52)
    this.updateSwordObject()
    this.samplePoints = Array.from({ length: SAMPLE_COUNT + 1 }, (_, i) => this.sampleWorldPoint(i / SAMPLE_COUNT))
    this.prevSamplePoints = this.samplePoints.map((p) => p.clone())
  }

  // ---------- geometry / contact ----------

  private updateSwordObject() {
    this.swordVisual.group.position.copy(this.rootPos)
    this.swordVisual.group.rotation.z = this.angle
  }

  private sampleWorldPoint(t: number): THREE.Vector3 {
    const local = bladeLocalPoint(this.sword, t, this.elasticBend + this.condition.permanentBend)
    const c = Math.cos(this.angle)
    const s = Math.sin(this.angle)
    return new THREE.Vector3(
      this.rootPos.x + c * local.x - s * local.y,
      this.rootPos.y + s * local.x + c * local.y,
      0,
    )
  }

  private targetRect() {
    return {
      minX: this.targetPosition.x - this.target.radius,
      maxX: this.targetPosition.x + this.target.radius,
      minY: this.targetPosition.y - this.target.height / 2,
      maxY: this.targetPosition.y + this.target.height / 2,
    }
  }

  private insideTarget(p: THREE.Vector3, rect = this.targetRect()): boolean {
    return p.x >= rect.minX && p.x <= rect.maxX && p.y >= rect.minY && p.y <= rect.maxY
  }

  private rayExitDistance(origin: THREE.Vector3, dir: THREE.Vector2, rect = this.targetRect()): number {
    let tMin = -Infinity
    let tMax = Infinity
    const axes: Array<[number, number, number, number]> = [
      [origin.x, dir.x, rect.minX, rect.maxX],
      [origin.y, dir.y, rect.minY, rect.maxY],
    ]
    for (const [o, d, min, max] of axes) {
      if (Math.abs(d) < 1e-6) {
        if (o < min || o > max) return 0
      } else {
        let t1 = (min - o) / d
        let t2 = (max - o) / d
        if (t1 > t2) [t1, t2] = [t2, t1]
        tMin = Math.max(tMin, t1)
        tMax = Math.min(tMax, t2)
      }
    }
    if (tMax < 0 || tMax < tMin) return 0
    return Math.max(0.04, tMax - Math.max(0, tMin))
  }

  private evaluateContact(): ContactSample | null {
    const rect = this.targetRect()
    let best: ContactSample | null = null
    const newPoints: THREE.Vector3[] = []

    for (let i = 0; i <= SAMPLE_COUNT; i++) {
      const t = i / SAMPLE_COUNT
      const p = this.sampleWorldPoint(t)
      newPoints.push(p)
      const r = new THREE.Vector2(p.x - this.rootPos.x, p.y - this.rootPos.y)
      const v = new THREE.Vector2(
        this.rootVel.x - this.angularVel * r.y,
        this.rootVel.y + this.angularVel * r.x,
      )
      const speed = v.length()
      const local = bladeLocalPoint(this.sword, t, this.elasticBend + this.condition.permanentBend)
      const bladeAngleDeg = this.angle / DEG + local.tangentAngleDeg
      let velocityAngle: number
      if (speed > 0.22) {
        velocityAngle = Math.atan2(v.y, v.x) / DEG
      } else if (this.activeCut) {
        velocityAngle = Math.atan2(this.activeCut.dir.y, this.activeCut.dir.x) / DEG
      } else if (this.input.velocity.length() > 0.22) {
        velocityAngle = Math.atan2(this.input.velocity.y, this.input.velocity.x) / DEG
      } else {
        velocityAngle = bladeAngleDeg
      }
      const betaDeg = acuteAngleDeg(bladeAngleDeg, velocityAngle)

      const consider = (q: THREE.Vector3) => {
        if (!this.insideTarget(q, rect)) return
        const penetration =
          this.target.radius - Math.abs(q.x - this.targetPosition.x) +
          Math.max(0, this.target.height / 2 - Math.abs(q.y - this.targetPosition.y)) * 0.15
        if (!best || penetration > best.penetration) {
          best = { t, point: q.clone(), velocity: v.clone(), speed, bladeAngleDeg, betaDeg, penetration }
        }
      }

      consider(p)
      const prev = this.prevSamplePoints[i] ?? p
      for (let k = 1; k <= 4; k++) consider(prev.clone().lerp(p, k / 4))
      if (i < SAMPLE_COUNT) {
        const next = this.sampleWorldPoint((i + 1) / SAMPLE_COUNT)
        for (let k = 1; k <= 2; k++) consider(p.clone().lerp(next, k / 2))
      }
    }
    this.samplePoints = newPoints
    return best
  }

  // ---------- main loop ----------

  private resize() {
    if (this.disposed) return
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private animate = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.animate)
    const rawDt = this.clock.getDelta()
    const dt = Math.min(rawDt, 0.033)
    this.elapsed += dt

    this.fpsTimer += rawDt
    this.fpsFrames++
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTimer)
      this.fpsTimer = 0
      this.fpsFrames = 0
    }

    this.input.update(dt)
    const sub = 3
    const h = dt / sub
    for (let i = 0; i < sub; i++) this.physicsSubstep(h)
    if (this.activeCut && !this.activeCut.finished) this.updateCutState(0, true)

    this.world.step(1 / 60, dt, 3)
    this.syncPieces()
    this.updateTrail(dt)
    this.updateGuide()
    this.updateGash()
    this.renderer.render(this.scene, this.camera)
    this.emitHud()
  }

  private physicsSubstep(dt: number) {
    const preContact = this.targetLocked ? null : this.evaluateContact()

    if (!this.activeCut && preContact && preContact.speed > 1.15 && !this.targetLocked) {
      this.startCut(preContact)
    }

    // 手腕弹簧：玩家轨迹通过弹簧持续给刀身输入能量。
    const k = this.sword.mass * 235
    const c = 2 * Math.sqrt(k * this.sword.mass) * 1.02
    const force = new THREE.Vector2(
      k * (this.input.position.x - this.rootPos.x) + c * (this.input.velocity.x - this.rootVel.x),
      k * (this.input.position.y - this.rootPos.y) + c * (this.input.velocity.y - this.rootVel.y),
    )
    const maxGrip = this.sword.gripForce * (this.input.grip ? 1.08 : 0.82)
    if (force.length() > maxGrip) force.setLength(maxGrip)

    this.rootVel.x += force.x / this.sword.mass * dt
    this.rootVel.y += force.y / this.sword.mass * dt

    // 朝向弹簧。没有斩切且手停住时回到中段架势。
    const inputSpeed = this.input.velocity.length()
    if (!this.activeCut && inputSpeed < 0.55) {
      this.idleTimer += dt
      if (this.idleTimer > 0.55) this.desiredAngle = -42 * DEG + this.input.trimDeg * DEG * 0.25
    } else {
      this.idleTimer = 0
      if (inputSpeed > 0.75) {
        const moveAngle = Math.atan2(this.input.velocity.y, this.input.velocity.x)
        this.desiredAngle = moveAngle + this.input.trimDeg * DEG
      }
    }

    let delta = this.desiredAngle - this.angle
    while (delta > Math.PI) delta -= Math.PI * 2
    while (delta < -Math.PI) delta += Math.PI * 2
    const handling = this.sword.id === 'kurogane' ? 0.82 : this.sword.id === 'konohana' ? 1.28 : 1.08
    const angAcc = 62 * handling * delta - 15.5 * Math.sqrt(handling) * this.angularVel
    this.angularVel += angAcc * dt
    this.angularVel = clamp(this.angularVel, -24, 24)
    this.angle += this.angularVel * dt

    this.rootPos.addScaledVector(this.rootVel, dt)
    this.rootPos.x = clamp(this.rootPos.x, -1.25, 1.25)
    this.rootPos.y = clamp(this.rootPos.y, 0.25, 2.55)

    this.elasticBend += (0 - this.elasticBend) * (1 - Math.exp(-9 * dt))
    this.swordVisual.applyBend(this.elasticBend + this.condition.permanentBend)
    this.updateSwordObject()

    // 用本子步实际扫过的刃点做连续碰撞，避免高速穿透。
    this.prevSamplePoints = this.samplePoints.map((p) => p.clone())
    const contact = this.targetLocked ? null : this.evaluateContact()

    if (this.activeCut && !this.activeCut.finished) {
      this.resolveCutEnergy(contact, dt, preContact?.point ?? null)
      this.updateCutState(dt, false)
    }
  }

  // ---------- cutting ----------

  private startCut(contact: ContactSample) {
    const velocityDir = contact.speed > 0.2 ? contact.velocity.clone().normalize() : new THREE.Vector2(1, -0.2)
    const required = this.rayExitDistance(contact.point, velocityDir)
    if (required < 0.055) return

    const cutAngleDeg = lineAngleDeg(Math.atan2(velocityDir.y, velocityDir.x) / DEG)
    this.activeCut = {
      targetId: this.target.id,
      startElapsedMs: this.elapsed * 1000,
      startPoint: contact.point.clone(),
      dir: velocityDir,
      cutAngleDeg,
      requiredDepth: required,
      contactT: contact.t,
      depth: 0,
      travel: 0,
      frames: [],
      hitNodes: [],
      stuckTimer: 0,
      noContactTimer: 0,
      stallCount: 0,
      stuckAnnounced: false,
      chipDamage: 0,
      rollDamage: 0,
      bendAdded: 0,
      maxBeta: contact.betaDeg,
      totalResistance: 0,
      lastSpeed: contact.speed,
      lastEnergy: effectiveBladeEnergy(this.sword, contact.t, contact.speed),
      lastBetaDeg: contact.betaDeg,
      lastVelocityAngleDeg: Math.atan2(contact.velocity.y, contact.velocity.x) / DEG,
      lastBladeAngleDeg: contact.bladeAngleDeg,
      lastResistanceN: 0,
      lastSideForceN: 0,
      lastFiberMul: 1,
      lastLayerMul: 1,
      lastNodeMul: 1,
      finished: false,
    }
    this.ensureGash()
    this.emitMessage('入刀：保持刃筋与轨迹一致', 'info')
  }

  private ensureGash() {
    if (this.gash) return
    this.gash = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.018, 0.008),
      new THREE.MeshBasicMaterial({ color: 0x2a160b, transparent: true, opacity: 0.82 }),
    )
    this.gash.visible = false
    this.scene.add(this.gash)
  }

  private nodeNear(p: THREE.Vector3): number {
    if (!this.target.nodes) return -1
    const localY = p.y - this.targetPosition.y
    for (let i = 0; i < this.target.nodes; i++) {
      const y = -this.target.height / 2 + ((i + 1) / (this.target.nodes + 1)) * this.target.height
      if (Math.abs(localY - y) < 0.04) return i
    }
    return -1
  }

  private resolveCutEnergy(contact: ContactSample | null, dt: number, previousPoint: THREE.Vector3 | null) {
    const cut = this.activeCut
    if (!cut || cut.finished) return

    if (!contact) {
      cut.noContactTimer += dt
      return
    }
    cut.noContactTimer = 0
    cut.contactT = THREE.MathUtils.lerp(cut.contactT, contact.t, 0.35)

    const nodeIndex = this.nodeNear(contact.point)
    const atNode = nodeIndex >= 0
    const resistance = computeResistance({
      sword: this.sword,
      target: this.target,
      betaDeg: contact.betaDeg,
      bladeAngleDeg: contact.bladeAngleDeg,
      depth: cut.depth,
      atNode,
      edgeCondition: this.condition.edge,
      hasujiLimitDeg: this.hasujiLimit,
    })

    // 能量法：刃点动能 + 手腕持续送刀的净功，对抗纤维推开阻力。
    const effectiveMass = this.sword.mass * this.sword.balance * (0.72 + 0.28 * contact.t)
    const energy = 0.5 * effectiveMass * contact.speed * contact.speed
    const wristAlignment = 0.25 + 0.75 * Math.max(0, Math.cos(contact.betaDeg * DEG))
    const wristDriveN = this.sword.gripForce * (this.input.grip ? 0.48 : 0.3) * wristAlignment
    const netResistanceN = Math.max(24, resistance.forceN - wristDriveN)
    cut.lastSpeed = contact.speed
    cut.lastEnergy = energy
    const sweptStep = previousPoint ? previousPoint.distanceTo(contact.point) : contact.speed * dt
    // 刃筋直接决定同一挥速下有多少位移真正变成切入；超过阈值后深度因子快速塌陷。
    const hasuji = hasujiProfile(contact.betaDeg, this.hasujiLimit)
    const geometricStep = sweptStep * hasuji.depthFactor
    const energyDepth = energy / netResistanceN
    const remaining = Math.max(0, cut.requiredDepth - cut.depth)
    const advance = clamp(Math.min(geometricStep, energyDepth), 0, remaining)
    cut.depth += advance

    // 按净阻力 × 前进距离扣除动能；手腕弹簧会在下一子步继续补充能量。
    const work = netResistanceN * advance
    const energyAfter = Math.max(0, energy - work)
    const velocityScale = energy > 1e-6 ? clamp(Math.sqrt(energyAfter / energy), 0, 1) : 0
    this.rootVel.multiplyScalar(velocityScale)
    // 进给动能被扣除，但保留一部分手腕转腕修正能力，避免一卡住就永远无法修正刃筋。
    this.angularVel *= 0.35 + 0.65 * velocityScale

    const sideForce =
      resistance.forceN *
      (0.08 + 0.92 * Math.pow(Math.sin(contact.betaDeg * DEG), 1.55))
    cut.lastBetaDeg = contact.betaDeg
    cut.lastVelocityAngleDeg = Math.atan2(contact.velocity.y, contact.velocity.x) / DEG
    cut.lastBladeAngleDeg = contact.bladeAngleDeg
    cut.lastResistanceN = resistance.forceN
    cut.lastSideForceN = sideForce
    cut.lastFiberMul = resistance.fiberMul
    cut.lastLayerMul = resistance.layerMul
    cut.lastNodeMul = resistance.nodeMul
    const bend = estimateBendRad(this.sword, contact.t, sideForce)
    this.elasticBend = THREE.MathUtils.lerp(this.elasticBend, Math.min(0.34, bend), 1 - Math.exp(-22 * dt))
    if (bend > 0.17) {
      const added = Math.max(0, bend - 0.17) * dt * 0.55
      this.condition.permanentBend = clamp(this.condition.permanentBend + added, 0, 0.42)
      cut.bendAdded += added
      this.options.onConditionChange?.(this.condition)
    }

    if (atNode && nodeIndex >= 0 && !cut.hitNodes.includes(nodeIndex)) {
      cut.hitNodes.push(nodeIndex)
      const damage = computeEdgeDamage({
        sword: this.sword,
        target: this.target,
        speed: contact.speed,
        resistanceN: resistance.forceN,
        betaDeg: contact.betaDeg,
      })
      cut.chipDamage += damage.chip
      cut.rollDamage += damage.roll
      this.condition.edge = clamp(this.condition.edge - damage.chip - damage.roll, 0, 100)
      this.condition.chips += damage.chip * 0.08
      this.condition.rolls += damage.roll * 0.08
      this.options.onConditionChange?.(this.condition)
      if (damage.chip > damage.roll && damage.chip > 2) this.emitMessage(`竹节反震：${this.sword.name} 刃口崩口 -${damage.chip.toFixed(1)}`, 'bad')
      else if (damage.roll > 2) this.emitMessage(`竹节顶住软刃：${this.sword.name} 出现卷刃 -${damage.roll.toFixed(1)}`, 'warn')
      else this.emitMessage('斩过竹节，刃口承受一次硬反震', 'warn')
    }

    cut.maxBeta = Math.max(cut.maxBeta, contact.betaDeg)
    cut.totalResistance += resistance.forceN * dt
  }

  private updateCutState(dt: number, pushFrame: boolean) {
    const cut = this.activeCut
    if (!cut || cut.finished) return
    const contact = this.evaluateContact()
    const p = contact?.point ?? this.sampleWorldPoint(cut.contactT)
    const travel = new THREE.Vector2(p.x - cut.startPoint.x, p.y - cut.startPoint.y).dot(cut.dir)
    cut.travel = travel
    // 深度以能量积分 resolveCutEnergy 为准；几何位移只用于拔刀和视觉位置。
    cut.depth = clamp(cut.depth, 0, cut.requiredDepth)

    const speed = cut.lastSpeed || contact?.speed || this.rootVel.length()
    if (speed < 0.55 && cut.depth < cut.requiredDepth - 0.025) {
      cut.stuckTimer += dt
      if (cut.stuckTimer > 0.22 && !cut.stuckAnnounced) {
        cut.stuckAnnounced = true
        cut.stallCount += 1
        this.emitMessage('刀被纤维咬住：动能已尽，刃筋偏斜使阻力激增', 'bad')
      }
    } else if (speed > 0.8) {
      cut.stuckTimer = Math.max(0, cut.stuckTimer - dt * 1.8)
      cut.stuckAnnounced = false
    }

    if (contact) {
      const frame: CutFrame = {
        tMs: Math.round(this.elapsed * 1000 - cut.startElapsedMs),
        depth: cut.depth,
        requiredDepth: cut.requiredDepth,
        betaDeg: cut.lastBetaDeg || contact.betaDeg,
        speed: cut.lastSpeed || contact.speed,
        resistanceN: cut.lastResistanceN,
        energyJ: cut.lastEnergy,
        sideForceN: cut.lastSideForceN,
        fiberMul: cut.lastFiberMul,
        layerMul: cut.lastLayerMul,
        nodeMul: cut.lastNodeMul,
        bladeAngleDeg: cut.lastBladeAngleDeg || contact.bladeAngleDeg,
        velocityAngleDeg: cut.lastVelocityAngleDeg,
        contactT: contact.t,
        x: contact.point.x,
        y: contact.point.y,
        stuck: cut.stuckAnnounced,
      }
      if (pushFrame) {
        cut.frames.push(frame)
        if (cut.frames.length > 240) cut.frames.shift()
      }

      this.contactMarker.visible = true
      this.contactMarker.position.set(contact.point.x, contact.point.y, 0.05)
      this.contactMarker.scale.setScalar(1 + Math.sin(this.elapsed * 18) * 0.12)
      const markerBeta = cut.lastBetaDeg || contact.betaDeg
      ;(this.contactMarker.material as THREE.MeshBasicMaterial).color.setHSL(markerBeta > this.hasujiLimit ? 0.02 : 0.36, 0.9, 0.6)
    }

    const completed = cut.depth >= cut.requiredDepth * 0.985
    if (completed) {
      this.finalizeCut(true, '斩开')
      return
    }

    const pullVelocity = this.rootVel.x * cut.dir.x + this.rootVel.y * cut.dir.y
    const pullingOut = pullVelocity < -0.55
    if ((cut.stuckTimer > 0.65 && pullingOut) || cut.noContactTimer > 0.18 || this.elapsed * 1000 - cut.startElapsedMs > 7000) {
      this.finalizeCut(false, pullingOut ? '收刀：只留下半截斩口' : '刀停在靶中')
    }
  }

  // ---------- result / splitting ----------

  private finalizeCut(success: boolean, _reason: string) {
    const cut = this.activeCut
    if (!cut || cut.finished) return
    cut.finished = true
    this.targetLocked = true
    this.contactMarker.visible = false

    if (success) {
      // 用末段深度加权平均斩口线角，避免最后一帧抖动。
      let wSum = 0
      let angleSum = 0
      cut.frames.forEach((f, i) => {
        const prevDepth = i ? cut.frames[i - 1].depth : 0
        const w = Math.max(0.001, f.depth - prevDepth)
        wSum += w
        const line = lineAngleDeg(f.bladeAngleDeg)
        angleSum += line * w
      })
      if (wSum > 0.01) cut.cutAngleDeg = angleSum / wSum
      this.splitTarget(cut.cutAngleDeg)
      this.condition.cuts += 1
      this.options.onConditionChange?.(this.condition)
    }

    const scored = scoreCut({
      success,
      frames: cut.frames,
      cutAngleDeg: cut.cutAngleDeg,
      idealAngleDeg: this.target.idealAngleDeg,
      angleToleranceDeg: this.target.angleToleranceDeg,
      stallCount: cut.stallCount,
      durationMs: Math.max(1, this.elapsed * 1000 - cut.startElapsedMs),
      chipDamage: cut.chipDamage,
      rollDamage: cut.rollDamage,
    })

    const record: CutRecord = {
      id: makeRecordId(),
      date: Date.now(),
      swordId: this.sword.id,
      targetId: this.target.id,
      examId: this.options.examId ?? null,
      success,
      score: scored.score,
      grade: scored.grade,
      cleanScore: scored.cleanScore,
      hasujiScore: scored.hasujiScore,
      angleScore: scored.angleScore,
      avgBetaDeg: scored.avgBetaDeg,
      maxBetaDeg: scored.maxBetaDeg,
      overLimitRatio: scored.overLimitRatio,
      cutAngleDeg: cut.cutAngleDeg,
      angleErrorDeg: scored.angleErrorDeg,
      avgSpeed: cut.frames.reduce((s, f) => s + f.speed, 0) / Math.max(1, cut.frames.length),
      depthReached: cut.depth,
      requiredDepth: cut.requiredDepth,
      durationMs: Math.round(Math.max(1, this.elapsed * 1000 - cut.startElapsedMs)),
      stallCount: cut.stallCount,
      chipDamage: cut.chipDamage,
      rollDamage: cut.rollDamage,
      bendAdded: cut.bendAdded,
      nodeHit: cut.hitNodes.length > 0,
      comment: scored.comment,
      frames: cut.frames,
    }

    this.activeCut = null
    this.options.onFinalized?.(record)
    this.emitMessage(success ? `${scored.grade} · ${scored.score}分 — 两截已沿切口斜面分开` : `未斩开 · ${scored.score}分 — ${scored.comment}`, success ? 'good' : 'bad')
  }

  private splitTarget(cutAngleDeg: number) {
    if (!this.targetVisual) return
    const a = cutAngleDeg * DEG
    const d = new THREE.Vector3(Math.cos(a), Math.sin(a), 0)
    // 与 d、z 构成右手系的切面法向。
    const n = new THREE.Vector3(Math.sin(a), -Math.cos(a), 0)
    const finalPoint = this.sampleWorldPoint(this.activeCut?.contactT ?? 0.55)
    const localPoint = finalPoint.clone().sub(this.targetPosition)
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, localPoint)
    const halves = createSplitHalves(
      this.targetVisual.bodyGeometry,
      plane,
      this.targetVisual.outerMaterial,
      this.targetVisual.capMaterial,
    )

    this.targetVisual.root.visible = false
    if (this.gash) this.gash.visible = false

    const H = this.target.height
    const R = this.target.radius
    const radiusN = R * Math.abs(n.x) + H / 2 * Math.abs(n.y)
    const radiusD = R * Math.abs(d.x) + H / 2 * Math.abs(d.y)
    const qBasis = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(n, d, new THREE.Vector3(0, 0, 1)))
    const planeCenterN = -plane.constant // n * (-constant n)
    const speed = this.rootVel.length() + Math.abs(this.angularVel) * this.sword.length * 0.25

    ;(['positive', 'negative'] as const).forEach((key, idx) => {
      const sign = idx === 0 ? 1 : -1
      const half = halves[key]
      const centerN = planeCenterN + sign * radiusN * 0.5
      const centerLocal = n.clone().multiplyScalar(centerN)
      const centerWorld = this.targetPosition.clone().add(centerLocal)

      const wrapper = new THREE.Group()
      const inner = half.group
      inner.position.set(-centerN, 0, 0)
      inner.quaternion.copy(qBasis.clone().invert())
      wrapper.add(inner)
      wrapper.position.copy(centerWorld)
      wrapper.quaternion.copy(qBasis)
      this.scene.add(wrapper)

      const shape = new CANNON.Box(new CANNON.Vec3(radiusN * 0.46, radiusD * 0.96, R * 0.96))
      const body = new CANNON.Body({
        mass: this.target.mass / 2,
        material: this.pieceMaterial,
        shape,
      })
      body.position.set(centerWorld.x, centerWorld.y, centerWorld.z)
      body.quaternion.set(wrapper.quaternion.x, wrapper.quaternion.y, wrapper.quaternion.z, wrapper.quaternion.w)
      body.linearDamping = 0.035
      body.angularDamping = 0.08
      body.velocity.set(
        this.rootVel.x * 0.18 + d.x * speed * 0.16 + n.x * sign * 1.25,
        this.rootVel.y * 0.12 + d.y * speed * 0.12 + n.y * sign * 1.25 + 0.42,
        (Math.random() - 0.5) * 0.35,
      )
      body.angularVelocity.set((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 2.2, sign * (2.2 + speed * 0.28))
      this.world.addBody(body)
      this.pieces.push({ body, object: wrapper })
    })
  }

  private syncPieces() {
    for (const p of this.pieces) {
      p.object.position.set(p.body.position.x, p.body.position.y, p.body.position.z)
      p.object.quaternion.set(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w)
    }
  }

  // ---------- per-frame visuals ----------

  private updateTrail(_dt: number) {
    const tip = this.sampleWorldPoint(1)
    this.trailPositions.push(tip.clone())
    if (this.trailPositions.length > 42) this.trailPositions.shift()
    const attr = this.trailLine.geometry.getAttribute('position') as THREE.BufferAttribute
    const count = this.trailPositions.length
    for (let i = 0; i < 42; i++) {
      const p = this.trailPositions[Math.max(0, i - (42 - count))] ?? tip
      attr.setXYZ(i, p.x, p.y, 0.035)
    }
    attr.needsUpdate = true
    this.trailLine.geometry.setDrawRange(0, count)
  }

  private updateGuide() {
    if (!this.guide || !this.guideLine) return
    const speed = this.input.velocity.length()
    if (speed < 0.8) {
      this.guideLine.visible = false
      return
    }
    this.guideLine.visible = true
    const dir = this.input.velocity.clone().normalize()
    const bladeA = this.desiredAngle
    // 理想刃筋延长线
    const center = this.rootPos.clone()
    const len = 0.55
    const p1 = center.clone().add(new THREE.Vector3(Math.cos(bladeA), Math.sin(bladeA)).multiplyScalar(-len * 0.35))
    const p2 = center.clone().add(new THREE.Vector3(Math.cos(bladeA), Math.sin(bladeA)).multiplyScalar(len))
    const pos = this.guideLine.geometry.getAttribute('position') as THREE.BufferAttribute
    pos.setXYZ(0, p1.x, p1.y, 0.04)
    pos.setXYZ(1, p2.x, p2.y, 0.04)
    pos.needsUpdate = true
    this.guideLine.computeLineDistances()
    void dir
  }

  private updateGash() {
    const cut = this.activeCut
    if (!this.gash || !cut) {
      if (this.gash && !cut) this.gash.visible = false
      return
    }
    if (cut.depth < 0.01) {
      this.gash.visible = false
      return
    }
    this.gash.visible = true
    const mid = cut.startPoint.clone().add(new THREE.Vector3(cut.dir.x * cut.depth * 0.5, cut.dir.y * cut.depth * 0.5, 0))
    this.gash.position.set(mid.x, mid.y, this.targetPosition.z + this.target.radius + 0.012)
    this.gash.scale.set(cut.depth, 1, 1)
    this.gash.rotation.z = Math.atan2(cut.dir.y, cut.dir.x)
  }

  private emitHud() {
    if (!this.options.onHud || this.elapsed * 1000 - this.lastHudEmit < 60) return
    this.lastHudEmit = this.elapsed * 1000
    const contact = this.evaluateContact()
    const cut = this.activeCut
    const latestFrame = cut?.frames.at(-1)
    const beta = cut ? cut.lastBetaDeg : (contact?.betaDeg ?? 0)
    const speed = cut ? cut.lastSpeed : (contact?.speed ?? this.rootVel.length())
    const hud: HudState = {
      ready: !cut && !this.targetLocked,
      active: !!cut,
      stuck: cut?.stuckAnnounced ?? false,
      success: false,
      betaDeg: beta,
      speed,
      depth: cut?.depth ?? 0,
      requiredDepth: cut?.requiredDepth ?? this.target.radius * 2,
      energy: cut ? cut.lastEnergy : effectiveBladeEnergy(this.sword, 0.7, speed),
      resistance: cut?.lastResistanceN ?? latestFrame?.resistanceN ?? 0,
      sideForce: cut?.lastSideForceN ?? latestFrame?.sideForceN ?? 0,
      bladeAngleDeg: this.angle / DEG,
      targetName: this.target.name,
      swordName: this.sword.name,
      message: this.lastMessage,
      edge: this.condition.edge,
      bend: this.condition.permanentBend + this.elasticBend,
      fps: this.fps,
    }
    this.options.onHud(hud)
  }

  private emitMessage(message: string, tone: 'info' | 'good' | 'bad' | 'warn' = 'info') {
    this.lastMessage = message
    this.options.onMessage?.(message, tone)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver.disconnect()
    this.input.dispose()
    if ((window as unknown as { __dojoGame?: DojoGame }).__dojoGame === this) {
      delete (window as unknown as { __dojoGame?: DojoGame }).__dojoGame
    }
    this.renderer.dispose()
    if (this.renderer.domElement.parentElement === this.container) this.container.removeChild(this.renderer.domElement)
  }
}
