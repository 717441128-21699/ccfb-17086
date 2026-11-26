import * as THREE from 'three'

export class SwingInput {
  readonly position = new THREE.Vector3(-0.28, 1.52, 0)
  readonly velocity = new THREE.Vector3()
  grip = false
  trimDeg = 0
  gamepadName = ''
  private pointerGrip = false
  private desired = new THREE.Vector3(-0.28, 1.52, 0)
  private prev = new THREE.Vector3(-0.28, 1.52, 0)
  private raycaster = new THREE.Raycaster()
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
  private ndc = new THREE.Vector2()
  private disposed = false
  private keys = new Set<string>()

  constructor(
    private element: HTMLElement,
    private camera: THREE.Camera,
  ) {
    element.addEventListener('pointerdown', this.onPointerDown)
    element.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('pointerup', this.onPointerUp)
    element.addEventListener('pointercancel', this.onPointerUp)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    element.style.touchAction = 'none'
  }

  private updateRay(e: PointerEvent) {
    const rect = this.element.getBoundingClientRect()
    this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.ndc, this.camera)
    const hit = this.raycaster.ray.intersectPlane(this.plane, new THREE.Vector3())
    if (hit) {
      this.desired.set(
        THREE.MathUtils.clamp(hit.x, -1.15, 1.15),
        THREE.MathUtils.clamp(hit.y, 0.35, 2.45),
        0,
      )
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    this.grip = true
    this.pointerGrip = true
    this.updateRay(e)
    this.position.copy(this.desired)
    this.prev.copy(this.desired)
    try {
      this.element.setPointerCapture(e.pointerId)
    } catch {
      /* noop */
    }
  }

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || e.buttons > 0 || this.grip) this.updateRay(e)
  }

  private onPointerUp = () => {
    this.grip = false
    this.pointerGrip = false
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code)
    if (['KeyQ', 'KeyE', 'Space'].includes(e.code)) e.preventDefault()
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code)
  }

  private deadzone(v: number, d = 0.16) {
    const av = Math.abs(v)
    if (av < d) return 0
    return Math.sign(v) * ((av - d) / (1 - d))
  }

  update(dt: number) {
    if (this.disposed) return
    this.prev.copy(this.position)

    let gp: Gamepad | null = null
    const pads = navigator.getGamepads?.() ?? []
    for (const p of pads) {
      if (p) {
        gp = p
        break
      }
    }
    if (gp) {
      this.gamepadName = gp.id
      const lx = this.deadzone(gp.axes[0] ?? 0)
      const ly = this.deadzone(gp.axes[1] ?? 0)
      const rx = this.deadzone(gp.axes[2] ?? 0)
      this.desired.x = THREE.MathUtils.clamp(this.desired.x + lx * dt * 2.15, -1.15, 1.15)
      this.desired.y = THREE.MathUtils.clamp(this.desired.y - ly * dt * 2.15, 0.35, 2.45)
      this.trimDeg = THREE.MathUtils.clamp(this.trimDeg + rx * dt * 95, -72, 72)
      const rt = gp.buttons[7]?.value ?? 0
      const padGrip = rt > 0.45 || (gp.buttons[0]?.pressed ?? false)
      this.grip = this.pointerGrip || padGrip
    } else {
      this.gamepadName = ''
      this.grip = this.pointerGrip
    }

    if (this.keys.has('KeyQ')) this.trimDeg = THREE.MathUtils.clamp(this.trimDeg - dt * 70, -72, 72)
    if (this.keys.has('KeyE')) this.trimDeg = THREE.MathUtils.clamp(this.trimDeg + dt * 70, -72, 72)

    // 手柄/键盘直接改 desired；指针事件也写 desired。用高响应平滑。
    const follow = 1 - Math.exp(-34 * dt)
    this.position.lerp(this.desired, follow)
    const instantVel = this.position.clone().sub(this.prev).multiplyScalar(1 / Math.max(dt, 0.001))
    this.velocity.lerp(instantVel, 1 - Math.exp(-22 * dt))
    if (this.velocity.length() < 0.025) this.velocity.set(0, 0, 0)
  }

  /** 外部重置靶位时，把虚拟手放回安全架势。 */
  resetPosition(x = -0.28, y = 1.52) {
    this.desired.set(x, y, 0)
    this.position.set(x, y, 0)
    this.prev.set(x, y, 0)
    this.velocity.set(0, 0, 0)
    this.trimDeg = 0
  }

  dispose() {
    this.disposed = true
    this.element.removeEventListener('pointerdown', this.onPointerDown)
    this.element.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerup', this.onPointerUp)
    this.element.removeEventListener('pointercancel', this.onPointerUp)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
  }
}
