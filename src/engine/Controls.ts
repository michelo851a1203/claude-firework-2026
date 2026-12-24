import * as THREE from 'three'
import type { City } from './City'
import { clamp } from './shared'

const EYE = 1.66
const DOUBLE_TAP = 300 // ms between two presses of W, or two taps on the screen
/** first-person walker: mouse / trackpad / touch look, WASD, double-tap W to run, Space to jump, F to fly */
export class Controls {
  yaw = 0; pitch = 0.3; fov = 60; fly = false; locked = false
  pos = new THREE.Vector3(); vel = new THREE.Vector3()
  stick = { x: 0, y: 0 }
  onFly: (f: boolean) => void = () => {}
  onDoubleTap: () => void = () => {}
  /** the current click only dismisses a menu: do not capture the mouse with it */
  skipLock = false
  private keys = new Set<string>(); private grounded = true; private bob = 0; private ty = 0; private tp = 0.3; private el: HTMLElement; private city: City; private off: (() => void)[] = []; private jumpQ = 0; private far = 0; private run = false; private tapT = -1e9
  constructor(el: HTMLElement, city: City) {
    this.el = el; this.city = city
    const on = (t: EventTarget, k: string, f: (e: never) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)) }
    on(window, 'keydown', (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === 'INPUT' && e.code !== 'Space' && !/^Key/.test(e.code)) return; if (e.metaKey || e.ctrlKey) return; if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); if (e.code === 'Space' && !e.repeat) this.jump(); if (e.code === 'KeyF' && !e.repeat) this.setFly(!this.fly)
      // W, W and hold: run until the key is released
      if (!e.repeat && (e.code === 'KeyW' || e.code === 'ArrowUp')) { this.run = e.timeStamp - this.tapT < DOUBLE_TAP; this.tapT = e.timeStamp }
      this.keys.add(e.code) })
    on(window, 'keyup', (e: KeyboardEvent) => { this.keys.delete(e.code); if (e.code === 'KeyW' || e.code === 'ArrowUp') this.run = false }); on(window, 'blur', () => { this.keys.clear(); this.run = false })
    on(document, 'pointerlockchange', () => { this.locked = document.pointerLockElement === el })
    on(document, 'mousemove', (e: MouseEvent) => { if (this.locked && Math.abs(e.movementX) < 300 && Math.abs(e.movementY) < 300) this.look(e.movementX, e.movementY, 0.0021) })
    const pts = new Map<number, { x: number; y: number }>(); let pinch = 0, moved = 0, multi = false, downT = 0, tap = { t: -1e9, x: 0, y: 0 }
    on(el, 'pointerdown', (e: PointerEvent) => { if (this.locked) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; if (pts.size === 1) { multi = false; downT = e.timeStamp } else multi = true; el.setPointerCapture(e.pointerId) })
    on(el, 'pointermove', (e: PointerEvent) => { const p = pts.get(e.pointerId); if (!p || this.locked) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy)
      if (pts.size === 2) { p.x = e.clientX; p.y = e.clientY; const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) this.zoom((pinch - d) * 0.08); pinch = d; return }
      this.look(-dx, -dy, 0.0034); p.x = e.clientX; p.y = e.clientY })
    const up = (e: PointerEvent) => { const held = pts.delete(e.pointerId); pinch = 0; const skip = this.skipLock; this.skipLock = false; if (e.type !== 'pointerup' || this.locked) return
      if (e.pointerType === 'mouse') { if (moved < 5 && !skip) this.lock(); return }
      // two quick, still, one-finger taps close together
      if (!held || multi || moved > 14 || e.timeStamp - downT > DOUBLE_TAP) { tap.t = -1e9; return }
      if (downT - tap.t < DOUBLE_TAP && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 48) { tap.t = -1e9; this.onDoubleTap() } else tap = { t: e.timeStamp, x: e.clientX, y: e.clientY } }
    on(el, 'pointerup', up); on(el, 'pointercancel', up)
    // no emulated click after a touch: it could land on a button that has just come back
    on(el, 'touchend', (e: TouchEvent) => { if (e.cancelable) e.preventDefault() }, { passive: false })
    // two-finger trackpad scroll looks around, pinch zooms; a notched mouse wheel zooms
    on(el, 'wheel', (e: WheelEvent) => { e.preventDefault(); if (e.ctrlKey) this.zoom(e.deltaY * 0.35); else if (e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 100)) this.zoom(Math.sign(e.deltaY) * 3); else this.look(e.deltaX, e.deltaY, 0.0016) }, { passive: false })
  }
  dispose() { this.off.forEach((f) => f()) }
  lock() { try { const p = this.el.requestPointerLock?.() as unknown as Promise<void> | undefined; p?.catch?.(() => {}) } catch { /* drag-look still works */ } }
  zoom(d: number) { this.fov = clamp(this.fov + d, 18, 85) }
  look(dx: number, dy: number, k: number) { const s = k * (this.fov / 60); this.ty -= dx * s; this.tp = clamp(this.tp - dy * s, -1.45, 1.5) }
  jump() { this.jumpQ = 0.16 }
  setFly(f: boolean) { this.fly = f; this.onFly(f) }
  place(x: number, z: number, look: { yaw?: number; pitch?: number } = {}, y?: number) {
    let bx = x, bz = z; if (y === undefined) for (let r = 0; r < 60 && this.city.cell(bx, bz) !== 0; r += 0.5) { const a = r * 2.4; bx = x + Math.cos(a) * r; bz = z + Math.sin(a) * r }
    this.pos.set(bx, y ?? this.city.height(bx, bz) + EYE, bz); this.vel.set(0, 0, 0)
    this.ty = this.yaw = look.yaw ?? Math.atan2(bx, bz); this.tp = this.pitch = look.pitch ?? 0.3; this.fly = y !== undefined; this.onFly(this.fly)
  }
  private free(x: number, z: number, y: number) { const c = this.city.cell(x, z); return c === 0 || (c === 1 && y > 320) }
  update(dt: number, cam: THREE.PerspectiveCamera) {
    const e = 1 - Math.exp(-dt * 26); this.yaw += (this.ty - this.yaw) * e; this.pitch += (this.tp - this.pitch) * e
    const K = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0)
    let f = K('KeyW', 'ArrowUp') - K('KeyS', 'ArrowDown') - this.stick.y, r = K('KeyD', 'ArrowRight') - K('KeyA', 'ArrowLeft') + this.stick.x; const l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l }
    const run = this.run, s = Math.sin(this.yaw), c = Math.cos(this.yaw)
    const sp = this.fly ? (run ? 130 : 42) : run ? 9 : 3.4, k = 1 - Math.exp(-dt * (this.grounded || this.fly ? 11 : 2.5))
    this.vel.x += ((-s * f + c * r) * sp - this.vel.x) * k; this.vel.z += ((-c * f - s * r) * sp - this.vel.z) * k
    if (this.fly) {
      const v = (this.keys.has('Space') || this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') || this.keys.has('KeyC') ? 1 : 0) + f * Math.sin(this.pitch) * 0.9
      this.vel.y += (v * sp - this.vel.y) * k; this.pos.addScaledVector(this.vel, dt); this.pos.y = clamp(this.pos.y, this.city.height(this.pos.x, this.pos.z) + EYE, 1100)
      const rr = Math.hypot(this.pos.x, this.pos.z); if (rr < 38 && this.pos.y < 512) { this.pos.x *= 38 / rr; this.pos.z *= 38 / rr }
    } else {
      const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt, rad = 0.45
      if (this.free(nx + Math.sign(this.vel.x) * rad, this.pos.z, this.pos.y)) this.pos.x = nx; else this.vel.x = 0
      if (this.free(this.pos.x, nz + Math.sign(this.vel.z) * rad, this.pos.y)) this.pos.z = nz; else this.vel.z = 0
      const g = this.city.height(this.pos.x, this.pos.z) + EYE
      this.jumpQ -= dt; if (this.jumpQ > 0 && this.grounded) { this.vel.y = 4.7; this.grounded = false; this.jumpQ = 0 }
      this.vel.y -= 11.5 * dt; this.pos.y += this.vel.y * dt
      if (this.pos.y <= g || (this.grounded && this.pos.y - g < 0.35)) { this.pos.y = g; this.vel.y = 0; this.grounded = true } else this.grounded = false
      if (this.grounded) this.bob += Math.hypot(this.vel.x, this.vel.z) * dt * 1.9
    }
    this.pos.x = clamp(this.pos.x, -2600, 2800); this.pos.z = clamp(this.pos.z, -2600, 2600)
    const amp = this.fly || !this.grounded ? 0 : Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 3) * 0.028
    this.far += (amp - this.far) * 0.1; const br = Math.sin(performance.now() * 0.0011) * 0.004
    cam.position.set(this.pos.x + Math.cos(this.bob) * this.far * c, this.pos.y + Math.abs(Math.sin(this.bob)) * this.far * 1.5 + br, this.pos.z - Math.cos(this.bob) * this.far * s)
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov += (this.fov - cam.fov) * Math.min(1, dt * 12); cam.updateProjectionMatrix() }
  }
}
