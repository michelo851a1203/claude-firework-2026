import * as THREE from 'three'

/** layer 0: seen by both cameras, 1: main camera only, 2: mirror camera only */
export const LAYER_MAIN = 1, LAYER_MIRROR = 2

/**
 * The part of the ground the camera can currently see, as a horizontal wedge plus the lowest visible elevation.
 * Slightly wider than the real frustum so instance lists survive small camera movements.
 */
export class Wedge {
  x = 0; y = 0; z = 0; all = true
  ax = 0; az = 0; bx = 0; bz = 0
  /** tangent of the lowest elevation in view (without margin: `low`) */
  tan = -1e9; low = -1e9
  /** distances are multiplied by this, so zooming in brings detail back */
  zoom = 1
  /** quality setting: below 1 simplifies sooner */
  detail = 1
  invalidate() { this.px = 1e9 }
  private px = 1e9; private py = 0; private pz = 0; private yaw = 0; private pitch = 0; private fov = 0; private asp = 0
  private r = Array.from({ length: 6 }, () => new THREE.Vector3()); private e = new THREE.Euler(0, 0, 0, 'YXZ')
  /** returns true when the instance lists have to be rebuilt */
  update(c: THREE.PerspectiveCamera): boolean {
    this.e.setFromQuaternion(c.quaternion); const p = c.position, yaw = this.e.y, pitch = this.e.x
    const ty = Math.tan((c.fov * Math.PI) / 360); this.low = this.lowest(c, ty, ty * c.aspect)
    let dy = Math.abs(yaw - this.yaw) % 6.28319; if (dy > 3.14159) dy = 6.28319 - dy
    if (Math.hypot(p.x - this.px, p.y - this.py, p.z - this.pz) < 1.2 && dy < 0.05 && Math.abs(pitch - this.pitch) < 0.05 && Math.abs(c.fov - this.fov) < 1 && c.aspect === this.asp) return false
    this.px = this.x = p.x; this.py = this.y = p.y; this.pz = this.z = p.z; this.yaw = yaw; this.pitch = pitch; this.fov = c.fov; this.asp = c.aspect
    this.zoom = ty / 0.65 / this.detail
    const m = 1.12, k = 0.09, h = ty * m + k, w = ty * c.aspect * m + k
    this.tan = this.lowest(c, h, w)
    // the frustum contains the zenith or the nadir: every compass direction is visible
    const up = _v.set(0, 1, 0).applyQuaternion(_q.copy(c.quaternion).invert()), s = Math.abs(up.z)
    this.all = s > 1e-4 && Math.abs(up.x) < s * w && Math.abs(up.y) < s * h
    if (this.all) return true
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw); let lo = 0, hi = 0
    for (let i = 0; i < 4; i++) { const v = this.r[i], a = Math.atan2(v.z * fx - v.x * fz, v.x * fx + v.z * fz); lo = Math.min(lo, a); hi = Math.max(hi, a) }
    if (hi - lo > 3) { this.all = true; return true }
    const n = (a: number, q: number) => { const cx = fx * Math.cos(a) - fz * Math.sin(a), cz = fz * Math.cos(a) + fx * Math.sin(a); return [-cz * q, cx * q] }
    ;[this.ax, this.az] = n(lo, 1);[this.bx, this.bz] = n(hi, -1)
    return true
  }
  private lowest(c: THREE.PerspectiveCamera, h: number, w: number) {
    let t = 1e9
    for (let i = 0; i < 6; i++) { const v = this.r[i].set(i > 3 ? 0 : i & 1 ? w : -w, i === 4 || i < 2 ? -h : h, -1).applyQuaternion(c.quaternion), l = Math.hypot(v.x, v.z); t = Math.min(t, v.y / Math.max(l, 1e-4)) }
    return t
  }
}
const _v = new THREE.Vector3(), _q = new THREE.Quaternion()

/**
 * Thousands of copies of one thing, drawn with a detail level picked per copy. Only copies inside the wedge are
 * submitted. Each level also has a mirror twin, one step coarser, that only the reflection camera sees.
 */
export class LodField {
  group = new THREE.Group()
  private n: number; private pos: Float32Array; private mat: Float32Array; private col: Float32Array | null
  private main: THREE.InstancedMesh[] = []; private twin: THREE.InstancedMesh[] = []; private d2: number[]; private r: number; private h: number; private last: number
  /**
   * @param geos detail levels, finest first
   * @param dist distance at which each level hands over to the next (one fewer than geos; one extra = draw limit)
   * @param o.mirror first level the reflection may use
   * @param o.mirrorLast levels beyond this one are too far away to matter in the reflection
   */
  constructor(geos: THREE.BufferGeometry[], dist: number[], material: THREE.Material, m: THREE.Matrix4[], o: { radius: number; height: number; colors?: THREE.Color[]; mirror?: number; mirrorLast?: number }) {
    const n = (this.n = m.length); this.r = o.radius; this.h = o.height; this.d2 = dist.map((d) => d * d); this.last = o.mirrorLast ?? 99
    this.mat = new Float32Array(n * 16); this.pos = new Float32Array(n * 3); this.col = o.colors ? new Float32Array(n * 3) : null
    m.forEach((q, i) => { q.toArray(this.mat, i * 16); this.pos.set([q.elements[12], q.elements[13], q.elements[14]], i * 3); if (this.col) o.colors![i].toArray(this.col, i * 3) })
    geos.forEach((g, k) => {
      const a = new THREE.InstancedMesh(g, material, n), b = new THREE.InstancedMesh(geos[Math.min(geos.length - 1, Math.max(k + 1, o.mirror ?? 1))], material, 0)
      a.instanceMatrix.setUsage(THREE.DynamicDrawUsage); b.instanceMatrix = a.instanceMatrix
      if (this.col) { a.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage); b.instanceColor = a.instanceColor }
      a.layers.set(LAYER_MAIN); b.layers.set(LAYER_MIRROR)
      for (const q of [a, b]) { q.frustumCulled = false; q.count = 0; q.visible = false; q.matrixAutoUpdate = false; this.group.add(q) }
      this.main.push(a); this.twin.push(b)
    })
  }
  update(w: Wedge) {
    const { n, pos, mat, col, d2, r, h, main } = this, L = main.length, cnt = _cnt.fill(0), z2 = w.zoom * w.zoom
    for (let i = 0; i < n; i++) {
      const j = i * 3, dx = pos[j] - w.x, dz = pos[j + 2] - w.z, d = dx * dx + dz * dz
      if (d > 144) {
        if (!w.all && (dx * w.ax + dz * w.az < -r || dx * w.bx + dz * w.bz < -r)) continue
        const up = pos[j + 1] + h - w.y; if (up < w.tan * (Math.sqrt(d) + (up < 0 ? r : -r))) continue
      }
      const dy = pos[j + 1] - w.y, e = (d + dy * dy) * z2
      let k = 0; while (k < d2.length && e > d2[k]) k++
      if (k >= L) continue
      const c = cnt[k]++, A = main[k].instanceMatrix.array as Float32Array, s = i * 16, t = c * 16
      for (let q = 0; q < 16; q++) A[t + q] = mat[s + q]
      if (col) { const C = main[k].instanceColor!.array as Float32Array, u = c * 3; C[u] = col[j]; C[u + 1] = col[j + 1]; C[u + 2] = col[j + 2] }
    }
    for (let k = 0; k < L; k++) {
      const c = cnt[k], a = main[k], b = this.twin[k]; a.count = b.count = c; a.visible = c > 0; b.visible = c > 0 && k <= this.last; if (!c) continue
      const m = a.instanceMatrix; m.clearUpdateRanges(); m.addUpdateRange(0, c * 16); m.needsUpdate = true
      const q = a.instanceColor; if (q) { q.clearUpdateRanges(); q.addUpdateRange(0, c * 3); q.needsUpdate = true }
    }
  }
}
const _cnt = new Int32Array(8)
