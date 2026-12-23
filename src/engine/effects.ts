import * as THREE from 'three'
import { HALF, TIER_Y, CROWN_Y, rng, windAt, clamp } from './shared'
import { ParticlePool, T, TK } from './Particles'
import type { Smoke } from './Smoke'

export type RGB = readonly [number, number, number]
export type V3 = [number, number, number]
const H = (r: number, g: number, b: number): RGB => [r, g, b]
/** linear-light flame colours of the usual pyrotechnic emitters */
export const C = {
  red: H(1, 0.055, 0.03), crimson: H(1, 0.03, 0.09), scarlet: H(1, 0.13, 0.03), orange: H(1, 0.3, 0.035), amber: H(1, 0.48, 0.08),
  gold: H(1, 0.55, 0.17), yellow: H(1, 0.8, 0.13), lemon: H(0.85, 1, 0.17), green: H(0.09, 1, 0.15), lime: H(0.4, 1, 0.09), mint: H(0.2, 1, 0.55),
  aqua: H(0.08, 0.85, 1), sky: H(0.16, 0.5, 1), blue: H(0.06, 0.16, 1), indigo: H(0.2, 0.12, 1), purple: H(0.52, 0.1, 1), violet: H(0.72, 0.2, 1),
  magenta: H(1, 0.08, 0.72), pink: H(1, 0.24, 0.42), peach: H(1, 0.45, 0.28), silver: H(0.86, 0.93, 1), white: H(1, 0.95, 0.88),
  pPink: H(1, 0.42, 0.6), pBlue: H(0.4, 0.72, 1), pMint: H(0.5, 1, 0.72), pLemon: H(1, 0.94, 0.45), pLilac: H(0.75, 0.5, 1), claude: H(0.92, 0.27, 0.12),
} as const
export const rainbow: RGB[] = [C.red, C.orange, C.yellow, C.green, C.aqua, C.blue, C.purple]

export type SoundKind = 'thump' | 'boom' | 'crackle' | 'whistle' | 'bigboom' | 'hiss'
export interface Glow { t: number; tau: number; rise: number; x: number; y: number; z: number; r: number; g: number; b: number; i: number }
export interface Cue { t: number; run: () => void }
export type Side = 0 | 1 | 2 | 3
export const ALL: Side[] = [0, 1, 2, 3]
const NRM: V3[] = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]]
const TAN: V3[] = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]]

export type ShellKind = 'peony' | 'chrys' | 'willow' | 'palm' | 'ring' | 'saturn' | 'strobe' | 'crackle' | 'glitter' | 'pistil' | 'pastel' | 'leaves' | 'crossette' | 'gyp' | 'kamuro' | 'starring'
export interface ShellOpt { kind?: ShellKind; r?: number; n?: number; col?: RGB; col2?: RGB; life?: number; i?: number; yaw?: number; tilt?: number; quiet?: boolean; smoke?: number }
export interface CometOpt { tilt?: number; yaw?: number; v?: number; col?: RGB; col2?: RGB; tc?: number; life?: number; trail?: number; tk?: number; type?: number; size?: number; i?: number; k?: number; g?: number; end?: ShellOpt }

/** Emitter + show-time clock. Cue functions run once, when the playhead reaches them. */
export class FX {
  glows: Glow[] = []
  shots = 0
  R = rng(1)
  t = 0
  now = 0
  silent = false
  quality = 1
  /** a lone fan is answered four tiers away; full-tower salvos are left as written */
  echo = 0
  /** share of side-specific shots kept on [N,E,S,W]; the real rig is densest on the north, stage-facing side */
  /** compass direction from the tower to the visitor, for the imaginary show's front-facing figures */
  viewer = 0
  keep: [number, number, number, number] = [1, 1, 1, 1]
  onSound: (k: SoundKind, t: number, x: number, y: number, z: number, g: number) => void = () => {}
  private buf = new Float32Array(20)
  pts: ParticlePool
  rib: ParticlePool
  smoke: Smoke
  constructor(pts: ParticlePool, rib: ParticlePool, smoke: Smoke) { this.pts = pts; this.rib = rib; this.smoke = smoke }

  star(birth: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, c: RGB, i: number, k: number, g: number, size: number, type = 0, trail = 0, tk = 0, c2: RGB = c, tc = 99) {
    if (birth + life + trail < this.now) return
    const b = this.buf, seed = this.R() * 0.98 + 0.01
    b[0] = x; b[1] = y; b[2] = z; b[3] = birth; b[4] = vx; b[5] = vy; b[6] = vz; b[7] = life
    b[8] = c[0] * i; b[9] = c[1] * i; b[10] = c[2] * i; b[11] = k; b[12] = c2[0] * i; b[13] = c2[1] * i; b[14] = c2[2] * i; b[15] = tc
    b[16] = g; b[17] = size; b[18] = type + 8 * tk + seed; b[19] = trail
    this.pts.push(b, birth + life, this.now)
    if (trail > 0) this.rib.push(b, birth + life + trail, this.now)
  }
  pos(p: V3, v: V3, k: number, g: number, a: number): V3 {
    const w = windAt(p[1], _w).multiplyScalar(0.85), e = (1 - Math.exp(-k * a)) / k, gy = -g / k
    return [p[0] + w.x * a + (v[0] - w.x) * e, p[1] + gy * a + (v[1] - gy) * e, p[2] + w.z * a + (v[2] - w.z) * e]
  }
  glow(t: number, p: V3, c: RGB, i: number, tau: number, rise = 0.03) { if (t + tau * 4 > this.now) this.glows.push({ t, tau, rise, x: p[0], y: p[1], z: p[2], r: c[0], g: c[1], b: c[2], i }) }
  snd(k: SoundKind, t: number, p: V3, g: number) { if (!this.silent) this.onSound(k, t, p[0], p[1], p[2], g) }
  puff(p: V3, r: number, a: number, heat = 0.6) { this.smoke.emit(p[0], p[1], p[2], r, a, heat) }

  ledge(tier: number, side: Side, u: number): V3 {
    const n = NRM[side], r = TAN[side], h = tier >= 8 ? 15 : HALF, y = tier >= 8 ? CROWN_Y : TIER_Y[tier]
    return [n[0] * h + r[0] * u * h, y, n[2] * h + r[2] * u * h]
  }
  dir(side: Side, tilt: number, yaw: number): V3 {
    const n = NRM[side], r = TAN[side], a = (tilt * Math.PI) / 180, b = (yaw * Math.PI) / 180, s = Math.sin(a), cn = Math.cos(b) * s, ct = Math.sin(b) * s
    return [n[0] * cn + r[0] * ct, Math.cos(a), n[2] * cn + r[2] * ct]
  }
  /** single-shot comet fired from a ledge. yaw 0 = straight away from the wall, ±90 = along it */
  comet(t: number, tier: number, side: Side, u: number, o: CometOpt = {}) {
    if (this.keep[side] < 1 && this.R() > this.keep[side]) return
    this.cometAt(t, this.ledge(tier, side, u), this.dir(side, o.tilt ?? 25, o.yaw ?? 0), o)
  }
  cometAt(t: number, p: V3, d: V3, o: CometOpt = {}) {
    const R = this.R, v = (o.v ?? 74) * 1.42 * (0.96 + 0.08 * R()), k = o.k ?? 0.6, life = (o.life ?? 1.7) * 1.32 * (0.93 + 0.14 * R()), g = o.g ?? 7, c = o.col ?? C.gold, i = (o.i ?? 13) * 1.15
    const j = 0.025, V: V3 = [(d[0] + (R() - 0.5) * j) * v, (d[1] + (R() - 0.5) * j) * v, (d[2] + (R() - 0.5) * j) * v]
    this.star(t, p[0], p[1], p[2], V[0], V[1], V[2], life, c, i, k, g, (o.size ?? 0.75) * 1.05, o.type ?? T.NORMAL, (o.trail ?? 0.75) * 1.6, o.tk ?? TK.OWN, o.col2 ?? c, o.tc ?? 99)
    this.shots++
    this.glow(t, this.pos(p, V, k, g, life * 0.35), c, 5200, life * 0.45, 0.05)
    this.puff(p, 9, 0.05, 0.5); this.puff(this.pos(p, V, k, g, life * 0.55), 11, 0.028, 0.4)
    this.snd('thump', t, p, 0.35)
    if (o.end) this.shell(t + life * 0.97, this.pos(p, V, k, g, life * 0.97), o.end)
  }
  /** mine: a bouquet that erupts directly from the ledge */
  mine(t: number, tier: number, side: Side, u: number, o: { n?: number; col?: RGB; col2?: RGB; v?: number; spread?: number; tilt?: number; yaw?: number; life?: number; type?: number; trail?: number; tk?: number; i?: number } = {}) {
    if (this.keep[side] < 1 && this.R() > this.keep[side]) return
    const R = this.R, p = this.ledge(tier, side, u), n = Math.round((o.n ?? 26) * this.quality), c = o.col ?? C.silver, d = this.dir(side, o.tilt ?? 22, o.yaw ?? 0), sp = o.spread ?? 0.42
    for (let q = 0; q < n; q++) {
      const v = (o.v ?? 58) * 1.25 * (0.35 + 0.65 * Math.sqrt(R())), ax = (R() + R() - 1) * sp, ay = (R() + R() - 1) * sp * 0.4, az = (R() + R() - 1) * sp
      this.star(t + R() * 0.04, p[0], p[1], p[2], (d[0] + ax) * v, (d[1] + ay) * v, (d[2] + az) * v, (o.life ?? 1.35) * (0.7 + 0.5 * R()), o.col2 && q % 2 ? o.col2 : c, (o.i ?? 9) * 1.8, 0.95, 7, 0.62, o.type ?? 0, o.trail ?? 0.28, o.tk ?? 0)
    }
    this.shots++
    this.glow(t, [p[0] + d[0] * 22, p[1] + d[1] * 22, p[2] + d[2] * 22], c, 26000, 0.45)
    this.puff(p, 12, 0.13, 0.9); this.puff([p[0] + d[0] * 26, p[1] + d[1] * 26, p[2] + d[2] * 26], 15, 0.09, 0.5); this.snd('thump', t, p, 0.8)
  }
  /** aerial shell: lifts from a ledge, breaks after `fuse` seconds */
  lift(t: number, tier: number, side: Side, u: number, fuse: number, o: CometOpt & ShellOpt) {
    const p = this.ledge(tier, side, u), d = this.dir(side, o.tilt ?? 14, o.yaw ?? 0), v = o.v ?? 62, V: V3 = [d[0] * v, d[1] * v, d[2] * v]
    this.star(t, p[0], p[1], p[2], V[0], V[1], V[2], fuse, C.gold, 2.2, 0.5, 9.8, 0.4, 0, 0.35, TK.GOLD)
    this.puff(p, 9, 0.05); this.snd('thump', t, p, 0.5)
    this.shell(t + fuse, this.pos(p, V, 0.5, 9.8, fuse), o)
  }
  shell(t: number, p: V3, o: ShellOpt = {}) {
    const R = this.R, kind = o.kind ?? 'peony', r = (o.r ?? 26) * 1.18, c = o.col ?? C.red, c2 = o.col2 ?? c, I = (o.i ?? 10) * 1.8
    let n = o.n ?? Math.round(80 + r * 2.1); n = Math.max(8, Math.round(n * this.quality))
    const sz = clamp(r * 0.027, 0.6, 1.9), life = o.life ?? 1.5
    const ring = (rr: number, yaw: number, tilt: number, m: number, col: RGB, type: number, lf: number, tr: number) => {
      const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), k = 2.1
      for (let q = 0; q < m; q++) { const a = (q / m) * 6.28318, x = Math.cos(a), y0 = Math.sin(a), y = y0 * ct, z = y0 * st, v = rr * k * (0.985 + 0.03 * R()); this.star(t, p[0], p[1], p[2], (x * cy + z * sy) * v, y * v, (-x * sy + z * cy) * v, lf * (0.94 + 0.12 * R()), col, I * 1.2, k, 3, sz, type, tr) }
    }
    const ball = (m: number, rr: number, jit: number, f: (x: number, y: number, z: number, q: number) => void) => {
      const off = R() * 6.28
      for (let q = 0; q < m; q++) { const y = 1 - (2 * (q + 0.5)) / m, s = Math.sqrt(1 - y * y), a = q * 2.39996 + off, w = rr * (1 - jit + jit * 2 * R()); f(Math.cos(a) * s * w, y * w, Math.sin(a) * s * w, q) }
    }
    const S = (x: number, y: number, z: number, k: number, lf: number, col: RGB, g = 3, type = 0, tr = 0, tk = 0, col2: RGB = col, tc = 99, s2 = 1, i2 = 1) => this.star(t, p[0], p[1], p[2], x * k, y * k, z * k, lf * (0.88 + 0.24 * R()), col, I * i2, k, g, sz * s2, type, tr, tk, col2, tc)
    let glowTau = 0.55, sm = 0.12
    switch (kind) {
      case 'peony': ball(n, r, 0.05, (x, y, z) => S(x, y, z, 2.4, life, c, 3, 0, 0.12, 0, c2, c2 === c ? 99 : life * 0.5)); break
      case 'pistil': ball(n, r, 0.04, (x, y, z) => S(x, y, z, 2.4, life, c, 3, 0, 0.12)); ball(n >> 1, r * 0.45, 0.06, (x, y, z) => S(x, y, z, 2.4, life * 0.95, c2, 3)); break
      case 'chrys': ball(n, r, 0.04, (x, y, z) => S(x, y, z, 1.9, life * 1.15, c, 3.5, 0, 0.8, 0, c2, c2 === c ? 99 : life * 0.55)); sm = 0.2; break
      case 'pastel': { // Japanese multi-change "saihen" stars: every star changes at exactly the same instant
        ball(n, r, 0.015, (x, y, z) => S(x, y, z, 2.2, life * 1.3, c, 2.4, 0, 0.1, 0, c2, life * 0.55, 1.05)); ball(n * 0.6 | 0, r * 0.62, 0.02, (x, y, z) => S(x, y, z, 2.2, life * 1.3, c2, 2.4, 0, 0, 0, c, life * 0.72)); ball(n * 0.25 | 0, r * 0.28, 0.02, (x, y, z) => S(x, y, z, 2.2, life * 1.25, C.white, 2.4)); break }
      case 'willow': ball(n * 0.7 | 0, r, 0.1, (x, y, z) => S(x, y * 0.9 + r * 0.15, z, 1.35, life * 2.3, c, 5.2, T.TWINKLE, 2.0, TK.GOLD, c, 99, 0.8, 0.32)); glowTau = 1.6; sm = 0.42; break
      case 'kamuro': ball(n, r, 0.05, (x, y, z) => S(x, y + r * 0.1, z, 1.55, life * 2.5, C.gold, 5.2, T.TWINKLE, 2.6, TK.GOLD, C.amber, life * 0.7, 0.8, 0.26)); glowTau = 2; sm = 0.6; break
      case 'palm': for (let q = 0; q < 11; q++) { const a = (q / 11) * 6.283 + R() * 0.3, e = 0.25 + R() * 0.7, x = Math.cos(a) * Math.cos(e) * r, y = Math.sin(e) * r, z = Math.sin(a) * Math.cos(e) * r; for (let m = 0; m < 5; m++) S(x * (0.86 + m * 0.045), y * (0.86 + m * 0.045), z * (0.86 + m * 0.045), 1.3, life * 1.7, c, 7, 0, 1.3, TK.GOLD, c, 99, 1.6, 1) } sm = 0.3; glowTau = 1; break
      case 'ring': ring(r, o.yaw ?? R() * 3, o.tilt ?? R() * 1.2, Math.max(20, (r * 1.5) | 0), c, 0, life, 0.12); sm = 0.06; break
      case 'saturn': ball(n * 0.7 | 0, r * 0.55, 0.04, (x, y, z) => S(x, y, z, 2.3, life, c2, 3)); ring(r, o.yaw ?? R() * 3, o.tilt ?? 1.15, Math.max(30, (r * 2) | 0), c, 0, life * 1.1, 0.14); break
      case 'starring': for (let q = 0; q < 3; q++) ring(r * (1 - q * 0.22), (o.yaw ?? 0) + q * 0.5, 0.35 + q * 0.6, Math.max(30, (r * 1.8) | 0), q % 2 ? c2 : c, T.TWINKLE, life * 1.5, 0.35); glowTau = 0.9; break
      case 'strobe': ball(n, r, 0.25, (x, y, z) => S(x, y, z, 2.6, life * 2.4, c, 1.6, T.STROBE, 0, 0, c, 99, 1.05, 1.5)); glowTau = 1.5; break
      case 'crackle': ball(n, r, 0.12, (x, y, z) => S(x, y, z, 2.2, life * 1.35, c, 3, T.CRACKLE, 0.35, TK.GOLD)); this.snd('crackle', t + life * 0.75, p, 0.7); break
      case 'glitter': ball(n, r, 0.08, (x, y, z) => S(x, y, z, 1.8, life * 1.7, c, 4, T.TWINKLE, 1.0, TK.GOLD, c, 99, 0.9)); glowTau = 1; sm = 0.25; break
      case 'gyp': ball(n * 2.2 | 0, r, 0.5, (x, y, z) => S(x, y, z, 3.2, life * (0.8 + R()), R() < 0.8 ? C.white : c, 2.2, T.TWINKLE, 0, 0, C.white, 99, 0.62, 0.9)); this.snd('crackle', t + 0.35, p, 0.4); glowTau = 0.9; break
      case 'leaves': ball(n * 0.5 | 0, r, 0.4, (x, y, z) => S(x, y, z, 3, life * 3.4, c, 7.5 + R() * 3, T.TWINKLE, 0.25, TK.GOLD, c2, life * 1.6, 1.15)); glowTau = 2; break
      case 'crossette': { const m = 14, ts = 0.62, k = 1.9
        ball(m, r * 0.72, 0.03, (x, y, z) => { const v: V3 = [x * k, y * k, z * k]; this.star(t, p[0], p[1], p[2], v[0], v[1], v[2], ts, c, I * 1.3, k, 3, sz * 1.2, 0, 0.5)
          const q = this.pos(p, v, k, 3, ts); for (let a = 0; a < 4; a++) { const th = a * 1.5708 + 0.78, dx = Math.cos(th) * r * 1.5, dy = Math.sin(th) * r * 1.5; this.star(t + ts, q[0], q[1], q[2], dx * 0.9 + v[0] * 0.1, dy, dx * 0.45, 0.75, c2, I * 1.2, 2.6, 4, sz, 0, 0.4) } })
        this.snd('crackle', t + ts, p, 0.8); break }
    }
    this.shots++
    const e = r * r * 62 * (I / 18)
    this.glow(t, p, [(c[0] + c2[0]) / 2, (c[1] + c2[1]) / 2, (c[2] + c2[2]) / 2], e, glowTau * life)
    this.glow(t, p, C.white, e * 0.9, 0.07, 0.005)
    sm = o.smoke ?? sm; this.puff(p, r * 0.5, sm * 1.2, 0.5); for (let q = 0; q < 4; q++) this.puff([p[0] + (R() - 0.5) * r * 1.2, p[1] + (R() - 0.5) * r, p[2] + (R() - 0.5) * r * 1.2], r * 0.35, sm * 0.7, 0.35)
    if (!o.quiet) this.snd(r > 60 ? 'bigboom' : 'boom', t, p, clamp(r / 40, 0.3, 2))
  }
  /** pattern shell. `pts` are in [-1,1]²; yaw = compass direction the drawing faces (0 = north) */
  pattern(t: number, p: V3, pts: [number, number, RGB?][], o: { r?: number; col?: RGB; yaw?: number; life?: number; i?: number; type?: number; depth?: number; trail?: number } = {}) {
    const r = o.r ?? 32, k = 2.5, yaw = o.yaw ?? 0, c = o.col ?? C.red, cx = -Math.cos(yaw), cz = -Math.sin(yaw), nx = Math.sin(yaw), nz = -Math.cos(yaw), layers = o.depth ? 2 : 1
    for (let l = 0; l < layers; l++) for (const [a, b, pc] of pts) {
      const d = (l - (layers - 1) / 2) * (o.depth ?? 0), j = 0.02 * (this.R() - 0.5), x = (a + j) * r, y = (b + j) * r
      this.star(t, p[0], p[1], p[2], (cx * x + nx * d * r) * k, y * k, (cz * x + nz * d * r) * k, (o.life ?? 2.5) * (0.93 + 0.14 * this.R()), pc ?? c, (o.i ?? 12) * 1.7, k, 1.7, clamp(r * 0.03, 0.7, 2.6), o.type ?? 0, o.trail ?? 0.1)
    }
    this.shots++
    this.glow(t, p, c, r * r * 70, 1); this.puff(p, r * 0.5, 0.16); this.snd('boom', t, p, 1)
  }
  /** falls of sparks from a ledge: `dur` seconds of continuous emission */
  falls(t: number, tier: number, side: Side, dur: number, c: RGB, o: { rate?: number; v?: number; life?: number; i?: number; type?: number; u0?: number; u1?: number } = {}) {
    const R = this.R, n = Math.round(dur * (o.rate ?? 150) * this.quality), nn = NRM[side]
    for (let q = 0; q < n; q++) {
      const u = (o.u0 ?? -1) + ((o.u1 ?? 1) - (o.u0 ?? -1)) * R(), p = this.ledge(tier, side, u), v = (o.v ?? 9) * (0.5 + R())
      this.star(t + (q / n) * dur, p[0], p[1], p[2], nn[0] * v + (R() - 0.5) * 4, (R() - 0.3) * 4, nn[2] * v + (R() - 0.5) * 4, (o.life ?? 2.5) * (0.7 + 0.6 * R()), c, (o.i ?? 6) * 1.7, 0.75, 8.5, 0.5, o.type ?? T.TWINKLE, 0.5, c === C.gold ? TK.GOLD : TK.OWN)
    }
    this.shots += 10
    const m = this.ledge(tier, side, 0); m[1] -= 14; m[0] += nn[0] * 9; m[2] += nn[2] * 9
    this.glow(t, m, c, 15000, dur, 0.3); for (let q = 0; q < dur * 2; q++) this.puff([m[0] + (R() - 0.5) * 40 * Math.abs(TAN[side][0]), m[1] - R() * 14, m[2] + (R() - 0.5) * 40 * Math.abs(TAN[side][2])], 13, 0.05, 0.1)
    this.snd('hiss', t, m, 0.5)
  }
  /** 360° wheel: jets around the tower that rotate for `dur` seconds */
  wheel(t: number, y: number, rad: number, dur: number, rps: number, arms: number, cols: RGB[], o: { v?: number; life?: number; up?: number; i?: number; rate?: number } = {}) {
    const R = this.R, rate = (o.rate ?? 34) * this.quality, n = Math.round(dur * rate)
    for (let q = 0; q < n; q++) for (let a = 0; a < arms; a++) {
      const tt = q / rate, th = (a / arms) * 6.28318 + tt * rps * 6.28318, cx = Math.cos(th), cz = Math.sin(th), v = (o.v ?? 44) * (0.88 + 0.24 * R()), tx = -cz * Math.sign(rps), tz = cx * Math.sign(rps)
      this.star(t + tt, cx * rad, y, cz * rad, (cx * 0.86 + tx * 0.5) * v, (o.up ?? 0.12) * v + (R() - 0.5) * 3, (cz * 0.86 + tz * 0.5) * v, (o.life ?? 0.95) * (0.75 + 0.5 * R()), cols[a % cols.length], (o.i ?? 9) * 1.8, 1.2, 5, 0.75, 0, 0.5)
    }
    this.shots += arms * Math.max(1, Math.round(dur * 2))
    for (let q = 0; q < dur * 3; q++) { const th = (q / 3) * rps * 6.283; this.glow(t + q / 3, [Math.cos(th) * (rad + 14), y, Math.sin(th) * (rad + 14)], cols[q % cols.length], 34000, 0.4, 0.1); this.puff([Math.cos(th) * (rad + 12), y, Math.sin(th) * (rad + 12)], 14, 0.1, 0.4) }
    this.snd('hiss', t, [0, y, 0], 0.9)
  }
  /** "dynamic spreading wings": feathers sweep open from both shoulders of the 90F crown */
  wings(t: number, y: number, o: { cols?: RGB[]; v?: number; feathers?: number; open?: number; sides?: Side[]; i?: number; down?: number } = {}) {
    const cols = o.cols ?? [C.white, C.gold], F = o.feathers ?? 22, open = o.open ?? 1.3
    for (const side of o.sides ?? ([0, 2] as Side[])) for (const s of [-1, 1]) for (let f = 0; f < F; f++) {
      const w = f / (F - 1), el = (o.down ?? -18) + w * (86 - (o.down ?? -18)), a = (el * Math.PI) / 180, r = TAN[side], n = NRM[side]
      const len = 0.62 + 0.55 * Math.sin(Math.PI * Math.min(1, 0.18 + w * 0.85)), v = (o.v ?? 92) * len, tt = t + (1 - Math.pow(1 - w, 1.4)) * open
      const d: V3 = [r[0] * s * Math.cos(a) + n[0] * 0.16, Math.sin(a) + 0.12, r[2] * s * Math.cos(a) + n[2] * 0.16]
      const p: V3 = [r[0] * s * 15 + n[0] * 12, y, r[2] * s * 15 + n[2] * 12]
      this.shots -= 2 // a feather is one triple-headed effect
      for (let q = 0; q < 3; q++) this.cometAt(tt + q * 0.05, p, d, { v: v * (1 - q * 0.16), col: cols[(f + q) % cols.length], life: 1.75 - q * 0.2, trail: 1.35, tk: cols[(f + q) % cols.length] === C.gold ? TK.GOLD : TK.SILVER, size: 0.95 - q * 0.15, g: 6, k: 0.8, i: o.i ?? 13 })
    }
  }
}
const _w = new THREE.Vector3()

/* ---------- pattern drawings ---------- */
export type Pat = [number, number, RGB?][]
export const heart = (n = 72): Pat => Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.28318; return [(16 * Math.sin(a) ** 3) / 16.5, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.4) / 16.5] as [number, number] })
export const smile = (): Pat => {
  const o: Pat = []
  for (let i = 0; i < 64; i++) { const a = (i / 64) * 6.28318; o.push([Math.cos(a), Math.sin(a), C.yellow]) }
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28318; o.push([s * 0.36 + Math.cos(a) * 0.1, 0.3 + Math.sin(a) * 0.15, C.orange]) }
  for (let i = 0; i <= 24; i++) { const a = Math.PI * (1.13 + (i / 24) * 0.74); o.push([Math.cos(a) * 0.62, Math.sin(a) * 0.62 + 0.08, C.red]) }
  return o
}
const poly = (p: [number, number][], n: number, closed = false, c?: RGB): Pat => {
  const o: Pat = [], q = closed ? [...p, p[0]] : p, L = q.slice(1).map((b, i) => Math.hypot(b[0] - q[i][0], b[1] - q[i][1])), tot = L.reduce((a, b) => a + b, 0)
  for (let i = 0; i < n; i++) { let d = (i / n) * tot, s = 0; while (s < L.length - 1 && d > L[s]) d -= L[s++]; const f = d / L[s]; o.push([q[s][0] + (q[s + 1][0] - q[s][0]) * f, q[s][1] + (q[s + 1][1] - q[s][1]) * f, c]) }
  return o
}
export const dove = (): Pat => [
  ...poly([[-1, 0.12], [-0.86, 0.26], [-0.68, 0.3], [-0.52, 0.18], [-0.3, 0.14], [-0.34, 0.5], [-0.12, 0.96], [0.12, 0.6], [0.28, 0.2], [0.62, 0.02], [1, 0.14], [0.94, -0.12], [0.7, -0.24], [0.3, -0.34], [-0.1, -0.38], [-0.46, -0.24], [-0.68, 0.02]], 92, true, C.white),
  ...poly([[-0.1, 0.1], [0.1, 0.5], [0.42, 0.86], [0.44, 0.42], [0.34, 0.16]], 28, false, C.silver), [-0.76, 0.16, C.aqua],
]
export const star5 = (c?: RGB): Pat => poly(Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.28318 + Math.PI / 2, r = i % 2 ? 0.42 : 1; return [Math.cos(a) * r, Math.sin(a) * r] as [number, number] }), 80, true, c)
export const baseball = (): Pat => { const o: Pat = []; for (let i = 0; i < 60; i++) { const a = (i / 60) * 6.28318; o.push([Math.cos(a), Math.sin(a), C.white]) } for (const s of [-1, 1]) for (let i = 0; i <= 15; i++) { const a = -0.85 + (i / 15) * 1.7; o.push([s * (1.35 - Math.cos(a) * 0.86), Math.sin(a) * 0.98, C.red]) } return o }
export const butterfly = (c1: RGB, c2: RGB): Pat => Array.from({ length: 150 }, (_, i) => { const a = (i / 150) * 6.28318 * 1, r = Math.exp(Math.sin(a)) - 2 * Math.cos(4 * a) + Math.sin((2 * a - Math.PI) / 24) ** 5; return [(Math.sin(a) * r) / 3.6, (Math.cos(a) * r) / 3.6, i % 3 ? c1 : c2] as [number, number, RGB] })
/** Claude spark: tapered rays around a centre */
export const spark = (c: RGB): Pat => { const o: Pat = [], L = [1, 0.8, 0.96, 0.84, 1, 0.78, 0.95, 0.86, 1, 0.82, 0.93, 0.85]; for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.28318 + 0.12; for (let q = 1; q <= 13; q++) { const f = (q / 13) * L[i], w = 0.055 * (0.55 + f); for (const s of [-1, 0, 1]) o.push([Math.cos(a) * f - Math.sin(a) * w * s, Math.sin(a) * f + Math.cos(a) * w * s, c]) } } return o }
/** rasterises text into a dot pattern (white-on-black canvas → points) */
export function textPattern(s: string, c: RGB, font = '900 64px "Arial Black",Arial,sans-serif', step = 3): Pat {
  const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true })!
  g.font = font; const w = Math.ceil(g.measureText(s).width) + 8; cv.width = w; cv.height = 84
  g.font = font; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(s, 4, 44)
  const d = g.getImageData(0, 0, w, 84).data, o: Pat = []
  for (let y = 0; y < 84; y += step) for (let x = 0; x < w; x += step) if (d[(y * w + x) * 4 + 3] > 128) o.push([(x - w / 2) / (w / 2), -(y - 42) / (w / 2), c])
  return o
}
