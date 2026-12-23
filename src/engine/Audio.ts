import type { SoundKind } from './effects'

/** Everything is synthesised: blasts arrive late (343 m/s), dulled by distance, and echo off the city. */
export class Sound {
  ctx: AudioContext | null = null
  private master!: GainNode; private fx!: GainNode; private mus!: GainNode; private rev!: ConvolverNode; private crowd!: GainNode; private rainG!: GainNode; private dly!: DelayNode
  private buf: Record<string, AudioBuffer[]> = {}
  private voices = 0; private last = 0; private nextStep = -1
  muted = false; music = true
  start() {
    if (this.ctx) { void this.ctx.resume(); return }
    const c = (this.ctx = new AudioContext()), sr = c.sampleRate
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.85
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25; this.master.connect(comp).connect(c.destination)
    this.fx = c.createGain(); this.fx.gain.value = 0.9; this.fx.connect(this.master)
    this.mus = c.createGain(); this.mus.gain.value = 0.34; this.mus.connect(this.master)
    this.rev = c.createConvolver(); const ir = c.createBuffer(2, sr * 3.6, sr)
    for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, a = 0.5 * Math.exp(-t * 6); lp += (Math.random() * 2 - 1 - lp) * a; d[i] = lp * Math.exp(-t * 1.7) * 2.2 } for (const [t, g] of [[0.31, 0.6], [0.52, 0.42], [0.87, 0.3], [1.35, 0.2]]) { const o = ((t + k * 0.023) * sr) | 0; for (let i = 0; i < 700; i++) d[o + i] += (Math.random() * 2 - 1) * g * Math.exp(-i / 160) } }
    this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = 0.55; this.rev.connect(rg).connect(this.master)
    const mk = (len: number, f: (t: number, i: number) => number) => { const b = c.createBuffer(1, (sr * len) | 0, sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = f(i / sr, i); return b }
    const N = () => Math.random() * 2 - 1
    const boom = (len: number, lo: number, dec: number) => { let a = 0, b = 0, ph = 0; return mk(len, (t) => { const k = 0.34 * Math.exp(-t * 9) + 0.018; a += (N() - a) * k; b += (a - b) * Math.min(1, k * 2.4); ph += (6.283 * (lo + 60 * Math.exp(-t * 24))) / sr; return Math.tanh((b * 5 * Math.exp(-t * dec) + Math.sin(ph) * 0.95 * Math.exp(-t * dec * 0.9) + N() * 0.5 * Math.exp(-t * 90)) * 1.4) }) }
    this.buf = { boom: [boom(1.5, 46, 5), boom(1.5, 52, 5.8), boom(1.7, 41, 4.4)], bigboom: [boom(3, 31, 2.1), boom(3, 27, 1.8)], thump: [boom(0.5, 74, 14), boom(0.45, 88, 17)],
      crackle: [0, 1].map(() => { let e = 0; return mk(1.7, (t) => { if (Math.random() < 0.0022 * Math.exp(-t * 1.1)) e = 0.5 + Math.random() * 0.5; e *= 0.987; return N() * e * 0.8 }) }), hiss: [mk(3, (t) => N() * 0.22 * Math.min(1, t * 4) * Math.exp(-t * 0.7))], whistle: [mk(1, (t) => Math.sin(6.283 * (1700 * t + 500 * t * t)) * 0.2 * Math.exp(-t * 2))] }
    // crowd bed
    const nb = mk(4, N), ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true; this.crowd = c.createGain(); this.crowd.gain.value = 0.02
    for (const [f, q, g] of [[520, 1.6, 1], [1150, 2.4, 0.8], [2600, 3, 0.35]]) { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; const gg = c.createGain(); gg.gain.value = g; const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.4 + Math.random() * 2; lg.gain.value = g * 0.4; lfo.connect(lg).connect(gg.gain); lfo.start(); ns.connect(bp).connect(gg).connect(this.crowd) }
    this.crowd.connect(this.master); this.crowd.connect(this.rev); ns.start()
    this.rainG = c.createGain(); this.rainG.gain.value = 0; const rs = c.createBufferSource(); rs.buffer = nb; rs.loop = true; rs.playbackRate.value = 0.9; const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3200; rs.connect(hp).connect(this.rainG).connect(this.master); rs.start()
    this.dly = c.createDelay(1); this.dly.delayTime.value = 0.38; const fb = c.createGain(); fb.gain.value = 0.35; this.dly.connect(fb).connect(this.dly); this.dly.connect(this.mus)
  }
  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.08) }
  play(k: SoundKind, dist: number, pan: number, g: number, lead = 0) {
    const c = this.ctx; if (!c || c.state !== 'running') return
    const now = c.currentTime; if (this.voices > 46 || (k === 'thump' && now - this.last < 0.035)) return
    if (k === 'thump') this.last = now
    const b = this.buf[k]; if (!b) return
    const s = c.createBufferSource(); s.buffer = b[(Math.random() * b.length) | 0]; s.playbackRate.value = 0.86 + Math.random() * 0.3
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(500, 14000 * Math.exp(-dist / 480)); const v = c.createGain(); v.gain.value = Math.min(1.1, (g * 130) / (dist + 90)) * 0.7
    const p = c.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); s.connect(lp).connect(v).connect(p); p.connect(this.fx); p.connect(this.rev)
    this.voices++; s.onended = () => { this.voices--; p.disconnect() }; s.start(now + dist / 343 + Math.max(0, lead))
  }
  ambience(t: number, dur: number, rain: number, far: number) {
    if (!this.ctx) return
    let v = 0.02; if (t > -10 && t < 0) v = 0.03 + 0.1 * Math.pow(1 - ((t + 10) % 1), 2); else if (t >= 0 && t < 9) v = 0.2 * Math.exp(-t * 0.28) + 0.03; else if (t < dur) v = 0.03 + 0.012 * Math.sin(t * 0.7); else if (t < dur + 12) v = 0.17 * Math.exp(-(t - dur) * 0.25) + 0.02
    this.crowd.gain.setTargetAtTime(v * far, this.ctx.currentTime, 0.06); this.rainG.gain.setTargetAtTime(rain * 0.035, this.ctx.currentTime, 0.4)
  }
  silence() { this.nextStep = -1 }

  /* ---- small original score, locked to the show clock ---- */
  private note(f: number, at: number, len: number, type: OscillatorType, g: number, cut: number, wet = 0.3, det = 0) {
    const c = this.ctx!, o = c.createOscillator(), a = c.createGain(), l = c.createBiquadFilter(); o.type = type; o.frequency.value = f; o.detune.value = det; l.type = 'lowpass'; l.frequency.setValueAtTime(cut, at); l.frequency.exponentialRampToValueAtTime(Math.max(180, cut * 0.35), at + len)
    a.gain.setValueAtTime(0.0001, at); a.gain.exponentialRampToValueAtTime(g, at + Math.min(0.03, len * 0.2)); a.gain.exponentialRampToValueAtTime(0.0001, at + len); o.connect(l).connect(a).connect(this.mus); if (wet) { const w = c.createGain(); w.gain.value = wet; a.connect(w); w.connect(this.dly); w.connect(this.rev); o.onended = () => { a.disconnect(); w.disconnect() } } else o.onended = () => a.disconnect(); o.start(at); o.stop(at + len + 0.05)
  }
  private drum(at: number, k: 'kick' | 'snare' | 'hat' | 'tom', g: number) {
    const c = this.ctx!, a = c.createGain(); a.connect(this.mus)
    if (k === 'kick' || k === 'tom') { const o = c.createOscillator(); o.frequency.setValueAtTime(k === 'kick' ? 130 : 190, at); o.frequency.exponentialRampToValueAtTime(k === 'kick' ? 42 : 82, at + 0.12); a.gain.setValueAtTime(g, at); a.gain.exponentialRampToValueAtTime(0.001, at + 0.32); o.connect(a); o.start(at); o.stop(at + 0.35); o.onended = () => a.disconnect(); if (k === 'tom') a.connect(this.rev) }
    else { const s = c.createBufferSource(); s.buffer = this.buf.crackle[0]; const n = c.createBufferSource(); n.buffer = this.buf.hiss[0]; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = k === 'hat' ? 7500 : 1500; a.gain.setValueAtTime(g * 6, at); a.gain.exponentialRampToValueAtTime(0.001, at + (k === 'hat' ? 0.05 : 0.17)); n.connect(f).connect(a); n.start(at, 0.4); n.stop(at + 0.25); n.onended = () => a.disconnect() }
  }
  score(t: number, bpm: number, mood: number, dur: number, seed: number, playing: boolean) {
    const c = this.ctx; if (!c || !this.music || !playing || t < -8 || t > dur + 6) { this.nextStep = -1; return }
    const sp = 60 / bpm / 4; if (this.nextStep < 0 || Math.abs(this.nextStep * sp - t) > 0.6) this.nextStep = Math.ceil(t / sp)
    const root = 45 + (seed % 5), P = [[0, 5, -4, -2], [0, -4, 3, -2], [5, -2, 0, -4], [0, 7, -3, 5]][mood], maj = [[0, 1, 1, 1], [0, 1, 1, 1], [0, 1, 0, 1], [1, 1, 0, 1]][mood]
    while (this.nextStep * sp < t + 0.16) {
      const st = this.nextStep++, T = st * sp, at = c.currentTime + Math.max(0.005, T - t); if (T < 0) { if (st % 4 === 0 && T > -8) this.drum(at, 'tom', 0.5 + 0.06 * (8 + T)); continue }
      const bar = Math.floor(st / 16), s = ((st % 16) + 16) % 16, ch = P[bar % 4], M = maj[bar % 4], tri = [0, M ? 4 : 3, 7, 12, 14], hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12), E = Math.min(1, 0.45 + T / dur * 0.55), last = T > dur - 9
      if (T > dur) { if (st % 16 === 0) [0, M ? 4 : 3, 7, 12].forEach((i) => this.note(hz(root + ch + 12 + i), at, 4, 'sawtooth', 0.03, 900, 0.5)); continue }
      if (s === 0) { [0, tri[1], 7, 12, 16 - (M ? 0 : 1)].forEach((i, k) => { for (const d of [-8, 7]) this.note(hz(root + ch + 12 + i), at, sp * 17, 'sawtooth', 0.02, 700 + 1100 * E, 0.4, d + k) }) }
      if (s % 2 === 0) this.note(hz(root + ch - 12 + (s === 14 ? 7 : 0)), at, sp * 1.8, mood === 2 ? 'triangle' : 'sawtooth', mood === 2 ? 0.16 : 0.09, 420, 0)
      const ar = [0, 2, 1, 3, 2, 4, 3, 1][(st + bar * 3) % 8]; if (mood !== 0 || s % 3 !== 2) this.note(hz(root + ch + 24 + tri[ar]), at, sp * 2.4, mood === 1 ? 'triangle' : 'square', mood === 1 ? 0.06 : 0.022, 2600, 0.45)
      const mel = [7, -1, -1, 9, -1, -1, 12, -1, 11, -1, 7, -1, 4, -1, 2, -1][(s + (bar % 2) * 5) % 16]; if (mel >= 0 && bar % 4 !== 3) this.note(hz(root + 24 + (M || ch === 0 ? mel : mel - 1) + (mood === 3 ? 12 : 0)), at, sp * 4, 'triangle', 0.075 * E, 3600, 0.5)
      if (mood !== 2 || E > 0.7) { if (s % 4 === 0) this.drum(at, 'kick', 0.5 * E + 0.1); if (s === 4 || s === 12) this.drum(at, 'snare', 0.2 * E); if (s % 2 === 1 || last) this.drum(at, 'hat', 0.07 * E) }
      if (bar % 8 === 7 && s > 9) this.drum(at, 'tom', 0.3 + s * 0.02)
    }
  }
}
