/** user setting; `auto` picks a level from the hardware and may lower it if the machine cannot keep up */
export type Level = 'high' | 'medium' | 'low'
export type Setting = Level | 'auto'

export interface Tier {
  /** device pixel ratio of the 3D render and of the canvas it is scaled up to */
  dpr: number; canvas: number
  msaa: number
  /** ray-march steps through the smoke */
  steps: number
  /** mirror size relative to CSS pixels */
  mirror: number
  /** redraw the mirror every n-th frame */
  mirrorEvery: number
  /** multiplies the distances at which trees and people switch to simpler models */
  lod: number
  /** spark trails use every n-th segment */
  trail: number
  rain: number
  /** lower bound of the dynamic resolution */
  min: number
}
export const TIERS: Record<Level, Tier> = {
  high: { dpr: 1.75, canvas: 1.75, msaa: 4, steps: 60, mirror: 0.875, mirrorEvery: 1, lod: 1.6, trail: 1, rain: 1, min: 0.6 },
  medium: { dpr: 1.4, canvas: 1.75, msaa: 4, steps: 44, mirror: 0.65, mirrorEvery: 2, lod: 0.5, trail: 2, rain: 1, min: 0.65 },
  low: { dpr: 1, canvas: 1.5, msaa: 2, steps: 30, mirror: 0.45, mirrorEvery: 2, lod: 0.4, trail: 3, rain: 0.6, min: 0.6 },
}
export const LOWER: Record<Level, Level> = { high: 'medium', medium: 'low', low: 'low' }

const KEY = 'firework.quality'
const ok = (v: string | null): v is Setting => v === 'auto' || v === 'high' || v === 'medium' || v === 'low'
/** `?q=` wins over the saved choice */
export function loadSetting(): Setting {
  const q = new URLSearchParams(location.search).get('q'); if (ok(q)) return q
  try { const s = localStorage.getItem(KEY); if (ok(s)) return s } catch { /* storage blocked */ }
  return 'auto'
}
export function saveSetting(s: Setting) { try { localStorage.setItem(KEY, s) } catch { /* storage blocked */ } }

/** level from the GPU's name, or null when the browser hides it (Safari reports only "Apple GPU") */
export function detect(gl: WebGL2RenderingContext): Level | null {
  const x = gl.getExtension('WEBGL_debug_renderer_info'), n = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  const m = /Apple M(\d+)(?: (Pro|Max|Ultra))?/.exec(n)
  if (m) return m[2] === 'Max' || m[2] === 'Ultra' || (m[2] === 'Pro' && Number(m[1]) >= 4) ? 'high' : 'medium'
  if (matchMedia('(pointer: coarse)').matches || /Adreno|Mali|PowerVR|SwiftShader|llvmpipe/i.test(n)) return 'low'
  if (/RTX [2-9]0[6-9]0|RX [6-9][6-9]\d\d/.test(n)) return 'high'
  if (/RTX|GTX|Radeon (RX|Pro)|Arc/.test(n)) return 'medium'
  if (/Intel/.test(n)) return 'low'
  return null
}
/** level from the measured time of one medium-quality frame */
export const fromBenchmark = (ms: number): Level => (ms < 3 ? 'high' : ms < 18 ? 'medium' : 'low')

const LATE = 22 // ms: a 60 Hz frame was missed
/**
 * Keeps the show at 60 fps by moving the internal resolution. It only trusts frames that were really missed: GPU timers
 * overstate the load on tile-based GPUs, and idle GPUs clock down. Changing the scale costs nothing by itself.
 */
export class Governor {
  scale = 1
  /** the lowest resolution was still too slow */
  onOverload: () => void = () => {}
  private burst = 0; private drizzle = 0; private wait = 90; private calm = 0; private hold = 480; private sinceClimb = 1e9; private stuck = 0
  reset() { this.scale = 1; this.burst = this.drizzle = this.calm = this.stuck = 0; this.wait = 90; this.hold = 480; this.sinceClimb = 1e9 }
  /** ignore the next frames: a jump in time or place is not a performance problem */
  settle(frames = 45) { this.wait = Math.max(this.wait, frames); this.burst = this.drizzle = 0 }
  /** once per displayed frame */
  frame(ms: number, min: number) {
    if (ms > 250) { this.settle(); return } // tab was in the background
    if (this.wait > 0) { this.wait--; return }
    const miss = ms > LATE ? Math.min(2, ms / 16.7 - 1) : 0; this.sinceClimb++; this.calm = miss ? 0 : this.calm + 1
    // several misses in half a second, or a steady trickle over five; a lone hitch fades from both
    this.burst = this.burst * 0.96 + miss; this.drizzle = this.drizzle * 0.996 + miss
    if (this.burst > 2.4 || this.drizzle > 3) {
      if (this.sinceClimb < 600) this.hold = Math.min(7200, this.hold * 3) // the last climb was a mistake: wait longer
      if (this.scale <= min + 1e-3) { if (++this.stuck >= 2) { this.stuck = 0; this.onOverload() } }
      this.scale = Math.max(min, this.scale * (this.burst > 2.4 ? 0.88 : 0.94)); this.burst = this.drizzle = this.calm = 0; this.wait = 10; return
    }
    if (this.scale < 1 && this.calm > this.hold) { this.scale = Math.min(1, this.scale + 0.04); this.calm = 0; this.sinceClimb = 0; this.stuck = 0 }
  }
}
