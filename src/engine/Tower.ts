import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { patchLit, TIER_Y, U } from './shared'

const W0 = 29.2, W1 = 21.9, WT = 25.9, Y0 = 0, Y1 = 113, YM = 118, MH = 33.6

/** square plan with the tower's double-notched ("saw-tooth") corners */
function plan(h: number, n = h * 0.1): [number, number][] {
  const q: [number, number][] = [[h, -(h - 2 * n)], [h, h - 2 * n], [h - n, h - 2 * n], [h - n, h - n], [h - 2 * n, h - n], [h - 2 * n, h]]
  const o: [number, number][] = []
  for (let k = 0; k < 4; k++) { const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k]; for (const [x, z] of q) o.push([x * c - z * s, x * s + z * c]) }
  return o
}
class Loft {
  p: number[] = []; uv: number[] = []; d: number[] = []; ix: number[] = []
  /** kind: 0 glass, 1 metal/stone ledge, 2 bright crown glass */
  add(a: [number, number][], ya: number, b: [number, number][], yb: number, mod: number, kind: number) {
    const n = a.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = a[i], B = a[j], Cc = b[j], D = b[i], base = this.p.length / 3
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]), M = Math.hypot(Cc[0] - D[0], Cc[1] - D[1])
      this.p.push(A[0], ya, A[1], B[0], ya, B[1], Cc[0], yb, Cc[1], D[0], yb, D[1])
      this.uv.push(-L / 2, ya, L / 2, ya, M / 2, yb, -M / 2, yb)
      const main = i % 6 === 0 ? 1 : 0
      for (let q = 0; q < 4; q++) this.d.push(mod, kind, main, Math.floor(i / 6))
      this.ix.push(base, base + 2, base + 1, base, base + 3, base + 2)
    }
  }
  cap(a: [number, number][], y: number, mod: number, kind: number) {
    const base = this.p.length / 3
    this.p.push(0, y, 0); this.uv.push(0, 0); this.d.push(mod, kind, 0, 0)
    for (const [x, z] of a) { this.p.push(x, y, z); this.uv.push(x, z); this.d.push(mod, kind, 0, 0) }
    for (let i = 0; i < a.length; i++) this.ix.push(base, base + 1 + ((i + 1) % a.length), base + 1 + i)
  }
  geo() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aD', new THREE.Float32BufferAttribute(this.d, 4))
    g.setIndex(this.ix); const f = g.toNonIndexed(); f.computeVertexNormals(); return f
  }
}

export const LED_W = 96, LED_H = 672

export class Tower {
  group = new THREE.Group()
  /** 0 base, 1-8 modules, 9 crown, 10 spire : linear RGB emission of the architectural lighting */
  mod = Array.from({ length: 11 }, () => new THREE.Vector3())
  office = { value: 1 }
  ledOn = { value: 0 }
  ledFaces = { value: new THREE.Vector4(1, 0, 0, 0) } // N E S W
  ledTex: THREE.CanvasTexture
  led: CanvasRenderingContext2D
  beacon: THREE.Sprite
  constructor() {
    const cv = document.createElement('canvas'); cv.width = LED_W; cv.height = LED_H
    this.led = cv.getContext('2d')!; this.led.fillRect(0, 0, LED_W, LED_H)
    this.ledTex = new THREE.CanvasTexture(cv); this.ledTex.colorSpace = THREE.SRGBColorSpace; this.ledTex.generateMipmaps = true; this.ledTex.minFilter = THREE.LinearMipmapLinearFilter; this.ledTex.anisotropy = 8
    const L = new Loft()
    // base: 25 storeys leaning inwards 5°
    L.add(plan(W0, 2.6), Y0, plan(W1, 2.4), Y1, 0, 0)
    L.add(plan(W1 + 1.2, 2.4), Y1, plan(W1 + 1.2, 2.4), Y1 + 1.6, 0, 1); L.cap(plan(W1 + 1.2, 2.4), Y1 + 1.6, 0, 1)
    L.add(plan(W1 - 1.6, 2.2), Y1 + 1.6, plan(W1 - 0.2, 2.2), YM, 0, 0)
    // eight "ruyi" modules, eight storeys each, flaring outwards 7°
    for (let i = 0; i < 8; i++) {
      const y = YM + i * MH, yt = y + MH
      L.add(plan(W1, 2.3), y, plan(WT, 2.5), yt - 1.9, i + 1, 0)
      L.add(plan(WT, 2.5), yt - 1.9, plan(WT + 1.1, 2.5), yt - 1.2, i + 1, 1)
      L.add(plan(WT + 1.1, 2.5), yt - 1.2, plan(WT + 1.1, 2.5), yt, i + 1, 1)
      L.cap(plan(WT + 1.1, 2.5), yt, i + 1, 1)
    }
    // crown: 91F deck, mechanical tiers, 101F
    const yc = YM + 8 * MH
    L.add(plan(WT - 0.6, 2.4), yc, plan(WT - 0.6, 2.4), yc + 1.3, 9, 1)
    L.add(plan(15, 1.6), yc, plan(16.4, 1.7), yc + 15, 9, 2); L.add(plan(17.2, 1.7), yc + 15, plan(17.2, 1.7), yc + 16.2, 9, 1); L.cap(plan(17.2, 1.7), yc + 16.2, 9, 1)
    for (let i = 0; i < 3; i++) {
      const y = yc + 16.2 + i * 12, a = 11 - i * 0.9
      L.add(plan(a, 1.2), y, plan(a + 1.4, 1.3), y + 10.8, 9, 2); L.add(plan(a + 1.9, 1.3), y + 10.8, plan(a + 1.9, 1.3), y + 12, 9, 1); L.cap(plan(a + 1.9, 1.3), y + 12, 9, 1)
    }
    const mU: Record<string, { value: unknown }> = { uMod: { value: this.mod }, uOffice: this.office, uLed: { value: this.ledTex }, uLedOn: this.ledOn, uLedF: this.ledFaces }
    const glass = new THREE.MeshStandardMaterial({ color: 0x3b6b66, roughness: 0.16, metalness: 0.55, envMapIntensity: 1.3 })
    patchLit(glass, {
      key: 'tower', uniforms: mU,
      vert: 'attribute vec4 aD; varying vec4 vD; varying vec2 vF;', vertMain: 'vD=aD; vF=uv;',
      frag: `varying vec4 vD; varying vec2 vF; uniform vec3 uMod[11]; uniform float uOffice,uLedOn; uniform sampler2D uLed; uniform vec4 uLedF;
        float aaBox(float f,float w,float a){ return smoothstep(w+a,w-a,abs(f-.5)); }
        vec2 tg; vec2 tid; float mull; float span; float tdist;`,
      fragColor: `tg=vec2(vF.x/1.5,(vF.y-${YM.toFixed(1)})/4.2); tid=floor(tg); vec2 tf=fract(tg); vec2 aw=fwidth(tg)*.75+1e-4; tdist=length(vWP-cameraPosition);
        float fine=1.-smoothstep(.3,.9,max(aw.x,aw.y));
        mull=max(1.-aaBox(tf.x,.46,aw.x),0.)*fine; span=(1.-smoothstep(.27-aw.y,.27+aw.y,tf.y));
        if(vD.y<.5||vD.y>1.5){ vec3 gl=mix(vec3(.035,.085,.08),vec3(.05,.12,.105),h21(tid+vD.x*7.)); diffuseColor.rgb=mix(gl,vec3(.16,.2,.19),max(mull,span*.75)); }
        else diffuseColor.rgb=vec3(.42,.44,.42);`,
      fragRough: 'roughnessFactor=vD.y>.5&&vD.y<1.5?.42:mix(.11,.4,max(mull,span)); ',
      fragNormal: `if(vD.y<.5||vD.y>1.5){ vec2 r=vec2(h21(tid*1.7+3.),h21(tid*2.3+9.))-.5; normal=normalize(normal+(viewMatrix*vec4(r.x*.035,r.y*.05,(r.x-r.y)*.03,0.)).xyz*mix(.35,1.,fine)); }`,
      fragEmissive: `{ int m=int(vD.x+.5); vec3 mc=uMod[m]; float gy=(vD.x<.5)?clamp(vF.y/113.,0.,1.):fract((vF.y-${YM.toFixed(1)})/33.6);
        if(vD.y>.5&&vD.y<1.5){ totalEmissiveRadiance+=mc*1.25; }
        else {
          // offices still working on New Year's Eve
          vec2 room=vec2(floor(tid.x/3.),tid.y); float on=step(.93-.16*step(.62,h21(vec2(tid.y,vD.w+vD.x))),h21(room+vec2(vD.w*31.,vD.x*17.)));
          vec3 wc=mix(vec3(1.,.78,.5),vec3(.8,.92,1.),h21(room+5.));
          totalEmissiveRadiance+=wc*on*(1.-span)*(1.-mull)*uOffice*.34*(.6+.4*tf.y);
          // wall-washers shine down/up from the module ledges
          float wash=vD.y>1.5?.85:(vD.x<.5?.10+.25*pow(gy,3.):(exp(-(1.-gy)*3.4)*.7+exp(-gy*7.)*.32));
          float corner=vD.z<.5?1.35:1.;
          totalEmissiveRadiance+=mc*wash*corner*(.45+.55*(1.-span))*.55;
          // T-PAD LED net
          if(uLedOn>.001&&vD.x>.5&&vD.x<8.5&&vD.z>.5){ int fc=int(vD.w+.5); float fo=fc==0?uLedF.y:fc==1?uLedF.z:fc==2?uLedF.w:uLedF.x;
            if(fo>.01){ vec2 uvL=vec2(.5-vF.x/42.,(vF.y-${YM.toFixed(1)})/268.8); if(uvL.x>0.&&uvL.x<1.){
              vec2 px=uvL*vec2(${LED_W}.,${LED_H}.); vec2 cell=fract(px)-.5; float pa=max(fwidth(px.x),fwidth(px.y));
              vec3 lc=pa>.6?texture2D(uLed,uvL).rgb:texture2D(uLed,(floor(px)+.5)/vec2(${LED_W}.,${LED_H}.)).rgb; float dotm=mix(smoothstep(.42,.25,length(cell))*2.8,1.,smoothstep(.35,.8,pa));
              totalEmissiveRadiance+=lc*dotm*fo*uLedOn*1.5; } } }
        } }`,
    })
    const body = new THREE.Mesh(L.geo(), glass); this.group.add(body)

    // ---- ornaments --------------------------------------------------------
    const metal = new THREE.MeshStandardMaterial({ color: 0x8f9896, roughness: 0.32, metalness: 0.9 })
    patchLit(metal, { key: 'towerMetal', uniforms: mU, vert: 'attribute float aM; varying float vM;', vertMain: 'vM=aM;', frag: 'varying float vM; uniform vec3 uMod[11];', fragEmissive: 'totalEmissiveRadiance+=uMod[int(vM+.5)]*.55;' })
    const geos: THREE.BufferGeometry[] = []
    const put = (g: THREE.BufferGeometry, m: THREE.Matrix4, mod: number) => { const q = g.clone().applyMatrix4(m); q.setAttribute('aM', new THREE.Float32BufferAttribute(new Float32Array(q.attributes.position.count).fill(mod), 1)); geos.push(q) }
    const weld = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return mergeVertices(g) }
    const M = (x: number, y: number, z: number, ry = 0, s = 1) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z).multiply(new THREE.Matrix4().makeScale(s, s, s))
    const ruyi = weld((() => { const s = new THREE.Shape(); s.moveTo(-4.4, 0); s.bezierCurveTo(-6.4, 1.2, -5.6, 4.4, -3.2, 3.9); s.bezierCurveTo(-3.4, 6.4, -1.2, 7.4, 0, 8.6); s.bezierCurveTo(1.2, 7.4, 3.4, 6.4, 3.2, 3.9); s.bezierCurveTo(5.6, 4.4, 6.4, 1.2, 4.4, 0); s.closePath()
      for (const x of [-2.6, 2.6]) { const h = new THREE.Path(); h.absarc(x, 2, 0.95, 0, 6.283, true); s.holes.push(h) }
      const e = new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: true, bevelSize: 0.28, bevelThickness: 0.3, bevelSegments: 2, curveSegments: 14 }); e.translate(0, 0, -0.45); return e })())
    const coin = weld((() => { const s = new THREE.Shape(); s.absarc(0, 0, 5.4, 0, 6.283, false); const h = new THREE.Path(); h.moveTo(-1.5, -1.5); h.lineTo(-1.5, 1.5); h.lineTo(1.5, 1.5); h.lineTo(1.5, -1.5); h.closePath(); s.holes.push(h); return new THREE.ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, curveSegments: 48 }) })())
    const coinRim = weld(new THREE.TorusGeometry(5, 0.42, 8, 48))
    const dragon = weld(new THREE.TorusKnotGeometry(0.95, 0.36, 48, 6, 2, 3))
    for (let k = 0; k < 4; k++) {
      const ry = (k * Math.PI) / 2, c = Math.cos(ry), s = Math.sin(ry), at = (x: number, z: number): [number, number] => [x * c + z * s, -x * s + z * c]
      for (let i = 0; i < 8; i++) {
        const y = TIER_Y[i] - 5.6, [x, z] = at(0, WT + 0.5); put(ruyi, M(x, y, z, ry), i + 1)
        for (const q of [-1, 1]) { const [dx, dz] = at(q * (WT - 3.2), WT - 1.4); put(dragon, M(dx, TIER_Y[i] + 1.1, dz, ry + 0.78 * q, 1.15), i + 1) }
      }
      const [x, z] = at(0, W1 + 0.7); put(coin, M(x, 105, z, ry), 0); const [x2, z2] = at(0, W1 + 1.8); put(coinRim, M(x2, 105, z2, ry), 0)
    }
    // vertical fins on the main faces
    const fin = weld(new THREE.BoxGeometry(0.28, 1, 0.5))
    for (let k = 0; k < 4; k++) for (let i = 0; i < 8; i++) for (let f = -5; f <= 5; f++) {
      const a = new THREE.Vector3(f * 3.35, YM + i * MH, W1 + 0.12), b = new THREE.Vector3(f * 3.95, YM + (i + 1) * MH - 1.9, WT + 0.12), d = b.clone().sub(a), m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), new THREE.Vector3(1, d.length(), 1))
      put(fin, new THREE.Matrix4().makeRotationY((k * Math.PI) / 2).multiply(m), i + 1)
    }
    // lantern + segmented spire
    const pts: [number, number][] = [[7.4, 439], [7.8, 441], [6.6, 443.5], [7, 446.5], [4.2, 448.6], [3.2, 449]]
    for (let i = 0; i < 10; i++) { const y = 449 + i * 4.4, r = 2.9 * (1 - i * 0.075); pts.push([r * 0.78, y], [r, y + 1.6], [r, y + 2.9], [r * 0.72, y + 4.1]) }
    pts.push([0.62, 493.4], [0.5, 500], [0.22, 508], [0, 508])
    put(weld(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 28)), new THREE.Matrix4(), 10)
    const orn = new THREE.Mesh(mergeGeometries(geos)!, metal); this.group.add(orn)

    // aircraft warning light
    const sm = new THREE.SpriteMaterial({ color: new THREE.Color(9, 0.35, 0.2), map: glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
    this.beacon = new THREE.Sprite(sm); this.beacon.position.y = 508.6; this.beacon.scale.setScalar(5); this.group.add(this.beacon)
  }
  setAll(c: [number, number, number], k = 1) { for (const m of this.mod) m.set(c[0] * k, c[1] * k, c[2] * k) }
  update() { (this.beacon.material as THREE.SpriteMaterial).opacity = Math.pow(Math.max(0, Math.sin(U.uTime.value * 2.4)), 6) }
}
let _g: THREE.Texture | null = null
export function glowTex() {
  if (_g) return _g
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.55)'); g.addColorStop(0.5, 'rgba(255,255,255,.09)'); g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return (_g = new THREE.CanvasTexture(c))
}
