import * as THREE from 'three'
import { FX, C, rainbow, ALL, heart, smile, dove, star5, spark, butterfly, textPattern, type RGB, type Side, type Cue, type ShellKind, type CometOpt, type Pat, type V3 } from './effects'
import { T, TK } from './Particles'
import { rng, sstep, HALF, TIER_Y, CROWN_Y } from './shared'
import { LED_W, LED_H, type Tower } from './Tower'
import type { Lasers } from './Lasers'
import { CLAWD, drawClawd } from './Clawd'

export interface Chapter { t: number; name: string; note: string; mood: number }
export interface Show {
  id: string; tab: string; title: string; sub: string; date: string; dur: number; tail: number; shots: string; bpm: number
  wx: { dir: number; w10: number; w100: number; rain: number; cloud: number; temp: number; text: string }
  smoke: number; chapters: Chapter[]; sources: string[]; known: string; guess: string
  score: (S: Score) => void
  light: (t: number, tw: Tower) => void
  led?: (g: CanvasRenderingContext2D, t: number) => void
  ledFaces?: [number, number, number, number]
  lasers?: (t: number, L: Lasers) => void
}
type Fn = (fx: FX, t: number) => void
const pick = <X,>(a: readonly X[], i: number) => a[((i % a.length) + a.length) % a.length]

export class Score {
  cues: Cue[] = []
  keep: [number, number, number, number] = [1, 0.5, 0.7, 0.5]
  echo = 1
  private fx: FX
  constructor(fx: FX) { this.fx = fx }
  at(t: number, f: Fn) { const i = this.cues.length; this.cues.push({ t, run: () => { this.fx.R = rng(i * 7919 + 13); this.fx.echo = this.echo; this.fx.keep = this.keep; f(this.fx, t) } }) }
  /** run f on every beat of [a,b) */
  beat(a: number, b: number, bpm: number, f: (fx: FX, t: number, i: number) => void, off = 0) { const d = 60 / bpm; let i = 0; for (let t = a + off * d; t < b - 1e-6; t += d) { const k = i++; this.at(t, (fx, tt) => f(fx, tt, k)) } }
  done() { return this.cues.sort((a, b) => a.t - b.t) }
}

/* ---------------------------------------------------------------- phrases */
const NS: Side[] = [0, 2], EW: Side[] = [1, 3]
/** a fan in the plane of the façade, fired from the centre of a ledge */
const fan = (fx: FX, t: number, tier: number, col: RGB, o: CometOpt & { n?: number; spread?: number; sides?: Side[]; u?: number; stag?: number; cols?: RGB[] } = {}) => {
  const n = o.n ?? 7, sp = o.spread ?? 62
  if (fx.echo-- > 0) { const e = fx.echo; fx.echo = 0; fan(fx, t + 0.13, (tier + 4) % 8, col, { ...o, n: Math.max(5, n - 2), sides: NS }); fx.echo = e }
  for (const s of o.sides ?? ALL) for (let i = 0; i < n; i++) { const a = n > 1 ? -sp + (2 * sp * i) / (n - 1) : 0; fx.comet(t + (o.stag ?? 0) * i, tier, s, (o.u ?? 0) + (n > 1 ? ((i / (n - 1)) * 2 - 1) * 0.35 : 0), { ...o, col: o.cols ? pick(o.cols, i) : col, tilt: Math.max(Math.abs(a), 9), yaw: Math.sign(a || 1) * (Math.abs(a) < 12 ? 20 : 76) }) }
}
/** comets leaving both edges of the building: the "bamboo leaf" silhouette of the 101 show */
const leaves = (fx: FX, t: number, tier: number, col: RGB, o: CometOpt & { n?: number; a0?: number; a1?: number; sides?: Side[] } = {}) => {
  const n = o.n ?? 3; if (fx.echo-- > 0) { const e = fx.echo; fx.echo = 0; leaves(fx, t + 0.1, (tier + 3) % 8, col, { ...o, sides: NS }); fx.echo = e }
  for (const s of o.sides ?? NS) for (const q of [-1, 1]) for (let i = 0; i < n; i++) fx.comet(t, tier, s, q * 0.96, { ...o, col, tilt: (o.a0 ?? 28) + (((o.a1 ?? 72) - (o.a0 ?? 28)) * i) / Math.max(1, n - 1), yaw: q * 82 })
}
const cross = (fx: FX, t: number, tier: number, col: RGB, o: CometOpt & { sides?: Side[]; n?: number } = {}) => { for (const s of o.sides ?? ALL) for (const q of [-1, 1]) for (let i = 0; i < (o.n ?? 3); i++) fx.comet(t, tier, s, q * (0.95 - i * 0.12), { ...o, col, tilt: 26 + i * 12, yaw: -q * 72 }) }
const wall = (fx: FX, t: number, tier: number, col: RGB, o: CometOpt & { n?: number; sides?: Side[] } = {}) => { const n = o.n ?? 6; for (const s of o.sides ?? ALL) for (let i = 0; i < n; i++) fx.comet(t, tier, s, (i / (n - 1)) * 1.9 - 0.95, { ...o, col, tilt: o.tilt ?? 16, yaw: 0 }) }
const mines = (fx: FX, t: number, tier: number, col: RGB, o: Parameters<FX['mine']>[4] & { sides?: Side[]; us?: number[] } = {}) => { for (const s of o.sides ?? ALL) for (const u of o.us ?? [-0.8, 0.8]) fx.mine(t, tier, s, u, { ...o, col, yaw: u * 50 }) }
const ringC = (fx: FX, t: number, y: number, rad: number, n: number, tilt: number, cols: RGB[], o: CometOpt = {}) => { for (let i = 0; i < n; i++) { const a = (i / n) * 6.28318 + 0.13, s = Math.sin((tilt * Math.PI) / 180), d: V3 = [Math.cos(a) * s, Math.cos((tilt * Math.PI) / 180), Math.sin(a) * s]; fx.cometAt(t, [Math.cos(a) * rad, y, Math.sin(a) * rad], d, { ...o, col: pick(cols, i) }) } }
const crown = (fx: FX, t: number, cols: RGB[], n = 18, o: CometOpt = {}) => { ringC(fx, t, CROWN_Y + 4, 16, n, 58, cols, { v: 82, ...o }); ringC(fx, t + 0.12, CROWN_Y + 16, 13, n >> 1, 26, cols, { v: 92, ...o }) }
const shells = (fx: FX, t: number, k: ShellKind, cols: RGB[], o: { n?: number; tiers?: number[]; r?: number; life?: number; sides?: Side[]; fuse?: number; col2?: RGB; i?: number } = {}) => {
  const n = o.n ?? 4; for (let i = 0; i < n; i++) { const tier = o.tiers ? pick(o.tiers, i) : (i * 3 + ((fx.R() * 3) | 0)) % 8, s = o.sides ? pick(o.sides, i) : ((i % 2 ? (fx.R() < 0.5 ? 1 : 3) : fx.R() < 0.7 ? 0 : 2) as Side), q = fx.R() < 0.5 ? -1 : 1
    fx.lift(t + fx.R() * 0.22, tier, s, q * (0.5 + 0.45 * fx.R()), (o.fuse ?? 0.95) * (0.9 + fx.R() * 0.25), { kind: k, col: pick(cols, i), col2: o.col2 ?? pick(cols, i + 1), r: (o.r ?? 24) * (0.85 + fx.R() * 0.3), life: o.life, i: o.i, tilt: 34 + fx.R() * 26, yaw: q * (45 + fx.R() * 45), v: 58 + fx.R() * 14 }) }
}
/** shells above the crown */
const high = (fx: FX, t: number, k: ShellKind, cols: RGB[], o: { n?: number; r?: number; h?: number; w?: number; life?: number; col2?: RGB; i?: number } = {}) => { const n = o.n ?? 3; for (let i = 0; i < n; i++) { const x = n > 1 ? (i / (n - 1)) * 2 - 1 : 0, a = x * 32; fx.lift(t + i * 0.06, 8, (i % 2 ? 2 : 0) as Side, x * 0.8, 1.35 + (o.h ?? 0) + (1 - Math.abs(x)) * 0.25, { kind: k, col: pick(cols, i), col2: o.col2 ?? pick(cols, i + 2), r: o.r ?? 40, life: o.life, i: o.i, tilt: Math.max(4, Math.abs(a) * (o.w ?? 1)), yaw: Math.sign(a || 1) * 86, v: 88 }) } }
const curtain = (fx: FX, t: number, tiers: number[], dur: number, c: RGB, o: Parameters<FX['falls']>[5] & { sides?: Side[] } = {}) => { for (const k of tiers) for (const s of o.sides ?? ALL) fx.falls(t, k, s, dur, c, o) }
/** a figure shown on the north and south sides */
const figure = (fx: FX, t: number, y: number, p: Pat, r: number, col: RGB, o: { x?: number; life?: number; all?: boolean; type?: number; trail?: number; face?: boolean } = {}) => { for (const s of o.all && !o.face ? [0, 1, 2, 3] : [0]) { const yaw = o.face ? fx.viewer : (s * Math.PI) / 2, x = o.x ?? 0, d = 46, cx = -Math.cos(yaw), cz = -Math.sin(yaw); fx.pattern(t, [Math.sin(yaw) * d + cx * x, y, -Math.cos(yaw) * d + cz * x], p, { r, col, yaw, life: o.life ?? 2.8, type: o.type, trail: o.trail }) } }
const run = (up: boolean, i: number) => (up ? i % 8 : 7 - (i % 8))

/** dense closing barrage used, with different palettes, by every modern show */
const barrage = (S: Score, a: number, b: number, bpm: number, cols: RGB[], gold = true) => {
  S.beat(a, b, bpm, (fx, t, i) => { const k = i % 4; for (let q = 0; q < 8; q++) if ((q + i) % 2 === 0) fan(fx, t + q * 0.018, q, pick(cols, q + i), { n: k === 3 ? 7 : 5, spread: k < 2 ? 66 : 44, sides: k % 2 ? ALL : NS, cols: k === 3 ? cols : undefined, v: 82, life: 1.85 }); if (k === 0) crown(fx, t, cols, 22) })
  S.beat(a, b, bpm / 2, (fx, t, i) => { shells(fx, t, pick(['peony', 'chrys', 'crackle', 'pistil'] as const, i), cols, { n: 7, r: 27 }); high(fx, t, pick(['chrys', 'peony', 'crackle'] as const, i), cols, { n: 5, r: 40, w: 1.5 }) }, 0.5)
  if (gold) S.beat(a, b, bpm / 4, (fx, t) => { for (let q = 0; q < 8; q += 1) mines(fx, t + q * 0.03, q, C.gold, { tk: TK.GOLD, trail: 0.6, v: 66, us: [-0.9, 0, 0.9] }) })
}
/** the wide golden brocade that ends the night */
const goldEnd = (S: Score, t: number) => {
  S.at(t, (fx) => { for (let q = 0; q < 8; q++) { fan(fx, t + q * 0.05, q, C.gold, { n: 9, spread: 74, tk: TK.GOLD, trail: 2.4, life: 2.5, v: 86, size: 1, type: T.TWINKLE }); leaves(fx, t + 0.5 + q * 0.05, q, C.gold, { n: 4, tk: TK.GOLD, trail: 2.6, life: 2.6, v: 90, a0: 20, a1: 80, sides: ALL }) } })
  S.at(t + 0.9, (fx, tt) => { high(fx, tt, 'kamuro', [C.gold], { n: 5, r: 62, w: 1.7 }); high(fx, tt + 0.7, 'kamuro', [C.gold], { n: 3, r: 74, h: 0.35 }) })
  S.at(t + 1.5, (fx, tt) => shells(fx, tt, 'kamuro', [C.gold], { n: 12, r: 36 }))
  S.at(t + 2.3, (fx, tt) => { curtain(fx, tt, [1, 3, 5, 7], 2.6, C.gold, { rate: 190 }); crown(fx, tt, [C.gold], 30, { tk: TK.GOLD, trail: 2.5, life: 2.7, v: 96 }) })
}

/* ---------------------------------------------------------------- LED helpers */
type G = CanvasRenderingContext2D
const TC = '"PingFang TC","Noto Sans TC","Microsoft JhengHei","Heiti TC",sans-serif'
const wipe = (g: G) => { g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, LED_W, LED_H) }
const vtext = (g: G, s: string, c: string | string[], size = 74, y0 = 0, font = TC, step = 84) => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${size}px ${font}`;[...s].forEach((ch, i) => { g.fillStyle = Array.isArray(c) ? c[i % c.length] : c; g.fillText(ch, LED_W / 2, y0 + 45 + i * step) }) }
const big = (g: G, s: string, y: number, size: number, c: string, sx = 1) => { g.save(); g.translate(LED_W / 2, y); g.scale(sx, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${size}px "Arial Black",${TC}`; g.fillStyle = c; g.fillText(s, 0, 0); g.restore() }
const ledHeart = (g: G, y: number, s: number, c: string) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i <= 60; i++) { const [a, b] = heart(60)[i % 60]; g.lineTo(LED_W / 2 + a * s, y - b * s) } g.fill() }
const stripes = (g: G, t: number, h0: number, sp = 60) => { for (let i = 0; i < 48; i++) { g.fillStyle = `hsl(${(h0 + i * 9 + t * sp) % 360},95%,${46 + 14 * Math.sin(i * 0.8 + t * 5)}%)`; g.fillRect(0, i * 14, LED_W, 9) } }
const rise = (g: G, t: number, c: string, sp = 1) => { for (let i = 0; i < 9; i++) { const y = LED_H - ((t * 260 * sp + i * 90) % (LED_H + 120)), a = g.createLinearGradient(0, y, 0, y + 90); a.addColorStop(0, c); a.addColorStop(1, '#000'); g.globalCompositeOperation = 'lighter'; g.fillStyle = a; g.beginPath(); g.moveTo(48, y - 24); g.lineTo(90, y + 12); g.lineTo(90, y + 90); g.lineTo(6, y + 90); g.lineTo(6, y + 12); g.fill() } g.globalCompositeOperation = 'source-over' }
const waves = (g: G, t: number, c1: string, c2: string) => { for (let k = 0; k < 12; k++) { g.fillStyle = k % 2 ? c1 : c2; g.beginPath(); const y = k * 60 + 20; g.moveTo(0, y + 40); for (let x = 0; x <= LED_W; x += 6) g.lineTo(x, y + Math.sin(x * 0.07 + t * 3 + k) * 13); for (let x = LED_W; x >= 0; x -= 6) g.lineTo(x, y + 24 + Math.sin(x * 0.07 + t * 3 + k + 0.6) * 11); g.fill() } }
const count = (g: G, t: number, c = '#fff') => { const n = Math.ceil(-t), f = 1 - (-t - Math.floor(-t)); wipe(g); if (n > 10 || n < 1) return; g.globalAlpha = 1 - f * 0.55; for (let k = 0; k < 8; k++) big(g, String(n), 45 + k * 84, n > 9 ? 62 : 84, c, 1.15); g.globalAlpha = 1; g.fillStyle = c; g.fillRect(0, 0, LED_W * (1 - f), 6); g.fillRect(0, LED_H - 6, LED_W * (1 - f), 6) }
const ring = (g: G, t: number, c: string) => { g.strokeStyle = c; g.lineWidth = 7; for (let i = 0; i < 7; i++) { const r = ((t * 130 + i * 70) % 480); g.globalAlpha = 1 - r / 480; g.beginPath(); g.arc(48, 336, r, 0, 6.3); g.stroke() } g.globalAlpha = 1 }
const YEARC = ['#ff3b30', '#ffcc00', '#34c759', '#0af']

/* ---------------------------------------------------------------- light helpers */
const hue = (h: number, s = 1): [number, number, number] => { const f = (k: number) => Math.max(0, Math.min(1, Math.abs(((h + k) % 1) * 6 - 3) - 1)); return [1 - s + s * f(0), 1 - s + s * f(2 / 3), 1 - s + s * f(1 / 3)].map((v) => v * v) as [number, number, number] }
const glowAll = (tw: Tower, f: (m: number) => readonly number[], k = 1) => tw.mod.forEach((v, m) => { const c = f(m); v.set(c[0] * k, c[1] * k, c[2] * k) })
const chase = (tw: Tower, t: number, cols: readonly RGB[], sp = 2, k = 0.5) => glowAll(tw, (m) => { const p = m / 8 - t * sp * 0.25, i = Math.floor(p), f = p - i, c = pick(cols, i + 64), b = Math.exp(-f * 2.2); return [c[0] * b, c[1] * b, c[2] * b] }, k)
const beatP = (t: number, bpm: number) => Math.exp(-(((t * bpm) / 60) % 1) * 4)
/** modern shows: the façade blacks out before the count */
const preBlack = (t: number, tw: Tower, col: RGB) => { const k = sstep(-10.5, -9.8, t); glowAll(tw, (m) => (m >= 9 ? col : col), 0.8 * (1 - k)); if (t > -10) { const n = Math.floor(t + 10), f = t + 10 - n; glowAll(tw, (m) => (m === 0 || m > 8 ? [0, 0, 0] : m - 1 <= n - 2 ? [0.5 * Math.exp(-f * 3), 0.5 * Math.exp(-f * 3), 0.55 * Math.exp(-f * 3)] : [0, 0, 0]), 1) } }
const fixture = (tier: number, s: Side, u: number, out = 1): V3 => { const n = [[0, -1], [1, 0], [0, 1], [-1, 0]][s], r = [[1, 0], [0, 1], [-1, 0], [0, -1]][s], h = HALF + out; return tier > 7 ? [n[0] * 16 + r[0] * u * 15, CROWN_Y, n[1] * 16 + r[1] * u * 15] : [n[0] * h + r[0] * u * HALF, TIER_Y[tier], n[1] * h + r[1] * u * HALF] }
const fanBeams = (L: Lasers, t: number, c1: RGB, c2: RGB, k: number, sp = 1) => { for (const s of ALL) for (let i = 0; i < 9; i++) { const u = i / 4 - 1, o = fixture(8, s, u * 0.9), n = [[0, -1], [1, 0], [0, 1], [-1, 0]][s], r = [[1, 0], [0, 1], [-1, 0], [0, -1]][s], a = u * (0.55 + 0.45 * Math.sin(t * sp + s)), e = 0.32 + 0.22 * Math.sin(t * sp * 0.7 + i * 0.6); L.beam(o, [n[0] + r[0] * a, e, n[1] + r[1] * a], 1500, 0.5, i % 2 ? c1 : c2, k) } }
const sideBeams = (L: Lasers, t: number, c: RGB, k: number) => { for (let q = 0; q < 8; q++) for (const u of [-1, 1]) { const o = fixture(q, 0, u * 0.98), a = 0.35 + 0.5 * Math.sin(t * 1.3 + q * 0.45); L.beam(o, [u, a, -0.35], 900, 0.42, c, k) } }

const SRC = { wiki: 'https://zh.wikipedia.org/zh-tw/台北101跨年煙火表演', era: 'https://open-meteo.com/ (ERA5)' }

/* ================================================================== SHOWS */
const s2005: Show = {
  id: '2005', tab: '2005', title: '史上第一場', sub: '世界首度於摩天大樓施放的跨年煙火', date: '2004.12.31 → 2005.01.01', dur: 35, tail: 14, shots: '發數未公布', bpm: 120,
  wx: { dir: 357, w10: 3.71, w100: 6.2, rain: 0, cloud: 0.72, temp: 7.0, text: '北風 3.7 m/s・7°C・多雲' }, smoke: 1.35,
  chapters: [{ t: 0, name: '第一次', note: '紅白兩色，自八節避難平台向四周射出', mood: 0 }],
  known: '35 秒、紅白二色、由每節避難平台向四周發射；倒數時外牆黃白燈由下往上逐節熄滅。', guess: '逐秒施放順序。', sources: [SRC.wiki, 'https://www.ettoday.net/news/20151223/618313.htm', SRC.era],
  light: (t, tw) => glowAll(tw, (m) => { const y: RGB = [1, 0.74, 0.36]; if (t < -9) return y; if (t < 0) { const off = m === 0 ? -9 : m <= 8 ? -9 + m : -0.6; return t > off ? [0, 0, 0] : y } if (t > 36) { const k = sstep(36, 38, t); return [y[0] * k, y[1] * k, y[2] * k] } return [0, 0, 0] }, 0.85),
  score: (S) => {
    // 2004-era hardware: straight single shots and mines, no computer-swept fans
    for (let r = 0; r < 2; r++) for (let q = 0; q < 8; q++) S.at(r * 3.6 + q * 0.42, (fx, t) => { wall(fx, t, q, r ? C.red : C.white, { n: 5, tilt: 38, life: 1.5, v: 60, tk: r ? TK.OWN : TK.SILVER }) })
    S.beat(7.4, 16, 75, (fx, t, i) => { for (let q = 0; q < 8; q++) if (q % 2 === i % 2) mines(fx, t, q, i % 4 < 2 ? C.red : C.white, { v: 52, n: 22, us: [-0.7, 0, 0.7], tilt: 44 }) })
    S.beat(16, 25, 100, (fx, t, i) => { const q = run(i % 16 < 8, i); wall(fx, t, q, i % 2 ? C.white : C.red, { n: 6, tilt: 30, v: 66 }); wall(fx, t, (q + 4) % 8, i % 2 ? C.red : C.white, { n: 6, tilt: 46, v: 58 }) })
    S.beat(25, 32, 110, (fx, t, i) => { for (let q = i % 2; q < 8; q += 2) { wall(fx, t, q, i % 4 < 2 ? C.red : C.white, { n: 5, tilt: 40, v: 66 }) } if (i % 3 === 0) crown(fx, t, [C.red, C.white], 14) })
    S.at(32, (fx, t) => { for (let q = 0; q < 8; q++) { wall(fx, t + q * 0.06, q, C.white, { n: 6, tilt: 42, tk: TK.SILVER, trail: 1.2, life: 2 }); mines(fx, t + 0.5 + q * 0.05, q, C.red, { us: [-0.8, -0.3, 0.3, 0.8], tilt: 40 }) } })
    S.at(33.6, (fx, t) => { for (let q = 0; q < 8; q++) mines(fx, t, q, q % 2 ? C.white : C.red, { us: [-0.9, -0.3, 0.3, 0.9], v: 70, tilt: 42 }); crown(fx, t, [C.white, C.red], 26) })
  },
}

const s2022: Show = {
  id: '2022', tab: '2022', title: '迎向美好未來', sub: '全球首次高樓「動態展翅」與「高空愛心」', date: '2021.12.31 → 2022.01.01', dur: 360, tail: 26, shots: '約 16,000 發', bpm: 104,
  wx: { dir: 77, w10: 4.06, w100: 7.18, rain: 0.22, cloud: 0.86, temp: 15.5, text: '東北東風 4.1 m/s・15.5°C・微雨' }, smoke: 1.05,
  chapters: [{ t: 0, name: '第一章｜克服疫情 迎向曙光', note: '迎接健康繁榮美好未來', mood: 0 }, { t: 88, name: '第二章｜世界看見台灣文明 展翅國際舞台', note: '90F 動態展翅煙火・360° 輪狀煙火', mood: 1 }, { t: 178, name: '第三章｜關懷世界 祈福人類', note: '高空愛心・圓形與扇形・霞草煙火', mood: 2 }, { t: 268, name: '第四章｜愛與希望 精彩綻放', note: '一起迎向 2022 美好未來', mood: 3 }],
  known: '360 秒、約 1.6 萬發、四章名稱、T‑Pad、展翅／愛心／輪狀／霞草煙火與出現章節。', guess: '各章內逐拍編排與配色。', sources: [SRC.wiki, 'https://udn.com/news/story/7270/5977897', 'https://supertaste.tvbs.com.tw/hot/334074', SRC.era],
  ledFaces: [1, 0, 0, 0],
  led: (g, t) => { if (t < 0) return count(g, t); wipe(g); if (t < 6) return vtext(g, '2022新年快樂', ['#fff', '#ffd54a'], 72); if (t < 88) { rise(g, t, '#ff9a2e', 0.8); if (t % 22 > 17) { wipe(g); g.fillStyle = '#ffb43c'; g.beginPath(); g.arc(48, 672 - (t % 22 - 17) * 110, 42, 0, 7); g.fill(); rise(g, t, '#a3380a', 0.5) } } else if (t < 178) { t % 20 < 13 ? waves(g, t, '#0a63c9', '#11c5d9') : vtext(g, 'TAIWAN', ['#fff', '#59d0ff'], 82, 84, '"Arial Black",sans-serif') } else if (t < 268) { for (let k = 0; k < 4; k++) ledHeart(g, 42 + k * 168, 38 * (0.85 + 0.15 * beatP(t + k * 0.12, 60)), '#ff2d55') } else if (t < 352) stripes(g, t, 0); else vtext(g, '2022♥TAIWAN'.slice(0, 5), ['#ffd54a', '#ffd54a', '#ffd54a', '#ffd54a', '#ff2d55'], 82, 84, '"Arial Black",sans-serif') },
  light: (t, tw) => { if (t < 0) return preBlack(t, tw, [1, 0.7, 0.35]); if (t > 360) return glowAll(tw, () => [1, 0.55, 0.2], 0.5 * sstep(360, 364, t)); const c = t < 88 ? [C.gold, C.orange] : t < 178 ? [C.sky, C.aqua, C.white] : t < 268 ? [C.pink, C.magenta] : rainbow; chase(tw, t, c, 1.7, 0.34) },
  score: (S) => {
    S.keep = [0.72, 0.2, 0.42, 0.2]; const b = 104
    // I — dawn
    S.at(0, (fx, t) => { for (let q = 0; q < 8; q++) fan(fx, t + q * 0.1, q, C.gold, { n: 7, tk: TK.GOLD, trail: 1.3, life: 2 }); crown(fx, t + 0.9, [C.gold, C.white], 28); high(fx, t + 1, 'willow', [C.gold], { n: 5, r: 46 }) })
    S.beat(4, 34, b, (fx, t, i) => { const q = run(true, i); leaves(fx, t, q, i % 16 < 8 ? C.amber : C.gold, { n: 3, tk: TK.GOLD }); if (i % 2 === 0) fan(fx, t, (q + 3) % 8, C.white, { n: 5, spread: 46, tk: TK.SILVER }); if (i % 8 === 7) crown(fx, t, [C.orange, C.gold], 20) })
    S.beat(10, 34, b / 4, (fx, t) => shells(fx, t, 'glitter', [C.gold, C.orange], { n: 4 }))
    S.beat(34, 64, b, (fx, t, i) => { const k = (i >> 2) % 4; if (i % 4 === 0) curtain(fx, t, [k * 2 + 1], 1.9, C.gold, { rate: 130 }); for (let q = i % 2; q < 8; q += 2) cross(fx, t, q, i % 8 < 4 ? C.orange : C.lemon, { sides: i % 2 ? NS : EW }) })
    S.beat(38, 86, b / 4, (fx, t, i) => { high(fx, t, i % 2 ? 'chrys' : 'peony', [C.orange, C.yellow, C.red], { n: 3, r: 36 }); shells(fx, t + 0.3, 'peony', [C.yellow, C.orange, C.scarlet], { n: 5 }) })
    S.beat(64, 87, b, (fx, t, i) => { for (let q = 0; q < 8; q++) if ((q + i) % 4 === 0) fan(fx, t, q, pick([C.red, C.orange, C.yellow], q + i), { n: 7 }); if (i % 4 === 0) mines(fx, t, i % 8, C.silver, { type: T.TWINKLE }) })
    // II — wings
    const W = (t: number, cols: RGB[]) => S.at(t, (fx, tt) => { fx.wings(tt, CROWN_Y, { cols }); high(fx, tt + 1.3, 'gyp', [C.white], { n: 1, r: 44 }) })
    W(88.5, [C.white, C.gold]); W(95, [C.aqua, C.white]); W(118, [C.gold]); W(146, [C.red, C.white]); W(152, [C.sky, C.white]); W(170, [C.white, C.gold])
    S.beat(91, 112, b, (fx, t, i) => { for (let q = 0; q < 8; q++) if (q % 4 === i % 4) leaves(fx, t, q, i % 8 < 4 ? C.aqua : C.white, { n: 4, a0: 22, a1: 80, tk: i % 8 < 4 ? 0 : TK.SILVER }) })
    ;[100, 124, 158].forEach((a, i) => S.at(a, (fx, t) => { for (const q of [7, 5, 3, 1]) fx.wheel(t + (7 - q) * 0.12, TIER_Y[q], HALF + 2, 7, q % 4 === 1 ? 0.42 : -0.42, 8, i === 1 ? [C.gold, C.white] : [C.aqua, C.blue, C.white], { rate: 22 }) }))
    S.beat(108, 176, b / 2, (fx, t, i) => { const q = run(i % 16 < 8, i); fan(fx, t, q, pick([C.sky, C.green, C.white, C.aqua], i), { n: 9, spread: 72 }); fan(fx, t, (q + 4) % 8, C.white, { n: 5, tk: TK.SILVER }); if (i % 3 === 0) shells(fx, t, 'pistil', [C.blue, C.aqua, C.green], { n: 5 }) })
    S.beat(126, 176, b / 8, (fx, t, i) => high(fx, t, i % 2 ? 'saturn' : 'pistil', [C.aqua, C.gold, C.blue], { n: 3, r: 40 }))
    // III — hearts, circles, gypsophila
    ;[180, 186, 196, 206, 216].forEach((a, i) => S.at(a, (fx, t) => { figure(fx, t, 455 - (i % 2) * 8, heart(90), 46, i % 2 ? C.pink : C.red, { life: 3.2 }); if (i > 1) for (const x of [-62, 62]) figure(fx, t + 0.7, 330, heart(60), 24, C.magenta, { x }) }))
    S.beat(182, 224, b / 2, (fx, t, i) => { const q = run(true, i); fan(fx, t, q, i % 2 ? C.pink : C.white, { n: 9, spread: 80, life: 1.5 }); if (i % 4 === 2) for (const u of [-0.9, 0.9]) fx.lift(t, (q + 3) % 8, 0, u, 0.9, { kind: 'ring', col: C.magenta, r: 24, tilt: 50, yaw: u * 90 }) })
    S.beat(224, 266, b / 2, (fx, t, i) => { for (let q = i % 2; q < 8; q += 2) mines(fx, t + q * 0.03, q, C.white, { type: T.TWINKLE, n: 34, v: 62, trail: 0.12, col2: i % 4 < 2 ? C.pink : C.gold, us: [-0.9, 0, 0.9] }); if (i % 2) shells(fx, t, 'gyp', [C.white, C.pink], { n: 5, r: 25 }); if (i % 4 === 0) high(fx, t, 'gyp', [C.pink], { n: 3, r: 44 }) })
    // IV
    S.beat(268, 300, b, (fx, t, i) => { for (let q = 0; q < 8; q++) if ((q + i) % 3 === 0) fan(fx, t, q, pick(rainbow, q + (i >> 2)), { n: 5 }); if (i % 4 === 0) crown(fx, t, rainbow, 21) })
    S.beat(272, 322, b / 4, (fx, t, i) => { shells(fx, t, pick(['peony', 'crossette', 'chrys'] as const, i), rainbow, { n: 7 }); high(fx, t + 0.4, 'peony', rainbow, { n: 3, r: 42 }) })
    S.beat(300, 324, b / 4, (fx, t, i) => { curtain(fx, t, [i % 4 + 1, 7 - (i % 4)], 2.2, i % 2 ? C.gold : C.silver); W0(fx, t, i) }); const W0 = (fx: FX, t: number, i: number) => { for (let q = 0; q < 8; q += 2) cross(fx, t + 0.6, q + (i % 2), pick(rainbow, i + q)) }
    W(326, [C.gold, C.white]); barrage(S, 328, 351, b, rainbow); goldEnd(S, 352)
  },
}

const s2023: Show = {
  id: '2023', tab: '2023', title: '關懷世界 閃耀夢想', sub: '首度四面 360° 全方位展演', date: '2022.12.31 → 2023.01.01', dur: 300, tail: 26, shots: '約 16,000 發', bpm: 112,
  wx: { dir: 77, w10: 4.98, w100: 8.83, rain: 0.42, cloud: 1, temp: 17.5, text: '東北東風 5.0 m/s・17.5°C・有雨' }, smoke: 0.85,
  chapters: [{ t: 0, name: '第一章｜跨越', note: '煙火翅膀自 101 頂冠高飛', mood: 1 }, { t: 48, name: '第二章｜每一道光都是台灣的希望', note: '彩虹、運動員、多元與科技', mood: 3 }, { t: 98, name: '第三章｜向世界前進', note: '各國語言的 Hello', mood: 0 }, { t: 146, name: '第四章｜世界和平的閃耀未來', note: '和平鴿・笑臉', mood: 2 }, { t: 196, name: '第五章｜閃耀夢想的 2023', note: '金色系煙火', mood: 1 }, { t: 246, name: '最終章｜關懷世界 閃耀夢想', note: '生命之樹', mood: 3 }],
  known: '300 秒、約 1.6 萬發、六章名稱、展翅／和平鴿／笑臉／生命之樹圖樣、第五章金色系、四面雷射與電腦燈、低煙無屑。', guess: '圖樣出現的確切秒數與逐拍編排。', sources: [SRC.wiki, 'https://www.cna.com.tw/news/ahel/202301010003.aspx', 'https://supertaste.tvbs.com.tw/hot/340432', SRC.era],
  ledFaces: [1, 0, 0, 0],
  led: (g, t) => { if (t < 0) return count(g, t, '#9fe8ff'); wipe(g); if (t < 48) rise(g, t, '#7fd4ff', 1.1); else if (t < 98) stripes(g, t, 0, 90); else if (t < 146) { const h = ['HELLO', '你好', 'こんにちは', 'HOLA', '안녕', 'BONJOUR', 'HALLO', 'CIAO'], s = pick(h, Math.floor(t / 2)); vtext(g, s, ['#fff', '#40c4ff', '#ffe14a'], 78, Math.max(0, (8 - s.length) * 42)) } else if (t < 196) { ring(g, t, '#8fd8ff') } else if (t < 246) vtext(g, '2023', ['#ffd24a'], 96, 60, '"Arial Black",sans-serif', 152); else if (t < 292) { const n = Math.min(1, (t - 246) / 14); g.strokeStyle = '#3ddc84'; g.lineWidth = 8; g.beginPath(); g.moveTo(48, 672); g.lineTo(48, 672 - 420 * n); g.stroke(); for (let i = 0; i < 26 * n; i++) { g.fillStyle = pick(['#3ddc84', '#a5f06b', '#ffd24a'], i); g.beginPath(); g.arc(48 + Math.sin(i * 2.4) * 38, 420 - i * 15, 11, 0, 7); g.fill() } } else vtext(g, '閃耀夢想2023', ['#ffd24a', '#fff'], 74) },
  light: (t, tw) => { if (t < 0) return preBlack(t, tw, [0.4, 0.7, 1]); if (t > 300) return glowAll(tw, () => [0.3, 0.6, 1], 0.55 * sstep(300, 304, t)); chase(tw, t, t < 48 ? [C.white, C.sky] : t < 98 ? rainbow : t < 146 ? [C.blue, C.aqua] : t < 196 ? [C.white, C.sky] : t < 246 ? [C.gold, C.amber] : [C.green, C.gold, C.aqua], 2, 0.32) },
  lasers: (t, L) => { if (t < 0 || t > 300) return; const k = t < 48 ? 0.25 : t < 98 ? 0.7 : t < 146 ? 1 : t < 196 ? 0.6 : 0.4; fanBeams(L, t, t < 98 ? C.green : C.aqua, t < 146 ? C.blue : C.white, k * 1.2, 1); if (t > 98 && t < 146) sideBeams(L, t, C.green, 0.9) },
  score: (S) => {
    S.keep = [0.72, 0.2, 0.42, 0.2]; const b = 112
    S.at(0, (fx, t) => { fx.wings(t, CROWN_Y, { cols: [C.white, C.sky], feathers: 26 }); for (let q = 0; q < 8; q++) leaves(fx, t + 0.2 + q * 0.08, q, C.white, { n: 4, tk: TK.SILVER }) })
    ;[9, 22, 36].forEach((a, i) => S.at(a, (fx, t) => fx.wings(t, CROWN_Y, { cols: i % 2 ? [C.aqua, C.white] : [C.white, C.gold], sides: ALL })))
    S.beat(4, 47, b, (fx, t, i) => { const q = run(true, i); fan(fx, t, q, i % 2 ? C.white : C.sky, { n: 5, tk: TK.SILVER }); if (i % 4 === 2) leaves(fx, t, 7 - q, C.aqua, { n: 4, sides: ALL }); if (i % 8 === 0) high(fx, t, 'chrys', [C.white, C.sky], { n: 3, r: 38 }) })
    S.beat(48, 97, b, (fx, t, i) => { for (let q = 0; q < 8; q++) if (q % 2 === i % 2) fan(fx, t, q, pick(rainbow, q), { n: 5, spread: 56, sides: i % 4 < 2 ? NS : EW }); if (i % 8 === 4) for (let q = 0; q < 7; q++) wall(fx, t + q * 0.07, q, rainbow[q], { n: 7, tilt: 20 }) })
    S.beat(52, 97, b / 4, (fx, t, i) => { shells(fx, t, i % 2 ? 'pistil' : 'peony', rainbow, { n: 6 }); if (i % 2) high(fx, t, 'peony', rainbow, { n: 5, r: 34, w: 1.4 }) })
    S.beat(98, 145, b, (fx, t, i) => { const q = run(i % 16 < 8, i); cross(fx, t, q, C.blue, { col2: C.aqua, tc: 0.7 }); cross(fx, t, (q + 4) % 8, C.green, { col2: C.white, tc: 0.7 }); if (i % 4 === 0) { crown(fx, t, [C.blue, C.white], 24); mines(fx, t, q, C.aqua) } })
    S.beat(104, 145, b / 4, (fx, t, i) => shells(fx, t, i % 2 ? 'strobe' : 'crossette', [C.white, C.blue, C.aqua], { n: 5 }))
    ;[149, 158, 180].forEach((a) => S.at(a, (fx, t) => figure(fx, t, 462, dove(), 56, C.white, { life: 3.6 })))
    ;[165, 172, 188].forEach((a) => S.at(a, (fx, t) => { figure(fx, t, 458, smile(), 40, C.yellow, { life: 3.4 }); for (const x of [-68, 68]) figure(fx, t + 0.6, 300, smile(), 20, C.yellow, { x }) }))
    S.beat(147, 195, b / 2, (fx, t, i) => { const q = run(true, i); fan(fx, t, q, i % 2 ? C.sky : C.white, { n: 7, spread: 76, life: 1.5 }); if (i % 4 === 1) shells(fx, t, 'strobe', [C.white], { n: 4 }); if (i % 6 === 3) curtain(fx, t, [q], 2, C.silver, { rate: 100 }) })
    S.beat(196, 245, b, (fx, t, i) => { for (let q = 0; q < 8; q++) if ((q * 3 + i) % 8 < 2) leaves(fx, t, q, C.gold, { n: 5, tk: TK.GOLD, trail: 1.5, life: 2.1, a0: 14, a1: 82 }); if (i % 4 === 0) crown(fx, t, [C.gold, C.amber], 22, { tk: TK.GOLD, trail: 1.6 }) })
    S.beat(198, 245, b / 4, (fx, t, i) => { shells(fx, t, pick(['glitter', 'willow', 'palm'] as const, i), [C.gold, C.amber], { n: 5, r: 28 }); high(fx, t + 0.5, i % 2 ? 'willow' : 'palm', [C.gold], { n: 3, r: 46 }); if (i % 3 === 0) curtain(fx, t, [2, 5], 2, C.gold) })
    const tree = (fx: FX, t: number, c: RGB) => { for (let i = 0; i < 9; i++) fx.cometAt(t + i * 0.05, [0, SPY, 0], [0.05 * (i - 4) * 0.4, 1, 0.03 * (i % 3 - 1)], { v: 78, col: C.gold, tk: TK.GOLD, trail: 1.9, life: 1.5 }); for (let i = 0; i < 22; i++) { const a = (i / 22) * 6.283, e = 0.45 + (i % 3) * 0.4; fx.cometAt(t + 1.25 + (i % 3) * 0.12, [0, SPY + 62 + (i % 3) * 14, 0], [Math.cos(a) * e, 1, Math.sin(a) * e], { v: 46, col: c, trail: 1, life: 1.25, end: { kind: 'leaves', r: 16, n: 46, col: c, col2: C.gold, quiet: i % 4 > 0 } }) } }
    ;[247, 256, 266].forEach((a, i) => S.at(a, (fx, t) => tree(fx, t, pick([C.green, C.lime, C.mint], i))))
    S.beat(248, 276, b / 2, (fx, t, i) => { const q = run(true, i); leaves(fx, t, q, pick([C.green, C.lime, C.gold], i), { n: 5, a0: 18, a1: 80, sides: ALL }); if (i % 2) shells(fx, t, 'peony', [C.green, C.gold, C.mint], { n: 4 }) })
    barrage(S, 276, 291, b, [C.green, C.gold, C.aqua, C.red, C.white]); goldEnd(S, 292)
  },
}
const SPY = 508

const J: [RGB, RGB][] = [[C.pPink, C.pBlue], [C.pLemon, C.violet], [C.pMint, C.magenta], [C.pLilac, C.orange], [C.aqua, C.pPink], [C.lime, C.red]]
const s2024: Show = {
  id: '2024', tab: '2024', title: '彩色世界 COLORFUL WORLD', sub: '首度採用日本百年彩色煙火，不設 T‑Pad，純以煙火決勝負', date: '2023.12.31 → 2024.01.01', dur: 300, tail: 30, shots: '約 16,000 發', bpm: 108,
  wx: { dir: 66, w10: 5.06, w100: 8.55, rain: 0, cloud: 0.8, temp: 16.5, text: '東北東風 5.1 m/s・16.5°C・多雲' }, smoke: 1.1,
  chapters: [{ t: 0, name: '八節齊放', note: '依 101 的八節結構分層綻放', mood: 3 }, { t: 58, name: '日本彩色煙火', note: '同一瞬間整齊變色的「彩變」星體', mood: 2 }, { t: 122, name: '展翅與愛心', note: '高樓動態展翅、高空愛心', mood: 1 }, { t: 184, name: '360° 輪狀', note: '立體特效輪狀煙火', mood: 0 }, { t: 240, name: '彩色世界', note: '終段齊放', mood: 3 }],
  known: '300 秒、約 1.6 萬發、台日煙火並用、無 T‑Pad、以八節分層、展翅／愛心／輪狀煙火；結束後外牆顯示「2024 新年快樂 HAPPY NEW YEAR」。', guess: '官方未公布分段名稱，本作五段為依特色自擬；逐拍編排亦為推定。', sources: [SRC.wiki, 'https://fashion.ettoday.net/news/2641559', 'https://supertaste.tvbs.com.tw/travel/346669', SRC.era],
  ledFaces: [1, 0, 0, 0],
  led: (g, t) => { wipe(g); if (t < 301) return; const p = Math.floor((t - 301) / 7) % 3; if (p === 0) { vtext(g, '2024新年快樂', ['#ffd54a', '#ffd54a', '#ffd54a', '#ffd54a', '#ff5a5a'], 74) } else if (p === 1) { ['HAPPY', 'NEW', 'YEAR'].forEach((w, i) => { g.save(); g.translate(48, 112 + i * 224); g.rotate(Math.PI / 2); g.scale(w === 'HAPPY' ? 0.72 : 1, 1); g.font = '900 86px "Arial Black",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = YEARC[i]; g.fillText(w, 0, 4); g.restore() }) } else vtext(g, '活力台灣世代永續', ['#7dff8a', '#fff'], 74) },
  light: (t, tw) => { if (t < 0) return preBlack(t, tw, [1, 0.8, 0.6]); if (t > 300) return glowAll(tw, (m) => hue(m / 9 + t * 0.05, 0.8), 0.4 * sstep(300, 303, t)); glowAll(tw, (m) => hue(m / 8 + t * 0.09, 0.75), 0.12 + 0.22 * beatP(t, 108)) },
  score: (S) => {
    S.keep = [0.72, 0.2, 0.42, 0.2]; const b = 108
    S.at(0, (fx, t) => { for (let q = 0; q < 8; q++) fan(fx, t + q * 0.05, q, pick(rainbow, q), { n: 9, spread: 72 }); crown(fx, t + 0.4, rainbow, 28); high(fx, t + 0.4, 'pastel', [C.pPink, C.pBlue, C.pLemon], { n: 5, r: 44, w: 1.5 }) })
    S.beat(3, 30, b, (fx, t, i) => { const q = run(true, i); wall(fx, t, q, pick(rainbow, q), { n: 7, tilt: 24 }); leaves(fx, t, q, pick(rainbow, q + 3), { n: 4, sides: ALL }) })
    S.beat(30, 57, b, (fx, t, i) => { for (let q = 0; q < 8; q++) if (q % 4 === i % 4) { fan(fx, t, q, pick(rainbow, q + (i >> 3)), { n: 7 }); } if (i % 8 === 7) { crown(fx, t, rainbow, 24); for (let q = 0; q < 8; q++) mines(fx, t, q, pick(rainbow, q)) } })
    S.beat(8, 57, b / 4, (fx, t, i) => shells(fx, t, i % 2 ? 'peony' : 'crossette', rainbow, { n: 5 }))
    // saihen: precise pastel colour changes
    S.beat(58, 121, b / 2, (fx, t, i) => { const [c, d] = pick(J, i >> 1); for (let k = 0; k < 4; k++) { const q = (i + k * 2) % 8, s = pick([0, 1, 2, 3] as Side[], k + (i % 2)); fx.lift(t + k * 0.05, q, s, (k % 2 ? 1 : -1) * 0.8, 0.95, { kind: 'pastel', col: c, col2: d, r: 27, tilt: 52, yaw: (k % 2 ? 1 : -1) * 74, v: 66, life: 1.7 }) } if (i % 2) fan(fx, t, i % 8, c, { n: 7, col2: d, tc: 0.85, trail: 0.5 }) })
    S.beat(60, 121, b / 6, (fx, t, i) => { const [c, d] = pick(J, i); high(fx, t, 'pastel', [c], { n: 3 + (i % 2) * 2, r: 44, col2: d, w: 1.5, life: 1.9 }) })
    S.beat(84, 121, b, (fx, t, i) => { const [c, d] = pick(J, i >> 2); leaves(fx, t, run(i % 16 > 7, i), c, { n: 4, col2: d, tc: 0.8, sides: ALL }) })
    // wings + hearts
    ;[123, 131, 150, 166].forEach((a, i) => S.at(a, (fx, t) => fx.wings(t, CROWN_Y, { cols: pick([[C.pPink, C.white], [C.gold, C.white], [C.aqua, C.pLilac], [C.gold]], i), sides: i % 2 ? ALL : [0, 2] })))
    ;[139, 145, 158, 175].forEach((a, i) => S.at(a, (fx, t) => { figure(fx, t, 455, heart(90), 46, i % 2 ? C.pPink : C.red, { life: 3.2 }); for (const x of [-60, 60]) figure(fx, t + 0.5, 320, heart(54), 22, C.magenta, { x }) }))
    S.beat(126, 183, b / 2, (fx, t, i) => { const q = run(true, i); fan(fx, t, q, pick([C.pPink, C.white, C.pLilac], i), { n: 9, spread: 78 }); if (i % 4 === 1) shells(fx, t, 'gyp', [C.white, C.pPink], { n: 5 }); if (i % 8 === 5) curtain(fx, t, [2, 5], 2, C.silver, { rate: 110 }) })
    // wheels
    ;[185, 194, 204, 216, 228].forEach((a, i) => S.at(a, (fx, t) => { for (let q = i % 2; q < 8; q += 2) fx.wheel(t + q * 0.1, TIER_Y[q], HALF + 2, 7.5, q % 4 < 2 ? 0.45 : -0.45, 8, [pick(rainbow, q), pick(rainbow, q + 3)], { rate: 22 }); fx.wheel(t, CROWN_Y + 6, 17, 7.5, 0.6, 9, [C.gold, C.white, C.aqua], { up: 0.5, v: 58 }) }))
    S.beat(186, 239, b / 2, (fx, t, i) => { const q = run(i % 16 < 8, i); cross(fx, t, q, pick(rainbow, i)); if (i % 3 === 0) shells(fx, t, pick(['saturn', 'ring', 'pistil'] as const, i), rainbow, { n: 5 }); if (i % 6 === 3) high(fx, t, 'saturn', rainbow, { n: 3, r: 40 }) })
    // all together
    S.beat(240, 268, b, (fx, t, i) => { const [c, d] = pick(J, i >> 2); for (let q = 0; q < 8; q++) if ((q + i) % 3 === 0) fan(fx, t, q, i % 2 ? c : d, { n: 7, col2: i % 2 ? d : c, tc: 0.8 }); if (i % 4 === 0) crown(fx, t, [c, d, C.white], 24) })
    S.beat(242, 268, b / 4, (fx, t, i) => { const [c, d] = pick(J, i); shells(fx, t, 'pastel', [c], { n: 7, r: 27, col2: d }); high(fx, t + 0.4, 'pastel', [d, c], { n: 5, r: 44, w: 1.6 }) })
    barrage(S, 268, 291, b, [...rainbow, C.pPink, C.white]); goldEnd(S, 292)
  },
}

const TT: RGB[] = [C.blue, C.white, C.red]
const s2025: Show = {
  id: '2025', tab: '2025', title: 'Team Taiwan Champion', sub: '致敬世界棒球 12 強奪冠，煙火、光雕與雷射同台', date: '2024.12.31 → 2025.01.01', dur: 360, tail: 26, shots: '發數未公布', bpm: 126,
  wx: { dir: 77, w10: 2.14, w100: 5.29, rain: 0, cloud: 0.55, temp: 14.4, text: '東北東風 2.1 m/s・14.4°C・雲量漸開' }, smoke: 1.1,
  chapters: [{ t: 0, name: '第一章｜榮耀時刻', note: '配樂〈We Are The Champions〉', mood: 3 }, { t: 62, name: '第二章｜熱血拚搏', note: '世界 12 強主題曲', mood: 0 }, { t: 122, name: '第三章｜非凡之路', note: '全力以赴，向著未來', mood: 1 }, { t: 180, name: '第四章｜勇敢飛翔', note: '配樂〈再出發〉', mood: 2 }, { t: 240, name: '第五章｜台灣尚勇', note: '中華隊應援曲', mood: 0 }, { t: 298, name: '第六章｜最好的一天', note: '壓軸，隨旋律層層綻放', mood: 3 }],
  known: '6 分鐘、六章與各章選曲、雷射光束與光雕；另有 6,000 發懸浮煙火於施放前三天取消。', guess: '官方未公布章節標題與花色，標題與配色為依報導自擬。原曲有版權，本作以原創配樂代替。', sources: ['https://www.cna.com.tw/news/ahel/202501010002.aspx', 'https://city.gvm.com.tw/article/118264', SRC.era],
  ledFaces: [1, 0, 0, 0],
  led: (g, t) => {
    if (t < 0) return count(g, t, '#fff'); wipe(g)
    if (t < 10) return vtext(g, 'CHAMPION', ['#fff', '#ffd24a'], 82, 0, '"Arial Black",sans-serif')
    if (t < 62) { t % 16 < 8 ? vtext(g, 'TAIWAN', ['#fff', '#3a7bff', '#ff3b30'], 84, 84, '"Arial Black",sans-serif') : rise(g, t, '#ffd24a', 1.2) }
    else if (t < 122) { // a pitched ball travelling down the façade
      for (let k = 0; k < 3; k++) { const y = ((t * 210 + k * 224) % 760) - 40; g.fillStyle = '#fff'; g.beginPath(); g.arc(48, y, 36, 0, 7); g.fill(); g.strokeStyle = '#e02020'; g.lineWidth = 4; for (const s of [-1, 1]) { g.beginPath(); g.arc(48 + s * 46, y, 30, s > 0 ? 2.2 : -0.9, s > 0 ? 4.1 : 0.95); g.stroke() } } }
    else if (t < 180) waves(g, t, '#0f3fbf', '#ffffff'); else if (t < 240) stripes(g, t, 190, 40); else if (t < 298) t % 8 < 4 ? vtext(g, '台灣尚勇', ['#fff', '#ff3b30'], 88, 30, TC, 168) : ring(g, t, '#ff3b30'); else if (t < 352) stripes(g, t, 0, 120); else vtext(g, '2025新年快樂', ['#ffd24a', '#fff'], 74)
  },
  light: (t, tw) => { if (t < 0) return preBlack(t, tw, [0.3, 0.5, 1]); if (t > 360) return glowAll(tw, (m) => pick(TT, m), 0.5 * sstep(360, 364, t)); chase(tw, t, t < 62 ? [C.gold, C.white] : t < 122 ? TT : t < 180 ? [C.blue, C.aqua] : t < 240 ? [C.green, C.lemon] : t < 298 ? [C.red, C.white] : rainbow, 2.4, 0.34) },
  lasers: (t, L) => { if (t < 0 || t > 360) return; const k = 0.7 + 0.6 * beatP(t, 126); fanBeams(L, t, t < 180 ? C.blue : t < 240 ? C.green : C.red, t < 62 ? C.gold : C.white, k, 1.4); if ((t > 62 && t < 122) || (t > 240 && t < 298)) sideBeams(L, t, t < 122 ? C.aqua : C.red, 0.9) },
  score: (S) => {
    const b = 126
    S.at(0, (fx, t) => { for (let q = 0; q < 8; q++) { fan(fx, t, q, pick(rainbow, q), { n: 9, spread: 74 }); mines(fx, t + 0.4, q, C.gold, { tk: TK.GOLD }) } crown(fx, t, [C.gold, C.white], 30); high(fx, t, 'chrys', TT, { n: 5, r: 46, w: 1.6 }) })
    S.beat(3, 30, b / 2, (fx, t, i) => { for (let q = 0; q < 8; q++) if (q % 2 === i % 2) leaves(fx, t + q * 0.03, q, i % 4 < 2 ? C.gold : C.white, { n: 5, a0: 16, a1: 80, tk: TK.GOLD, trail: 1.4, life: 2, sides: i % 4 === 3 ? ALL : NS }); if (i % 4 === 0) high(fx, t, 'willow', [C.gold], { n: 3, r: 48 }) })
    S.beat(30, 61, b, (fx, t, i) => { const q = run(true, i); fan(fx, t, q, pick(rainbow, i), { n: 7 }); fan(fx, t, 7 - q, C.gold, { n: 5, tk: TK.GOLD, spread: 40 }); if (i % 8 === 0) shells(fx, t, 'chrys', rainbow, { n: 7 }); if (i % 16 === 8) crown(fx, t, rainbow, 26) })
    // pitch & hit: fast diagonal chases answered by a big break
    S.beat(62, 121, b / 8, (fx, t, i) => { for (let q = 0; q < 8; q++) { cross(fx, t + q * 0.09, i % 2 ? q : 7 - q, pick(TT, q), { v: 88, life: 1.4 }) } for (let q = 0; q < 8; q++) fan(fx, t + 1.4, q, pick(TT, q + i), { n: 7, spread: 68 }); high(fx, t + 0.9, 'crackle', TT, { n: 5, r: 40, w: 1.6 }); shells(fx, t + 2.2, 'crackle', TT, { n: 6 }) })
    S.beat(64, 121, b, (fx, t, i) => { if (i % 2) mines(fx, t, (i * 3) % 8, i % 4 === 1 ? C.white : C.blue, { type: T.TWINKLE }) })
    S.beat(122, 179, b / 2, (fx, t, i) => { const q = run(i % 32 < 16, i); fan(fx, t, q, C.blue, { n: 9, spread: 76, col2: C.white, tc: 0.8 }); leaves(fx, t, (q + 4) % 8, C.aqua, { n: 5, sides: ALL }); if (i % 4 === 2) shells(fx, t, 'pistil', [C.blue, C.white, C.aqua], { n: 6 }); if (i % 8 === 0) high(fx, t, 'saturn', [C.gold, C.blue, C.white], { n: 3, r: 42 }); if (i % 16 === 8) for (const y of [2, 5]) fx.wheel(t, TIER_Y[y], HALF + 2, 5, 0.5, 8, [C.white, C.blue], { rate: 22 }) })
    ;[182, 200, 222].forEach((a, i) => S.at(a, (fx, t) => fx.wings(t, CROWN_Y, { cols: pick([[C.white, C.green], [C.gold, C.white], [C.lemon, C.aqua]], i), sides: ALL })))
    S.beat(181, 239, b / 2, (fx, t, i) => { const q = run(true, i); wall(fx, t, q, pick([C.green, C.lemon, C.white, C.orange], i >> 1), { n: 7, tilt: 26 }); if (i % 3 === 0) shells(fx, t, 'leaves', [C.gold, C.lemon], { n: 5, r: 26, col2: C.green }); if (i % 8 === 4) high(fx, t, 'crossette', [C.green, C.gold, C.white], { n: 3, r: 44 }); if (i % 10 === 7) curtain(fx, t, [3, 6], 2, C.silver) })
    S.beat(240, 297, b, (fx, t, i) => { const k = i % 8; if (k < 3 || k === 4) for (let q = i % 2; q < 8; q += 2) fan(fx, t, q, i % 16 < 8 ? C.red : C.white, { n: 5, spread: 58, v: 80 }); if (k === 6) { crown(fx, t, [C.red, C.white], 26); for (let q = 0; q < 8; q++) mines(fx, t, q, C.red, { col2: C.white, us: [-0.9, 0, 0.9] }) } if (k === 0) shells(fx, t, 'strobe', [C.white, C.red], { n: 5 }) })
    S.beat(242, 297, b / 8, (fx, t, i) => high(fx, t, i % 2 ? 'chrys' : 'peony', [C.red, C.white, C.gold], { n: 5, r: 42, w: 1.5 }))
    S.beat(298, 328, b / 2, (fx, t, i) => { for (let q = 0; q < 8; q++) if ((q + i) % 4 === 0) { fan(fx, t, q, pick(rainbow, i), { n: 9, spread: 78 }); leaves(fx, t + 0.24, (q + 2) % 8, pick(rainbow, i + 3), { n: 4, sides: ALL }) } if (i % 4 === 0) { shells(fx, t, 'peony', rainbow, { n: 8 }); high(fx, t, 'chrys', rainbow, { n: 5, r: 42, w: 1.5 }) } })
    barrage(S, 328, 351, b, rainbow); goldEnd(S, 352)
  },
}

const s2026: Show = {
  id: '2026', tab: '2026', title: '我們的世代 Gen. TAIWAN', sub: '首度採用義大利低煙煙火，在細雨中綻放六分鐘', date: '2025.12.31 → 2026.01.01', dur: 360, tail: 26, shots: '上萬發', bpm: 120,
  wx: { dir: 40, w10: 3.11, w100: 6.11, rain: 0.6, cloud: 1, temp: 16.6, text: '東北風 3.1 m/s・16.6°C・細雨' }, smoke: 0.5,
  chapters: [{ t: 0, name: '大航海時代', note: '〈勇者・啟程〉｜微笑與愛心造型', mood: 1 }, { t: 72, name: '民主時代', note: '〈未完的吶喊〉｜俐落線條、連續綻放', mood: 0 }, { t: 144, name: '第一天', note: '五月天〈第一天〉｜點狀閃耀交錯', mood: 3 }, { t: 214, name: '科技之島', note: '〈T‑Island〉｜變色、噴發線條與光束', mood: 0 }, { t: 286, name: '多元的土地', note: '〈聲織福爾摩沙〉｜星環層層，金色收尾', mood: 2 }],
  known: '360 秒、五大章節與配樂、微笑與愛心、俐落線條、點狀閃耀、變色與噴發式線條加光束、星環煙火、金色收尾、義大利低煙煙火、當晚細雨。', guess: '各章起訖秒數與逐拍編排。原曲有版權，本作以原創配樂代替。', sources: ['https://www.cna.com.tw/news/ahel/202601010002.aspx', 'https://news.tvbs.com.tw/life/3088076', SRC.era],
  ledFaces: [1, 0, 0, 0],
  led: (g, t) => { if (t < 0) return count(g, t); wipe(g); if (t < 8) vtext(g, '2026新年快樂', ['#fff', '#35c8ff'], 74); else if (t < 72) waves(g, t, '#0b57d0', '#1ec8c8'); else if (t < 144) t % 4 < 2 ? rise(g, t, '#ff3b30', 1.6) : vtext(g, '自由民主', ['#fff', '#ff3b30'], 88, 30, TC, 168); else if (t < 214) stripes(g, t, 200, 70); else if (t < 286) { g.fillStyle = '#00ffa8'; for (let i = 0; i < 90; i++) { const x = (i * 37) % 96, y = (i * 113 + t * (90 + (i % 5) * 50)) % 672; g.globalAlpha = 0.4 + (i % 3) * 0.3; g.fillRect(x - (x % 12), y, 5, 20 + (i % 4) * 14) } g.globalAlpha = 1 } else if (t < 350) ring(g, t, pick(['#ffd24a', '#ff6a3d', '#3ddc84'], Math.floor(t / 6))); else vtext(g, 'TAIWAN', ['#ffd24a'], 84, 84, '"Arial Black",sans-serif') },
  light: (t, tw) => { if (t < 0) return preBlack(t, tw, [0.5, 0.8, 1]); if (t > 360) return glowAll(tw, () => [1, 0.6, 0.22], 0.55 * sstep(360, 364, t)); chase(tw, t, t < 72 ? [C.aqua, C.blue, C.white] : t < 144 ? [C.red, C.white] : t < 214 ? rainbow : t < 286 ? [C.mint, C.violet, C.aqua] : [C.gold, C.orange, C.green], 2, 0.34) },
  lasers: (t, L) => { if (t > 214 && t < 286) { fanBeams(L, t, C.mint, C.violet, 1.1, 1.6); sideBeams(L, t, C.aqua, 1) } else if (t > 0 && t < 360) fanBeams(L, t, C.white, C.sky, 0.3, 0.6) },
  score: (S) => {
    const b = 120
    S.at(0, (fx, t) => { for (let q = 0; q < 8; q++) fan(fx, t + q * 0.06, q, pick([C.aqua, C.white, C.yellow, C.pink], q), { n: 9, spread: 74 }); crown(fx, t + 0.4, rainbow, 28); high(fx, t + 0.5, 'peony', rainbow, { n: 5, r: 44, w: 1.6 }) })
    ;[8, 24, 44, 60].forEach((a) => S.at(a, (fx, t) => figure(fx, t, 458, smile(), 42, C.yellow, { life: 3.4 })))
    ;[16, 34, 52, 66].forEach((a) => S.at(a, (fx, t) => { figure(fx, t, 456, heart(90), 44, C.red, { life: 3.2 }); for (const x of [-62, 62]) figure(fx, t + 0.5, 320, heart(54), 22, C.pink, { x }) }))
    S.beat(3, 71, b / 2, (fx, t, i) => { const q = run(true, i); fan(fx, t, q, pick([C.aqua, C.yellow, C.pink, C.lime, C.orange], i), { n: 9, spread: 74 }); leaves(fx, t + 0.25, (q + 4) % 8, pick(rainbow, i), { n: 4, sides: ALL }); if (i % 4 === 2) shells(fx, t, 'peony', rainbow, { n: 6 }) })
    // rock: crisp vertical/diagonal lines, short trails
    S.beat(72, 143, b * 2, (fx, t, i) => { const bar = (i >> 5) % 3, k = i % 16; if (bar === 0) { if (k % 4 !== 3) wall(fx, t, (k >> 1) % 8, i % 32 < 16 ? C.white : C.red, { n: 8, tilt: 10, v: 88, life: 1.05, trail: 0.42, sides: NS }) } else if (bar === 1) { if (k % 2 === 0) { const q = 7 - ((k >> 1) % 8); for (const u of [-0.95, 0.95]) for (const s of NS) for (const a of [38, 58]) fx.comet(t, q, s, u, { tilt: a, yaw: Math.sign(u) * 88, v: 92, life: 1, trail: 0.4, col: a < 50 ? C.white : C.red, i: 18 }) } } else if (k % 4 === 0) for (let q = 0; q < 8; q++) cross(fx, t, q, pick([C.red, C.white, C.blue], k >> 2), { v: 86, life: 1.1, trail: 0.4, sides: k % 8 ? EW : NS }) })
    S.beat(80, 143, b / 8, (fx, t, i) => { crown(fx, t, [C.red, C.white], 26, { trail: 0.5 }); high(fx, t + 0.3, i % 2 ? 'ring' : 'crossette', [C.red, C.white, C.blue], { n: 5, r: 36, w: 1.6 }); for (let q = 0; q < 8; q++) mines(fx, t + 2, q, C.white, { us: [-0.9, 0, 0.9] }) })
    // first day: points of light
    S.beat(144, 213, b / 2, (fx, t, i) => { shells(fx, t, 'strobe', [C.white, C.aqua, C.yellow], { n: 4, r: 30 }); const q = run(i % 16 < 8, i); mines(fx, t, q, pick([C.yellow, C.pink, C.aqua], i), { type: T.TWINKLE, n: 36, v: 64, trail: 0.1, us: [-0.9, 0, 0.9] }); if (i % 2) fan(fx, t, 7 - q, pick(rainbow, i), { n: 7, spread: 60 }) })
    S.beat(148, 213, b / 8, (fx, t, i) => high(fx, t, i % 2 ? 'strobe' : 'gyp', [C.white, C.pink, C.aqua], { n: 5, r: 44, w: 1.6 }))
    // tech island: colour-changing jets
    S.beat(214, 285, b, (fx, t, i) => { const q = run(i % 32 < 16, i), a = pick([C.mint, C.violet, C.aqua, C.magenta], i >> 3), d = pick([C.violet, C.aqua, C.magenta, C.lime], i >> 3); wall(fx, t, q, a, { n: 7, tilt: 14, col2: d, tc: 0.7, v: 86, trail: 0.55 }); leaves(fx, t, (q + 4) % 8, d, { n: 4, col2: a, tc: 0.7, trail: 0.55, sides: ALL }) })
    S.beat(218, 285, b / 8, (fx, t, i) => { const [c, d] = pick(J, i); high(fx, t, 'pastel', [c], { n: 5, r: 40, col2: d, w: 1.6 }); shells(fx, t + 1, 'pastel', [d], { n: 6, col2: c, r: 26 }); if (i % 2) for (const y of [1, 4, 7]) fx.wheel(t, TIER_Y[y], HALF + 2, 3.6, y % 2 ? 0.6 : -0.6, 8, [C.mint, C.violet], { rate: 22 }) })
    // land of many: star rings → gold
    S.beat(286, 334, b / 4, (fx, t, i) => { high(fx, t, 'starring', [pick([C.gold, C.aqua, C.pink, C.lime], i)], { n: 3, r: 46, col2: C.white, w: 1.5 }); shells(fx, t + 0.8, 'starring', [C.gold, C.orange, C.green], { n: 6, r: 27, col2: C.white }); fan(fx, t, i % 8, pick([C.green, C.orange, C.red, C.gold], i), { n: 9, spread: 78 }); fan(fx, t + 0.5, (i + 4) % 8, C.gold, { n: 7, tk: TK.GOLD }) })
    S.beat(288, 334, b, (fx, t, i) => { leaves(fx, t, run(true, i), pick([C.gold, C.green, C.orange, C.aqua], i >> 2), { n: 4 }) })
    barrage(S, 334, 351, b, [C.gold, C.amber, C.orange, C.white]); goldEnd(S, 351.5)
  },
}

/* ---------------------------------------------------------------- CLAUDE SPECIAL */
const CL: RGB[] = [C.claude, C.peach, C.white, C.gold]
const FINALE = 168
const special: Show = {
  id: 'claude', tab: 'Claude', title: 'Claude 特別版', sub: '不受現實安全距離限制的想像演出', date: '不存在的那一夜', dur: 214, tail: 22, shots: '自由創作', bpm: 116,
  wx: { dir: 60, w10: 2.6, w100: 4.6, rain: 0, cloud: 0.34, temp: 18, text: '東北東風 2.6 m/s・18°C・晴時多雲' }, smoke: 0.62,
  chapters: [{ t: 0, name: 'Ⅰ 提示', note: '第一道光從塔底升起', mood: 2 }, { t: 34, name: 'Ⅱ 思考', note: '螺旋、星環與蝴蝶', mood: 1 }, { t: 82, name: 'Ⅲ 湧現', note: '全天空彩變大玉', mood: 3 }, { t: 128, name: 'Ⅳ 星芒', note: 'Claude 星芒與千輪錦冠', mood: 0 }, { t: FINALE - 4, name: 'Ⅴ 你好，Clawd', note: '立體吉祥物煙火，可以繞著牠走一圈', mood: 3 }],
  known: '本場為原創，沒有對應的真實演出。', guess: '全部。', sources: [], ledFaces: [1, 1, 1, 1],
  led: (g, t) => { wipe(g); if (t < 0) return count(g, t, '#ff9d7a'); if (t < 34) rise(g, t, '#e8764f', 0.7); else if (t < 82) ring(g, t, '#ffb38f'); else if (t < 128) stripes(g, t, 0, 90); else if (t < FINALE - 4) rise(g, t, '#ffd0a8', 1.5); else if (t < FINALE + 30) { for (let k = 0; k < 8; k++) drawClawd(g, 48, 76 + k * 84, 5.4, t + k * 0.26, pick(['#e8764f', '#ff9466'], k)) } else vtext(g, 'CLAUDE', ['#ff8a5c', '#fff'], 86, 84, '"Arial Black",sans-serif') },
  light: (t, tw) => { if (t < 0) return preBlack(t, tw, [1, 0.35, 0.18]); if (t > FINALE - 4) return glowAll(tw, () => C.claude, 0.55 + 0.25 * beatP(t, 58)); chase(tw, t, t < 34 ? CL : t < 82 ? [C.violet, C.aqua, C.peach] : t < 128 ? rainbow : CL, 1.8, 0.4) },
  lasers: (t, L) => { if (t < 8) return; const k = t > FINALE - 4 ? 0.35 : 0.8; fanBeams(L, t, t > 82 && t < 128 ? hue(t * 0.1) : C.claude, C.white, k, 1); if (t > 34 && t < 164) sideBeams(L, t, t < 82 ? C.violet : C.peach, 0.7) },
  score: (S) => {
    const b = 116
    // I. a single spark climbs the tower
    for (let i = 0; i < 48; i++) S.at(i * 0.16, (fx, t) => { const a = i * 0.42, y = 20 + i * 10; fx.cometAt(t, [Math.cos(a) * 34, y, Math.sin(a) * 34], [-Math.sin(a) * 0.4, 1, Math.cos(a) * 0.4], { v: 40, col: C.claude, tk: TK.GOLD, trail: 1.6, life: 1.4, size: 1 }) })
    S.at(7.9, (fx, t) => { for (let i = 0; i < 12; i++) fx.cometAt(t + i * 0.02, [0, 509, 0], [Math.sin(i) * 0.12, 1, Math.cos(i) * 0.12], { v: 100, col: C.white, tk: TK.GOLD, trail: 2, life: 1.2 }); fx.shell(t + 1.2, [0, 610, 0], { kind: 'kamuro', r: 105, n: 420, col: C.gold }) })
    S.beat(12, 33, b / 2, (fx, t, i) => { const q = run(true, i); fan(fx, t, q, pick(CL, i), { n: 11, spread: 80, tk: TK.GOLD, trail: 1.5, life: 2 }); if (i % 4 === 3) high(fx, t, 'willow', [C.gold], { n: 5, r: 54, w: 1.8 }) })
    // II. double helix + butterflies
    S.beat(34, 81, b * 2, (fx, t, i) => { const a = i * 0.36, y = 110 + ((i * 9) % 290); for (const s of [0, Math.PI]) fx.cometAt(t, [Math.cos(a + s) * 30, y, Math.sin(a + s) * 30], [Math.cos(a + s) * 0.9, 0.75, Math.sin(a + s) * 0.9], { v: 72, col: s ? C.violet : C.aqua, col2: C.white, tc: 1, life: 1.7, trail: 1 }) })
    ;[38, 50, 62, 74].forEach((a, i) => S.at(a, (fx, t) => { for (let k = -1; k <= 1; k++) figure(fx, t + Math.abs(k) * 0.35, 520 + (k ? -40 : 40), butterfly(pick([C.violet, C.aqua, C.pink, C.lime], i + k + 1), C.white), k ? 46 : 66, C.violet, { x: k * 135, face: true, life: 3.6, trail: 0.2 }) }))
    ;[44, 56, 68].forEach((a) => S.at(a, (fx, t) => { for (const q of [1, 3, 5, 7]) fx.wheel(t + q * 0.1, TIER_Y[q], HALF + 2, 6, q % 4 === 1 ? 0.5 : -0.5, 10, [C.violet, C.aqua, C.peach]); high(fx, t, 'starring', [C.aqua, C.violet, C.gold], { n: 5, r: 58, w: 1.9, col2: C.white }) }))
    // III. giant pastel shells right across the sky
    S.beat(82, 127, b / 3, (fx, t, i) => { const a = (i % 5) - 2, [c, d] = pick(J, i); fx.shell(t + 0.2, [a * 120, 560 + ((i * 53) % 90), ((i * 37) % 120) - 60], { kind: 'pastel', col: c, col2: d, r: 92, n: 300, life: 2.3, i: 13 }) })
    S.beat(82, 127, b, (fx, t, i) => { for (let q = 0; q < 8; q++) if ((q + i) % 4 === 0) fan(fx, t, q, pick(rainbow, q + i), { n: 9, spread: 76, col2: C.white, tc: 1 }); if (i % 4 === 2) { crown(fx, t, rainbow, 28); shells(fx, t, 'crossette', rainbow, { n: 6 }) } })
    S.beat(96, 127, b / 8, (fx, t) => { fx.wings(t, CROWN_Y, { cols: [C.pink, C.aqua, C.white], sides: ALL, v: 112 }) })
    // IV. Claude spark
    ;[129, 136, 143].forEach((a, i) => S.at(a, (fx, t) => { figure(fx, t, 585, spark(i % 2 ? C.white : C.claude), 95 + i * 8, C.claude, { face: true, life: 3.6, trail: 0.25 }); for (const x of [-150, 150]) figure(fx, t + 0.8, 500, spark(C.peach), 48, C.peach, { x, life: 3 }) }))
    S.beat(130, 150, b / 2, (fx, t, i) => { for (let q = i % 2; q < 8; q += 2) leaves(fx, t, q, pick(CL, i + q), { n: 5, a0: 14, a1: 84, tk: TK.GOLD, trail: 1.6, life: 2.1, sides: ALL }); if (i % 4 === 0) shells(fx, t, 'palm', [C.gold, C.claude], { n: 5, r: 34 }) })
    barrage(S, 150, 161, b, [...CL, C.red, C.white])
    S.at(160.6, (fx, t) => { for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; fx.shell(t + i * 0.12, [Math.cos(a) * 150, 540 + (i % 3) * 40, Math.sin(a) * 110], { kind: 'kamuro', r: 95, n: 260, col: C.gold, smoke: 0.12 }) } curtain(fx, t, [1, 3, 5, 7], 3, C.gold, { rate: 220 }) })
    // V. Clawd
    S.at(FINALE - 2.4, (fx, t) => { for (let i = 0; i < 7; i++) { const x = (i - 3) * 7; fx.cometAt(t + Math.abs(i - 3) * 0.05, [x, 400 + (i === 3 ? 108 : 0), 0], [-x * 0.004, 1, 0], { v: 98, k: 0.42, col: C.claude, tk: TK.GOLD, trail: 1.7, life: 2.3, size: 1.2 }) } })
    S.at(FINALE, (fx, t) => { const p: V3 = [0, CLAWD.pos.value.y, 0]; fx.glow(t, p, C.claude, 900000, 1.6); fx.glow(t, p, C.white, 900000, 0.12, 0.005); fx.snd('bigboom', t, p, 2.6); for (let i = 0; i < 26; i++) fx.glow(t + 1 + i, [0, p[1] - 90, 0], C.claude, 60000, 1.1, 0.5); fx.shots += 1 })
    // Clawd's friends: little ones pop around it, tower keeps a gentle pulse
    S.beat(FINALE + 5, FINALE + 24, b / 4, (fx, t, i) => { const s = i % 2 ? 1 : -1, x = s * (175 + (i % 3) * 32), y = 470 + (i % 4) * 34; figure(fx, t, y, i % 3 === 2 ? heart(60) : i % 3 ? star5(C.gold) : spark(C.peach), 26, C.pink, { x, face: true, life: 2.6 }); fan(fx, t, i % 8, pick(CL, i), { n: 7, spread: 80, life: 1.4 }); fan(fx, t, 7 - (i % 8), pick(CL, i + 2), { n: 7, spread: 80, life: 1.4 }) })
    S.at(FINALE + 19, (fx, t) => { const p = textPattern('Hello!', C.white); for (const s of ALL) { const yaw = CLAWD.yaw.value + Math.PI + (s * Math.PI) / 2; if (s === 0) fx.pattern(t, [0, CLAWD.pos.value.y + 190, 0], p, { r: 120, yaw, life: 4.8, col: C.white, i: 7, trail: 0 }) } })
    S.at(FINALE + 26, (fx, t) => { for (let q = 0; q < 8; q++) { fan(fx, t + q * 0.05, q, C.gold, { n: 11, spread: 82, tk: TK.GOLD, trail: 2.6, life: 2.7, v: 92 }); fan(fx, t + 1.4 + q * 0.05, q, C.claude, { n: 9, spread: 70, tk: TK.GOLD, trail: 2.2, life: 2.4 }) } for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; fx.shell(t + 0.8 + i * 0.16, [Math.cos(a) * 190, 480 + (i % 4) * 44, Math.sin(a) * 130], { kind: 'kamuro', r: 90, n: 240, col: C.gold, smoke: 0.14 }) } })
    S.at(FINALE + 30, (fx, t) => { for (let i = 0; i < 16; i++) { const a = i * 2.4; fx.shell(t + i * 0.1, [Math.cos(a) * (60 + i * 12), 430 + ((i * 47) % 230), Math.sin(a) * 120], { kind: i % 2 ? 'gyp' : 'crackle', r: 62, n: 170, col: pick(CL, i), smoke: 0.05 }) } crown(fx, t, CL, 34, { tk: TK.GOLD, trail: 2.4, life: 2.6 }) })
    S.at(FINALE + 33.5, (fx, t) => { fx.shell(t, [0, 620, 0], { kind: 'kamuro', r: 150, n: 620, col: C.gold, life: 1.8, i: 13, smoke: 0.15 }); for (let q = 0; q < 8; q++) mines(fx, t, q, C.gold, { us: [-0.9, -0.3, 0.3, 0.9], v: 78, tk: TK.GOLD, trail: 1 }); curtain(fx, t + 0.6, [0, 2, 4, 6], 3.4, C.gold, { rate: 220 }) })
  },
}
export const CLAWD_T = FINALE
export const SHOWS: Show[] = [s2005, s2022, s2023, s2024, s2025, s2026, special]
export const windVec = (dir: number, out: THREE.Vector3) => out.set(-Math.sin((dir * Math.PI) / 180), 0, Math.cos((dir * Math.PI) / 180))
