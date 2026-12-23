import * as THREE from 'three'
import { U, NL, lightPos, lightCol, clamp, sstep, rng } from './shared'
import { ParticlePool, sparkUniforms } from './Particles'
import { Smoke } from './Smoke'
import { FX, type Cue } from './effects'
import { Tower } from './Tower'
import { City, makeSky } from './City'
import { makeCrowd } from './Crowd'
import { Wedge, LAYER_MAIN, LAYER_MIRROR, type LodField } from './Lod'
import { CLAWD, makeClawd } from './Clawd'
import { Lasers } from './Lasers'
import { Post } from './Post'
import { Sound } from './Audio'
import { Controls } from './Controls'
import { Governor, LOWER, TIERS, detect, fromBenchmark, loadSetting, saveSetting, type Level, type Setting } from './Quality'
import { SHOWS, Score, CLAWD_T, windVec, type Show } from './shows'

export interface View { id: string; name: string; note: string; x: number; z: number; pitch: number; y?: number; r: number; n: number; fov?: number }
export const VIEWS: View[] = [
  { id: 'plaza', name: '市府前 市民廣場', note: '北 510 m，跨年主場', x: -196, z: -470, pitch: 0.53, r: 85, n: 2300, fov: 66 },
  { id: 'lake', name: '國父紀念館 映池', note: '西北 790 m，水面倒影', x: -503.6, z: -606.2, pitch: 0.2, r: 70, n: 700, fov: 72 },
  { id: 'street', name: '香堤大道廣場', note: '北 320 m，貼近塔身', x: 44, z: -322, pitch: 0.66, r: 60, n: 1100, fov: 76 },
  { id: 'west', name: '信義路五段', note: '西 320 m，世貿旁', x: -292, z: 130, pitch: 0.62, r: 60, n: 800, fov: 74 },
  { id: 'south', name: '四四南村', note: '西南 390 m', x: -246, z: 314, pitch: 0.56, r: 45, n: 420, fov: 72 },
  { id: 'hill', name: '象山 六巨石', note: '東南 1.3 km，登高遠眺', x: 1125, z: 745, pitch: 0.1, r: 14, n: 50, fov: 46 },
  { id: 'base', name: '101 正下方', note: '南側塔腳，抬頭就是塔身', x: 6, z: 58, pitch: 1.16, r: 34, n: 130, fov: 85 },
  { id: 'xinyi', name: '信義路 101 前', note: '南 130 m，仰望全塔', x: -14, z: 130, pitch: 1.0, r: 40, n: 320, fov: 84 },
  { id: 'air', name: '空拍視角', note: '北 590 m，離地 330 m', x: -190, z: -560, pitch: 0.02, y: 330, r: 0, n: 0, fov: 58 },
]
export interface Snapshot { view: number; standby: boolean; t: number; dur: number; show: number; chapter: number; shots: number; playing: boolean; fps: number; setting: Setting; level: Level; res: number; fly: boolean; stars: number }

export class World {
  r: THREE.WebGLRenderer; scene = new THREE.Scene(); fxScene = new THREE.Scene(); private none = new THREE.Scene(); cam = new THREE.PerspectiveCamera(60, 1, 0.25, 16000)
  post = new Post(); smoke = new Smoke(); tower = new Tower(); city = new City(); lasers = new Lasers(); sound = new Sound()
  pts = new ParticlePool(false, sparkUniforms); rib = new ParticlePool(true, sparkUniforms); fx = new FX(this.pts, this.rib, this.smoke)
  controls!: Controls
  show: Show = SHOWS[5]; showIx = 5; t = -10; playing = false; ready = false
  private cues: Cue[] = []; private ci = 0; private clawd = makeClawd(); private sky = makeSky(); private pl: THREE.PointLight[] = []; private hemi = new THREE.HemisphereLight(0x59606e, 0x2a2622, 0.5)
  private refl: THREE.WebGLRenderTarget; private rcam = new THREE.PerspectiveCamera(); private rain: THREE.Mesh; private frame = 0; private last = 0; private raf = 0; private exp = 1; private ledT = -1; private fade = 0
  private ft = 16; auto = true
  /** what the visitor chose, and the level it currently resolves to */
  setting: Setting = loadSetting(); level: Level = 'high'; private detected: Level = 'high'; private cut = true; gov!: Governor
  private crowd!: LodField; private wedge = new Wedge()
  onChapter: () => void = () => {}
  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', depth: false, stencil: false })
    this.r.toneMapping = THREE.NoToneMapping; this.r.outputColorSpace = THREE.LinearSRGBColorSpace; this.r.autoClear = true
    this.gov = new Governor()
    this.gov.onOverload = () => { if (this.setting === 'auto' && this.level !== 'low') this.apply(LOWER[this.level]) }
    this.refl = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true })
    U.uReflect.value = this.refl.texture
    this.cam.layers.enable(LAYER_MAIN); this.rcam.layers.enable(LAYER_MIRROR)
    this.scene.add(this.sky.mesh, this.tower.group, this.city.group, this.hemi)
    const moon = new THREE.DirectionalLight(0x8fa3c8, 0.035); moon.position.set(-0.4, 1, 0.3); this.scene.add(moon)
    for (let i = 0; i < NL; i++) { const l = new THREE.PointLight(0xffffff, 0, 0, 2); this.pl.push(l); this.scene.add(l) }
    this.fxScene.add(this.pts.group, this.rib.group, this.clawd, this.lasers.mesh)
    this.rain = this.makeRain(); this.fxScene.add(this.rain)
    this.fx.onSound = (k, t, x, y, z, g) => { const dx = x - this.cam.position.x, dy = y - this.cam.position.y, dz = z - this.cam.position.z, d = Math.hypot(dx, dy, dz), rx = Math.cos(this.controls.yaw), rz = -Math.sin(this.controls.yaw); this.sound.play(k, d, (dx * rx + dz * rz) / (d + 1), g, t - this.t) }
  }
  private makeRain() {
    const n = 9000, g = new THREE.InstancedBufferGeometry(), R = rng(3), o = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) o[i] = R()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3)); g.setAttribute('iO', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = n
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uTime: U.uTime, uRain: U.uRain, uWindDir: U.uWindDir, uW10: U.uW10, uFlash: U.uFlash, uPx: sparkUniforms.uPx, uDepth: sparkUniforms.uDepth, uUseDepth: sparkUniforms.uUseDepth, uRes: sparkUniforms.uRes },
      vertexShader: `attribute vec4 iO; uniform float uTime,uRain,uW10,uPx; uniform vec3 uWindDir; varying float vA; varying float vS;
        void main(){ if(iO.w>uRain){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 B=vec3(34.,22.,34.); vec3 v=vec3(0.,-(5.+3.*fract(iO.w*91.)),0.)+uWindDir*uW10*.55; vec3 p=iO.xyz*B+v*uTime; p=mod(p-cameraPosition+B*.5,B)-B*.5+cameraPosition;
          p+=v*.028*position.x; vec3 V=normalize(cameraPosition-p); vec3 s=normalize(cross(v,V)); float d=distance(p,cameraPosition); float w=.0011; float mn=.55*d/uPx; p+=s*position.y*max(w,mn); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); vA=w/max(w,mn)*smoothstep(.5,2.,d); vS=position.y; }`,
      fragmentShader: `varying float vA,vS; uniform vec3 uFlash; uniform sampler2D uDepth; uniform float uUseDepth; uniform vec2 uRes; void main(){ if(uUseDepth>.5&&gl_FragCoord.z>texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r) discard; gl_FragColor=vec4((vec3(.16,.15,.14)+uFlash*.0000016)*vA*(1.-vS*vS),1.); }` }))
    m.frustumCulled = false; m.visible = false; return m
  }
  async init(progress: (p: number, s: string) => void) {
    const nap = () => new Promise((r) => setTimeout(r, 20))
    progress(0.1, '載入信義區實測圖資'); await this.city.load()
    for (const v of VIEWS) if (v.y === undefined) this.city.clear.push({ x: v.x, z: v.z, r: v.id === 'hill' ? 16 : 14, dir: 0 })
    progress(0.4, '建造 12,321 棟建築'); await nap(); this.city.build()
    progress(0.65, '人潮進場'); await nap(); this.crowd = makeCrowd(this.city, VIEWS.filter((v) => v.n)); this.scene.add(this.crowd.group)
    this.controls = new Controls(this.canvas, this.city)
    progress(0.75, '擷取環境光'); await nap(); this.selectShow(5, false); this.env()
    this.goto(0)
    progress(0.85, '編譯著色器'); await nap(); const hw = detect(this.r.getContext() as WebGL2RenderingContext)
    this.apply(this.setting === 'auto' ? hw ?? 'medium' : this.setting); this.warm(); this.detected = hw ?? this.benchmark()
    if (this.setting === 'auto') this.apply(this.detected)
    this.step(0); this.render()
    this.ready = true; progress(1, '就緒')
    window.addEventListener('resize', this.resize)
  }
  private env() {
    const s = new THREE.Scene(), sky = this.sky.mesh.clone(); s.add(sky); const p = new THREE.PMREMGenerator(this.r)
    const g = new THREE.Mesh(new THREE.CircleGeometry(200, 32).rotateX(-Math.PI / 2).translate(0, -4, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.03, 0.026, 0.022) })); s.add(g)
    const R = rng(8); for (let i = 0; i < 90; i++) { const a = R() * 6.283, m = new THREE.Mesh(new THREE.BoxGeometry(0.8 + R() * 2, 1 + R() * 5, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.1, 0.075).multiplyScalar(0.3 + R()) })); m.position.set(Math.cos(a) * 30, -2 + R() * 3, Math.sin(a) * 30); m.lookAt(0, m.position.y, 0); s.add(m) }
    const e = p.fromScene(s, 0.01, 0.1, 100); this.scene.environment = e.texture; this.scene.environmentIntensity = 1; p.dispose()
  }
  resize = () => {
    const w = window.innerWidth, h = window.innerHeight, q = TIERS[this.level], dev = window.devicePixelRatio || 1, d = Math.min(dev, q.dpr), W = Math.floor(w * d), H = Math.floor(h * d), m = q.mirror * Math.min(1, dev / 1.75)
    this.r.setPixelRatio(Math.min(dev, q.canvas)); this.r.setSize(w, h, false)
    if (this.post.scene.samples !== q.msaa) { this.post.scene.dispose(); this.post.scene.samples = q.msaa }
    this.post.size(W, H); U.uReflLod.value = Math.log2(q.mirror / TIERS.high.mirror); this.cut = true; this.gov.settle(); sparkUniforms.uDepth.value = this.post.scene.depthTexture; this.refl.setSize(Math.max(256, Math.floor(w * m)), Math.max(256, Math.floor(h * m))); this.cam.aspect = w / h; this.cam.updateProjectionMatrix()
  }
  private apply(l: Level) { this.level = l; const q = TIERS[l]; this.wedge.detail = q.lod; this.rib.setStep(q.trail); this.wedge.invalidate(); (this.rain.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(9000 * q.rain); this.gov.reset(); this.resize() }
  setQuality(s: Setting) { this.setting = s; saveSetting(s); this.apply(s === 'auto' ? this.detected : s) }
  /** draws every kind of effect once behind the title screen, so no shader is compiled in the middle of the show */
  private warm() {
    const t = this.t, dead = new Float32Array(20); dead[3] = t - 1; dead[7] = 1e-3; dead[11] = 1
    this.pts.push(dead, t + 1, t); this.rib.push(dead, t + 1, t); this.pts.flush(t); this.rib.flush(t)
    const rain = this.show.wx.rain; this.show.wx.rain = 1; this.rain.visible = this.clawd.visible = true; this.lasers.begin(); this.lasers.beam([0, 400, 0], [0, 1, 0], 10, 0.1, [1, 1, 1], 0.003); this.lasers.end()
    this.smoke.update(this.r, 1 / 30)
    // with culling off, buildings behind the visitor reach the GPU now rather than when they first turn around
    const culled: THREE.Object3D[] = []; this.scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false } })
    this.render(); this.finish(); for (const o of culled) o.frustumCulled = true
    this.show.wx.rain = rain; this.rain.visible = rain > 0; this.clawd.visible = false; this.pts.clear(); this.rib.clear()
  }
  private finish() { const g = this.r.getContext(); this.r.setRenderTarget(null); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)) }
  /** only for GPUs that do not reveal their name; the best of several batches, since an idle GPU starts at a low clock */
  private benchmark(): Level { let best = 1e9; for (let k = 0; k < 6; k++) { const a = performance.now(); for (let i = 0; i < 4; i++) this.render(); this.finish(); best = Math.min(best, (performance.now() - a) / 4); if (best > 60) break } return fromBenchmark(best) }
  viewIx = 0
  goto(i: number) { const v = VIEWS[i]; if (!v) return; this.viewIx = i; this.controls.fov = v.fov ?? 60; this.cam.fov = this.controls.fov; this.cam.updateProjectionMatrix(); this.controls.place(v.x, v.z, { pitch: v.pitch }, v.y); this.fade = 0; this.cut = true; this.gov.settle(); this.cam.position.set(v.x, v.y ?? 1.7, v.z); this.aimClawd() }
  selectShow(i: number, play = true) {
    this.showIx = i; this.show = SHOWS[i]; const w = this.show.wx
    windVec(w.dir, U.uWindDir.value); U.uW10.value = w.w10; U.uWA.value = Math.log(w.w100 / w.w10) / Math.LN10
    U.uRain.value = w.rain; U.uWet.value = w.rain > 0 ? clamp(0.55 + w.rain * 0.7, 0, 1) : 0.08; U.uHaze.value = 0.00009 + w.rain * 0.00026; U.uHazeCol.value.setRGB(0.032 + w.rain * 0.018, 0.0295 + w.rain * 0.016, 0.031 + w.rain * 0.014)
    this.sky.uniforms.uCloud.value = w.cloud; this.sky.uniforms.uBase.value = w.rain > 0.3 ? 720 : 1100; this.smoke.amount = this.show.smoke; this.smoke.setWind(); this.rain.visible = w.rain > 0
    const f = this.show.ledFaces ?? [0, 0, 0, 0]; this.tower.ledFaces.value.set(...f); this.tower.ledOn.value = this.show.led ? 1 : 0
    const S = new Score(this.fx); this.show.score(S); this.cues = S.done(); this.seek(-12); this.playing = play; this.onChapter()
  }
  /** parked before the countdown: the visitor can look and walk around until begin() */
  get standby() { return !this.playing && this.t <= -12 }
  hold() { this.seek(-12); this.playing = false }
  begin() { this.seek(-10.8); this.playing = true }
  /** jump anywhere: rebuild live stars and pre-roll the smoke */
  seek(t: number) {
    this.cut = true; this.gov.settle(); this.t = t; U.uT.value = t; this.ci = 0; this.pts.clear(); this.rib.clear(); this.fx.glows.length = 0; this.fx.shots = 0; this.smoke.clear(this.r); this.sound.silence(); this.fx.silent = true; CLAWD.start.value = -1e9
    const from = t - 26; let st = from
    for (; this.ci < this.cues.length && this.cues[this.ci].t <= t; this.ci++) { const c = this.cues[this.ci]; this.fx.now = t
      if (c.t > from) while (st < c.t) { U.uT.value = st; this.smoke.step(this.r, 0.1); st += 0.1 }
      const keep = this.smoke.amount; if (c.t <= from) this.smoke.amount = 0; c.run(); this.smoke.amount = keep; if (c.t <= from) this.smoke.drop() }
    if (t > 0) while (st < t) { U.uT.value = st; this.smoke.step(this.r, 0.1); st += 0.1 }
    U.uT.value = t; this.fx.silent = false; if (this.show.id === 'claude' && t >= CLAWD_T) this.startClawd()
  }
  private startClawd() { CLAWD.start.value = CLAWD_T; CLAWD.pos.value.set(0, 604, 0); this.aimClawd() }
  /** face the visitor; not updated while walking, so the figure can be circled */
  private aimClawd() { const p = this.cam.position; CLAWD.yaw.value = Math.atan2(-p.x, p.z); CLAWD.pitch.value = 0.82 * Math.atan2(604 - p.y, Math.hypot(p.x, p.z)) }
  start() { this.last = performance.now(); const loop = (n: number) => { this.raf = requestAnimationFrame(loop); const ms = n - this.last, dt = Math.min(0.1, ms / 1000); this.last = n; this.tune(ms); this.step(dt); this.render() }; this.raf = requestAnimationFrame(loop) }
  stop() { cancelAnimationFrame(this.raf) }
  dispose() { this.stop(); window.removeEventListener('resize', this.resize); this.controls?.dispose(); void this.sound.ctx?.close(); this.r.dispose() }
  /** choosing 最高 by hand locks the resolution; every other setting may trade pixels for smoothness */
  private tune(ms: number) { this.ft += (Math.min(ms, 100) - this.ft) * 0.05; if (this.auto && this.setting !== 'high') this.gov.frame(ms, TIERS[this.level].min) }
  /** advance simulation by dt seconds of show time */
  step(dt: number) {
    U.uTime.value += dt; if (this.playing) this.t += dt; const t = this.t; U.uT.value = t; this.fx.now = t - 0.05
    this.controls.update(dt, this.cam); this.cam.updateMatrixWorld()
    if (this.show.id === 'claude' && this.playing && CLAWD.start.value < 0 && t >= CLAWD_T) this.startClawd()
    this.fx.viewer = Math.atan2(this.cam.position.x, -this.cam.position.z)
    while (this.ci < this.cues.length && this.cues[this.ci].t <= t) this.cues[this.ci++].run()
    this.pts.flush(t); this.rib.flush(t); this.clawd.visible = CLAWD.start.value > -1 && t >= CLAWD.start.value && t < CLAWD.start.value + 34
    this.lights(t); this.show.light(t, this.tower); this.tower.office.value = t > -10 && t < this.show.dur ? 0.42 : 1; this.tower.update()
    if (this.show.led && Math.abs(t - this.ledT) > 1 / 24) { this.ledT = t; this.show.led(this.tower.led, t); this.tower.ledTex.needsUpdate = true }
    this.lasers.begin(); this.show.lasers?.(t, this.lasers); this.lasers.end()
    if (dt > 0 && this.playing) this.smoke.update(this.r, dt)
    const cp = this.cam.position, far = clamp(1.2 - Math.max(0, cp.y - 20) / 120, 0.12, 1)
    this.sound.ambience(t, this.show.dur, this.show.wx.rain, far); this.sound.score(t, this.show.bpm, this.show.chapters[this.chapter()].mood, this.show.dur, this.showIx, this.playing)
    if (this.playing && t > this.show.dur + this.show.tail) { this.playing = false; this.onChapter() }
    this.fade = Math.min(1, this.fade + dt * 2.2)
  }
  chapter() { let c = 0; this.show.chapters.forEach((h, i) => { if (this.t >= h.t) c = i }); return c }
  private acc = Array.from({ length: NL }, () => new Float32Array(7))
  private lights(t: number) {
    for (const a of this.acc) a.fill(0); const g = this.fx.glows; let w = 0; const fl = U.uFlash.value.set(0, 0, 0)
    for (let i = 0; i < g.length; i++) { const e = g[i], a = t - e.t; if (a > e.tau * 5 + 0.2) continue; g[w++] = e; if (a < 0) continue
      const k = e.i * (a < e.rise ? a / e.rise : Math.exp(-(a - e.rise) / e.tau)); if (k < 5) continue
      const band = e.y < 215 ? 0 : e.y < 310 ? 1 : e.y < 415 ? 2 : 3, an = Math.atan2(e.z, e.x) + 0.6, sec = Math.min(2, (((an + 6.28319) % 6.28319) / 2.0944) | 0), c = this.acc[band * 3 + sec]
      c[0] += e.x * k; c[1] += e.y * k; c[2] += e.z * k; c[3] += k; c[4] += e.r * k; c[5] += e.g * k; c[6] += e.b * k }
    g.length = w
    for (let i = 0; i < NL; i++) { const c = this.acc[i], p = lightPos[i], q = lightCol[i]
      if (c[3] > 1) { let x = c[0] / c[3]; const y = c[1] / c[3]; let z = c[2] / c[3]; const r = Math.hypot(x, z); if (y < 400 && r < 44) { const m = 44 / Math.max(r, 1); x *= m; z *= m } p.lerp(_v.set(x, y, z), 0.5) }
      q.set(c[4], c[5], c[6]).multiplyScalar(0.62); fl.add(q)
      const l = this.pl[i]; l.position.copy(p); const mx = Math.max(q.x, q.y, q.z); l.intensity = mx; if (mx > 1) l.color.setRGB(q.x / mx, q.y / mx, q.z / mx) }
    const P = (fl.x + fl.y + fl.z) / 3, d = Math.max(260, this.cam.position.length()), ev = P / (d * d)
    const target = 1.32 / (1 + ev * 0.16); this.exp += (target - this.exp) * 0.08
    this.hemi.intensity = 1.5 + Math.min(1.1, P * 0.00000035); this.hemi.color.setRGB(0.16 + fl.x * 2e-7, 0.165 + fl.y * 2e-7, 0.19 + fl.z * 2e-7)
  }
  render() {
    const q = TIERS[this.level]; this.post.setView(this.gov.scale)
    const r = this.r, W = this.post.w, H = this.post.h, c = this.cam; this.frame++
    sparkUniforms.uRes.value.set(W, H); sparkUniforms.uPx.value = H / (2 * Math.tan((c.fov * Math.PI) / 360))
    r.setClearColor(0, 1)
    if (this.wedge.update(c)) { this.crowd.update(this.wedge); this.city.lod(this.wedge) }
    // planar mirror for wet asphalt, paving and ponds
    const on = c.position.y < 60 && this.wedge.low < 0 ? 1 : 0; U.uReflOn.value = on
    if (on && (this.cut || this.frame % q.mirrorEvery === 0)) {
      this.cut = false
      const m = this.rcam; m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrixInverse.copy(c.projectionMatrixInverse)
      const f = _v.set(0, 0, -1).applyQuaternion(c.quaternion), up = _u.set(0, 1, 0).applyQuaternion(c.quaternion); m.position.set(c.position.x, -c.position.y, c.position.z); m.up.set(up.x, -up.y, up.z); m.lookAt(m.position.x + f.x, m.position.y - f.y, m.position.z + f.z); m.updateMatrixWorld()
      const keep = sparkUniforms.uPx.value, mw = this.refl.width, mh = this.refl.height, ty = Math.tan((c.fov * Math.PI) / 360)
      sparkUniforms.uUseDepth.value = 0; sparkUniforms.uPx.value = mh / (2 * ty); sparkUniforms.uRes.value.set(mw, mh); this.rain.visible = false
      // the mirror image is upside down: the ground only ever samples it below the horizon line (plus blur and ripples)
      const top = Math.ceil(clamp((1 - Math.tan(_e.setFromQuaternion(c.quaternion).x) / ty) / 2 + 0.22, 0.05, 1) * mh); this.refl.scissorTest = top < mh; this.refl.scissor.set(0, 0, mw, top)
      const tx = this.refl.texture; tx.generateMipmaps = false
      r.setRenderTarget(this.refl); r.autoClear = false; r.clear(); r.render(this.scene, m); r.render(this.fxScene, m)
      // mipmaps are built once, by an empty pass, because a scissored mip chain comes out wrong
      tx.generateMipmaps = true; this.refl.scissorTest = false; r.setRenderTarget(this.refl); r.render(this.none, m); r.autoClear = true
      sparkUniforms.uPx.value = keep; sparkUniforms.uRes.value.set(W, H); this.rain.visible = this.show.wx.rain > 0
      U.uReflMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse)
    }
    r.setRenderTarget(this.post.scene); r.clear(); r.render(this.scene, c)
    sparkUniforms.uDepth.value = this.post.scene.depthTexture; sparkUniforms.uUseDepth.value = 1
    r.setRenderTarget(this.post.sparks); r.setClearColor(0, 0); r.clear(); r.render(this.fxScene, c)
    this.smoke.render(r, c, this.post.scene.depthTexture!, this.post.smoke, this.frame, q.steps, this.post.view)
    this.post.render(r, { exposure: this.exp, bloom: 0.055 + this.show.wx.rain * 0.05, time: U.uTime.value, fade: sstep(0, 1, this.fade), wide: this.show.wx.rain, sharp: clamp((r.domElement.width / W - 1.02) * 0.4, 0, 0.16) })
  }
  snapshot(): Snapshot { return { view: this.viewIx, standby: this.standby, t: this.t, dur: this.show.dur, show: this.showIx, chapter: this.chapter(), shots: this.fx.shots, playing: this.playing, fps: Math.round(1000 / this.ft), setting: this.setting, level: this.level, res: this.gov.scale, fly: this.controls?.fly ?? false, stars: this.pts.live } }
  /** deterministic frame for tests / captures */
  capture(t: number, pre = 3) { this.playing = false; this.auto = false; const a = Math.max(-12, t - pre); this.seek(a); this.playing = true; for (let k = 0; this.t < t && k < 2000; k++) this.step(1 / 30); this.playing = false; this.fade = 1; this.render() }
}
const _v = new THREE.Vector3(), _u = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ')
