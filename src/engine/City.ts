import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { patchLit, U, rng, sstep, clamp, GLSL_HASH, NL } from './shared'
import { LAYER_MAIN, LodField, type Wedge } from './Lod'

interface CityData { b: number[][]; roads: number[][]; green: number[][]; water: number[][]; trees: number[]; lamps: number[]; terrain: { x0: number; z0: number; step: number; nx: number; nz: number; e: number[] } | null }
const ROT = (-1.08 * Math.PI) / 180, CX = 31.3, CZ = 3.6
const G0 = -1400, GN = 1400, GS = 2 // collision raster

export class City {
  group = new THREE.Group()
  private fields: LodField[] = []
  /** picks detail levels for street furniture and trees around the camera */
  lod(w: Wedge) { for (const f of this.fields) f.update(w) }
  /** 0 free, 1 solid, 2 water */
  grid = new Uint8Array(GN * GN)
  private data!: CityData
  private hf: Float32Array | null = null
  walkable: { x: number; z: number }[] = []

  async load() {
    this.data = await (await fetch(import.meta.env.BASE_URL + 'data/city.json')).json()
    this.prepTerrain()
  }
  private prepTerrain() {
    const t = this.data.terrain; if (!t) return
    const s = new Float32Array(t.nx * t.nz)
    for (let j = 0; j < t.nz; j++) for (let i = 0; i < t.nx; i++) {
      let a = 0, w = 0
      for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const x = clamp(i + p, 0, t.nx - 1), y = clamp(j + q, 0, t.nz - 1), k = p || q ? 0.35 : 1.6; a += t.e[y * t.nx + x] * k; w += k }
      const e = a / w; s[j * t.nx + i] = Math.max(0, e - 20) * sstep(21, 46, e)
    }
    this.hf = s
  }
  height(x: number, z: number): number {
    const t = this.data.terrain, s = this.hf; if (!t || !s) return 0
    const c = Math.cos(-ROT), q = Math.sin(-ROT), X = x * c - z * q + CX, Z = x * q + z * c + CZ
    const u = clamp((X - t.x0) / t.step, 0, t.nx - 1.001), v = clamp((Z - t.z0) / t.step, 0, t.nz - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j
    const H = (a: number, b: number) => s[clamp(b, 0, t.nz - 1) * t.nx + clamp(a, 0, t.nx - 1)]
    const cr = (p0: number, p1: number, p2: number, p3: number, k: number) => p1 + 0.5 * k * (p2 - p0 + k * (2 * p0 - 5 * p1 + 4 * p2 - p3 + k * (3 * (p1 - p2) + p3 - p0)))
    const r = [-1, 0, 1, 2].map((b) => cr(H(i - 1, j + b), H(i, j + b), H(i + 1, j + b), H(i + 2, j + b), f))
    const h = Math.max(0, cr(r[0], r[1], r[2], r[3], g))
    return h < 0.5 ? 0 : h
  }
  cell(x: number, z: number) { const i = Math.floor((x - G0) / GS), j = Math.floor((z - G0) / GS); return i < 0 || j < 0 || i >= GN || j >= GN ? 0 : this.grid[j * GN + i] }
  private raster(poly: number[], val: number, pad = 0) {
    let z0 = 1e9, z1 = -1e9; for (let i = 1; i < poly.length; i += 2) { z0 = Math.min(z0, poly[i]); z1 = Math.max(z1, poly[i]) }
    for (let j = Math.max(0, Math.floor((z0 - G0) / GS)); j <= Math.min(GN - 1, Math.floor((z1 - G0) / GS)); j++) {
      const z = G0 + (j + 0.5) * GS, xs: number[] = []
      for (let i = 0, k = poly.length - 2; i < poly.length; k = i, i += 2) { const a = poly[i + 1], b = poly[k + 1]; if (a > z !== b > z) xs.push(poly[i] + ((z - a) / (b - a)) * (poly[k] - poly[i])) }
      xs.sort((a, b) => a - b)
      for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.floor((xs[q] - pad - G0) / GS)); i <= Math.min(GN - 1, Math.floor((xs[q + 1] + pad - G0) / GS)); i++) this.grid[j * GN + i] = val
    }
  }
  build() { this.buildings(); this.ground(); this.trees(); this.lamps(); this.props() }

  // ---------------------------------------------------------------- buildings
  private buildings() {
    const R = rng(77)
    // split into blocks so that everything behind the visitor can be skipped; the outer city goes by compass sector
    type Chunk = { P: number[]; N: number[]; UV: number[]; A: number[]; I: number[]; far: boolean }
    const chunks = new Map<string, Chunk>(); let P: number[] = [], Nn: number[] = [], UV: number[] = [], A: number[] = [], I: number[] = []
    const enter = (x: number, z: number) => { const far = Math.hypot(x, z) > 2350, k = far ? 'f' + Math.floor((Math.atan2(z, x) / 6.28319 + 0.5) * 12) : Math.floor(x / 700) + ',' + Math.floor(z / 700); let c = chunks.get(k); if (!c) chunks.set(k, (c = { P: [], N: [], UV: [], A: [], I: [], far })); ({ P, N: Nn, UV, A, I } = c) }
    const boxes: { x: number; y: number; z: number; sx: number; sy: number; sz: number; r: number; k: number }[] = []
    const beacons: number[] = []
    const wall = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, cx: number, cz: number, t: number, seed: number, st: number, h: number, u0: number) => {
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) return
      const nx = (bz - az) / L, nz = -(bx - ax) / L
      const a2x = cx + (ax - cx) * t, a2z = cz + (az - cz) * t, b2x = cx + (bx - cx) * t, b2z = cz + (bz - cz) * t
      const o = P.length / 3; P.push(ax, y0, az, b2x, y1, b2z, bx, y0, bz, a2x, y1, a2z); I.push(o, o + 1, o + 2, o, o + 3, o + 1)
      for (let i = 0; i < 4; i++) { Nn.push(nx, 0, nz); A.push(seed, st, h, 0) }
      UV.push(u0, y0, u0 + L, y1, u0 + L, y0, u0, y1)
    }
    const add = (pts: number[], h: number, min: number, st: number, flag: number, seed: number, by: number) => {
      const n = pts.length / 2; let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += pts[i * 2] / n; cz += pts[i * 2 + 1] / n }
      enter(cx, cz)
      const t = flag ? 0.62 : 1; let u = 0
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; wall(pts[i * 2], pts[i * 2 + 1], pts[j * 2], pts[j * 2 + 1], by + min, by + h, cx, cz, t, seed, st, h, u); u += Math.hypot(pts[j * 2] - pts[i * 2], pts[j * 2 + 1] - pts[i * 2 + 1]) }
      const v2 = Array.from({ length: n }, (_, i) => new THREE.Vector2(cx + (pts[i * 2] - cx) * t, cz + (pts[i * 2 + 1] - cz) * t))
      const o = P.length / 3; for (const v of v2) { P.push(v.x, by + h, v.y); Nn.push(0, 1, 0); UV.push(v.x, v.y); A.push(seed, st, h, 1) }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v2, [])) I.push(o + a, o + b, o + c)
      return [cx, cz]
    }
    this.data.b.forEach((d, idx) => {
      const pts = d.slice(4).map((v) => v / 10), h = d[0] / 10, min = d[1] / 10
      const by = this.height(pts[0], pts[1]); const c = add(pts, h, min, d[2], d[3], (idx * 0.6180339) % 1, by)
      if (min < 3) this.raster(pts, 1)
      const dist = Math.hypot(c[0], c[1])
      if (h > 88 && !d[3]) beacons.push(c[0], by + h + 3, c[1])
      if (dist < 1500 && min < 1) { // rooftop clutter: water tanks, stair heads, AC plant
        let a = 0; const n = pts.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1] } a = Math.abs(a / 2)
        if (a > 60 && a < 6000) for (let q = 0; q < Math.min(6, 1 + a / 160); q++) { const i = (R() * n) | 0, f = 0.25 + R() * 0.5, x = pts[i * 2] + (c[0] - pts[i * 2]) * f, z = pts[i * 2 + 1] + (c[1] - pts[i * 2 + 1]) * f, k = d[2] < 1 && R() < 0.5 ? 1 : 0; boxes.push({ x, y: by + h, z, sx: k ? 1.1 : 2 + R() * 3.5, sy: k ? 2.2 : 1.6 + R() * 2.2, sz: k ? 1.1 : 2 + R() * 3, r: R() * 6.28, k }) }
      }
    })
    // the city beyond the surveyed area
    for (let i = 0; i < 9000; i++) {
      const a = R() * 6.283, r = 2350 + Math.pow(R(), 0.7) * 5200, x = Math.cos(a) * r, z = Math.sin(a) * r
      if (z > 900 && x > -1200 || x > 2600 && z > -800) continue
      if (this.height(x, z) > 2) continue
      const w = 9 + R() * 22, l = 9 + R() * 26, h = R() < 0.06 ? 40 + R() * 70 : 11 + R() * 20, rr = R() < 0.7 ? 0.02 : R() * 1.5, c = Math.cos(rr), s = Math.sin(rr)
      add([[-w, -l], [w, -l], [w, l], [-w, l]].flatMap(([p, q]) => [x + p * c - q * s, z + p * s + q * c]), h, 0, h > 45 ? 1 : 0, 0, R(), 0)
    }
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: THREE.DoubleSide })
    patchLit(m, {
      key: 'bld', vert: 'attribute vec4 aB; varying vec4 vB; varying vec2 vF; varying vec3 vNW;', vertMain: 'vB=aB; vF=uv; vNW=normal;',
      frag: `varying vec4 vB; varying vec2 vF; varying vec3 vNW; float gWin;
        /* interior mapping: ray-march one room box behind the pane so windows have real depth */
        vec3 roomRay(vec2 p,vec2 sz,float D,out vec3 h){ vec3 V=vWP-cameraPosition; vec3 N=normalize(vNW); vec3 T=vec3(-N.z,0.,N.x); vec3 d=vec3(dot(V,T),V.y,max(-dot(V,N),1e-3)); vec3 t=vec3(((d.x>0.?sz.x:0.)-p.x)/(abs(d.x)<1e-4?1e-4:d.x),((d.y>0.?sz.y:0.)-p.y)/(abs(d.y)<1e-4?1e-4:d.y),D/d.z); float m=min(t.x,min(t.y,t.z)); h=vec3(p,0.)+d*m; return vec3(m==t.x,m==t.y,m==t.z); }
        vec3 room(vec2 p,vec2 sz,float D,float s,vec3 lc,float office){ vec3 h; vec3 f=roomRay(p,sz,D,h); vec3 wall=mix(vec3(.62,.58,.5),vec3(.5,.55,.58),office); wall=mix(wall,wall*vec3(1.,.8,.62),step(.6,h11(s*57.)));
          vec3 lp=vec3(sz.x*.5,sz.y-.25,D*.45); float ld=length((h-lp)*vec3(.8,1.,.8)); vec3 c=wall/(.45+ld*ld*.32);
          if(f.y>.5){ if(h.y>sz.y*.5){ vec2 g=office>.5?abs(fract(vec2(h.x/1.5,h.z/2.))-.5):vec2(length(h.xz-lp.xz)*.7,0.); float lmp=office>.5?step(g.x,.38)*step(g.y,.11):smoothstep(.34,.28,g.x); c=c*.7+lmp*3.2; } else c*=mix(vec3(.45,.3,.2),vec3(.35),office); }
          if(f.z>.5||f.x>.5){ float u=f.z>.5?h.x:h.z; float fh=h21(vec2(floor(u*1.4),s*91.)); float furn=step(h.y,.5+1.5*fh*step(.35,fh)); c=mix(c,c*mix(vec3(.3,.2,.14),vec3(.5+.5*cos(6.28*(fh+vec3(0.,.3,.6)))),.25),furn*.8); float pic=step(.72,h21(vec2(floor(u*.8),s*37.)))*step(abs(h.y-1.75),.32)*step(abs(fract(u*.8)-.5),.3); c=mix(c,vec3(.2,.25,.3),pic*.8); }
          return c*lc; }
         float gRoof; vec2 gId; vec2 gF; vec2 gC; float gFar;
        float boxm(vec2 f,vec2 lo,vec2 hi,vec2 a){ vec2 q=smoothstep(lo-a,lo+a,f)*(1.-smoothstep(hi-a,hi+a,f)); return q.x*q.y; }`,
      fragColor: `{ float sd=vB.x, st=vB.y; gRoof=vB.w;
        gC=st<.5?vec2(3.4,3.2):st<1.5?vec2(3.1,3.2):st<2.5?vec2(1.6,4.):st<3.5?vec2(5.,5.):vec2(4.2,3.9);
        vec2 q=vF/gC; gId=floor(q); gF=fract(q); vec2 a=fwidth(q)*.7+1e-4; gFar=smoothstep(.35,1.,max(a.x,a.y));
        vec2 lo=st<.5?vec2(.14,.3):st<1.5?vec2(.12,.22):st<2.5?vec2(.05,.27):st<3.5?vec2(.03,.12):vec2(.12,.28), hi=st<.5?vec2(.86,.8):st<1.5?vec2(.88,.86):st<2.5?vec2(.95,.9):st<3.5?vec2(.97,.9):vec2(.88,.82);
        vec2 ar=hi-lo; gWin=mix(boxm(gF,lo,hi,a),ar.x*ar.y,gFar)*(1.-gRoof);
        vec3 w=st<.5?mix(vec3(.36,.33,.29),vec3(.42,.4,.38),fract(sd*7.3)):st<1.5?mix(vec3(.44,.4,.35),vec3(.3,.27,.25),fract(sd*5.1)):st<2.5?mix(vec3(.2,.23,.25),vec3(.33,.33,.33),fract(sd*3.7)):st<3.5?vec3(.42,.41,.39):mix(vec3(.38,.29,.23),vec3(.46,.44,.4),fract(sd*4.9));
        if(st<.5&&fract(sd*13.)<.3) w=mix(w,vec3(.34,.2,.16),.6);
        // rain streaks & grime of the Taipei climate
        float gr=fbm2(vec2(vF.x*.55,vF.y*.06)+sd*50.); w*=mix(.62,1.08,gr); float tile=st<1.5?mix(.93+.1*h21(floor(vF*vec2(4.,9.))),1.,gFar):1.; w*=tile;
        if(st<.5){ float bars=smoothstep(.35,.5,abs(fract(vF.x*3.4)-.5))*(1.-smoothstep(.3,.5,fwidth(vF.x*3.4)))*step(.45,fract(sd*17.+gId.x*.37)); w=mix(w,w*.7,bars*gWin); }
        vec3 roof=mix(vec3(.16,.16,.155),st<.5?vec3(.12,.17,.14):vec3(.22,.21,.2),fract(sd*9.))*mix(.7,1.1,vn2(vF*.4));
        diffuseColor.rgb=mix(mix(w,vec3(.025,.032,.036),gWin),roof,gRoof); }`,
      fragRough: 'roughnessFactor=mix(mix(.82,.09,gWin*(1.-gFar*.6)),.9,gRoof);',
      fragNormal: 'normal=normalize(normal+(viewMatrix*vec4((h21(gId+3.)-.5)*.02,(h21(gId+7.)-.5)*.03,(h21(gId+11.)-.5)*.02,0.)).xyz*gWin*(1.-gFar));',
      fragEmissive: `if(gRoof<.5){ float sd=vB.x,st=vB.y; float hr=vF.y;
        float pr=st<.5?.24:st<1.5?.3:st<2.5?.13+.5*step(.86,h11(gId.y+sd*91.)):st<3.5?.4:.08;
        vec2 rid=st>1.5&&st<2.5?vec2(floor(gId.x/(2.+floor(3.*h21(vec2(gId.y,sd*57.))))),gId.y):gId; float on=step(1.-pr,h21(rid+sd*vec2(311.,177.))); vec3 warm=mix(vec3(1.,.62,.3),vec3(1.,.83,.6),h21(rid*1.3+sd*9.)), cool=vec3(.78,.92,1.);
        float isC=step(st>1.5&&st<2.5?.45:.72,h21(rid*.7+sd*33.)); vec3 lc=mix(warm,cool,isC); if(st<.5&&h21(gId+sd*71.)>.975) lc=vec3(.3,.45,1.);
        float shade=mix((.22+.95*gF.y*gF.y)*(.55+.6*h21(gId+floor(gF.x*2.)+sd))*(1.-.45*step(.55,h21(gId*1.9+sd))*step(gF.y,.3+.5*h21(gId*5.+sd))),.5,gFar);
        float ex=mix(on,pr,gFar*.85)*gWin*shade*(st<2.5?.75:.9)*(.4+.9*h21(gId*2.1+sd));
        vec3 e=lc*ex; float near=1.-smoothstep(.02,.14,max(fwidth(vF.x),fwidth(vF.y)));
        if(near>.01&&on>.5){ float cu=h21(gId*3.1+sd*5.); vec2 rp=gF*gC; vec3 rm=room(rp,gC,st>1.5?7.:4.2,h21(gId+sd*3.),lc,step(1.5,st)); 
          float cw=st<1.5?.16+.5*cu*cu:.0; float ed=min(gF.x,1.-gF.x)*2.; float cur=smoothstep(cw+.02,cw-.02,ed); float fold=.72+.28*sin(vF.x*46.+3.*vn2(vec2(vF.x*4.,1.))); vec3 cc=lc*mix(vec3(.75,.68,.55),vec3(.6,.62,.66),step(.5,fract(cu*7.)))*fold*(.5+.3*gF.y); rm=mix(rm,cc,cur); if(st<1.5&&cu>.72) rm=cc; if(st>1.5&&cu>.6){ float bl=.55+.45*step(.35,fract(vF.y*14.)); rm=mix(rm,lc*.75*bl,step(1.-fract(cu*5.)*.8,gF.y)); }
          float fr=1.-step(abs(fract(gF.x*2.)-.5),.47)*step(.03,abs(gF.y-.52)); if(st<1.5) rm*=1.-fr*.85; e=mix(e,rm*gWin*.85*(.5+.7*h21(gId*2.1+sd)),near); }
        // street level: shop fronts and arcades
        if(hr<4.2&&st!=1.){ float sh=floor(vF.x/6.); float hs=h21(vec2(sh,sd*431.)); float open=step(st>2.5&&st<3.5?.1:.62,hs); vec3 sc=mix(vec3(1.,.8,.55),vec3(.85,.95,1.),h21(vec2(sh,sd*77.))); float fx=fract(vF.x/6.); float pane=smoothstep(.03,.05,fx)*smoothstep(.97,.95,fx)*smoothstep(.25,.4,hr)*smoothstep(3.1,3.,hr);
          vec3 rm=room(vec2(fx*6.,hr),vec2(6.,3.3),8.,hs,vec3(1.),1.)*.55; rm=mix(rm,vec3(.5+.3*vn2(vec2(vF.x*.7,hr)+sd*9.)),1.-near); float fr=step(.485,abs(fract(fx*4.)-.5))*near; e=sc*open*pane*rm*(1.-fr*.8)*1.35;
          float shut=(1.-open)*pane; e+=vec3(.012)*shut*(.6+.4*sin(hr*62.)); float sg=smoothstep(3.2,3.25,hr)*smoothstep(4.1,4.05,hr)*open; vec3 sgc=pow(.5+.5*cos(6.283*(h21(vec2(sh,sd*13.))+vec3(0.,.33,.67))),vec3(1.6)); vec2 gq=vec2(fract(vF.x*1.35),(hr-3.35)/.6); float gi=floor(vF.x*1.35); float gl=step(.25,h21(vec2(gi,sh+sd*5.)))*step(.8,fx*6.)*step(fx*6.,5.2); vec2 k=floor(gq*vec2(5.,5.)); float glyph=step(.42,h21(k+vec2(gi*3.,sh*7.+sd*90.)))*step(.12,gq.x)*step(gq.x,.9)*step(0.,gq.y)*step(gq.y,1.)*gl; e+=mix(sgc*.55,vec3(1.1),glyph*near)*sg; }
        // crown lighting on the tall towers
        if(vB.z>90.){ float top=vB.z-hr; vec3 cc=mix(vec3(.9,.8,.6),.5+.5*cos(6.283*(sd*5.+vec3(0.,.33,.67))),.45); e+=cc*(smoothstep(7.,5.,top)*.55+exp(-top/16.)*.10); }
        totalEmissiveRadiance+=e*.62; }`,
    })
    for (const c of chunks.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(c.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(c.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(c.UV, 2)); g.setAttribute('aB', new THREE.Float32BufferAttribute(c.A, 4)); g.setIndex(c.I)
      const mesh = new THREE.Mesh(g, m); if (c.far) mesh.layers.set(LAYER_MAIN); this.group.add(mesh)
    }

    const bg = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), tank = (n: number) => new THREE.CylinderGeometry(0.8, 0.8, 1, n).translate(0, 0.5, 0)
    const bm = patchLit(new THREE.MeshStandardMaterial({ color: 0x55585a, roughness: 0.8 }), { key: 'plain' }), cm = patchLit(new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.28, metalness: 0.95 }), { key: 'plain' })
    const d = new THREE.Object3D()
    for (const k of [0, 1]) {
      const M = boxes.filter((b) => b.k === k).map((b) => { d.position.set(b.x, b.y, b.z); d.rotation.set(0, b.r, 0); d.scale.set(b.sx, b.sy, b.sz); d.updateMatrix(); return d.matrix.clone() })
      const f = new LodField(k ? [tank(12), tank(5)] : [bg], k ? [110, 900] : [2200], k ? cm : bm, M, { radius: 5, height: 5, mirrorLast: 0 }); this.fields.push(f); this.group.add(f.group)
    }
    const beg = new THREE.BufferGeometry(); beg.setAttribute('position', new THREE.Float32BufferAttribute(beacons, 3))
    this.group.add(new THREE.Points(beg, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'uniform float uTime; varying float v; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; v=pow(max(0.,sin(uTime*2.1+position.x)),8.); gl_PointSize=clamp(5200./-mv.z,3.,16.); }',
      fragmentShader: 'varying float v; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vec3(5.,.18,.08)*exp(-r*r*5.)*v,1.); }' })))
  }

  // ---------------------------------------------------------------- ground
  private ground() {
    // street-lamp irradiance baked into a top-down map
    const S = 2048, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d')!, L = 2800, px = (v: number) => ((v + 1400) / L) * S
    g.fillStyle = 'rgb(13,12,11)'; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'lighter'
    const lamp = (x: number, z: number, r: number, c: string) => { const X = px(x), Y = px(z), q = (r / L) * S, a = g.createRadialGradient(X, Y, 0, X, Y, q); a.addColorStop(0, c); a.addColorStop(0.35, c.replace(/[\d.]+\)$/, (m) => parseFloat(m) * 0.38 + ')')); a.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); g.fillStyle = a; g.fillRect(X - q, Y - q, q * 2, q * 2) }
    this.lampPts = []
    const R = rng(5)
    for (const r of this.data.roads) {
      const k = r[0], w = r[1] / 10, p = r.slice(5).map((v) => v / 10); if (k > 9) { if (k === 10) for (let i = 0; i + 3 < p.length; i += 2) if (R() < 0.35) lamp(p[i], p[i + 1], 14, 'rgba(255,214,160,0.3)'); continue }
      const sp = k < 5 ? 30 : 26; let acc = R() * sp, sd = 1
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz); if (l < 0.1) continue
        while (acc < l) { const f = acc / l, o = w / 2 + 1.1, x = p[i] + dx * f - (dz / l) * o * sd, z = p[i + 1] + dz * f + (dx / l) * o * sd; sd = -sd; acc += sp
          if (Math.abs(x) < 1390 && Math.abs(z) < 1390) { const warm = k < 5 ? 0 : R() < 0.5 ? 1 : 0; lamp(x, z, k < 5 ? 30 : 21, warm ? 'rgba(255,184,104,0.42)' : 'rgba(255,232,200,0.5)'); if (this.cell(x, z) === 0 && r[4] === 0) this.lampPts.push([x, z, Math.atan2(dz / l * sd, -dx / l * sd), k < 5 ? 1 : 0]) } }
        acc -= l
      }
    }
    // spill from malls and plazas
    for (const [x, z, r] of [[-30, -120, 90], [180, -560, 130], [60, -420, 110], [-213, -453, 90], [250, -110, 80], [0, 60, 70]]) lamp(x, z, r, 'rgba(255,226,190,0.42)')
    const lt = new THREE.CanvasTexture(cv); lt.flipY = false; lt.colorSpace = THREE.SRGBColorSpace; lt.generateMipmaps = true; lt.minFilter = THREE.LinearMipmapLinearFilter; U.uLamp.value = lt

    // land-use mask: R grass, G water, B paving type
    const mc = document.createElement('canvas'); mc.width = mc.height = 4096; const m = mc.getContext('2d')!, mp = (v: number) => ((v + 1400) / L) * 4096
    m.fillStyle = '#000'; m.fillRect(0, 0, 4096, 4096)
    const fill = (p: number[], c: string) => { m.fillStyle = c; m.beginPath(); for (let i = 0; i < p.length; i += 2) m.lineTo(mp(p[i]), mp(p[i + 1])); m.closePath(); m.fill() }
    for (const q of this.data.green) fill(q.slice(1).map((v) => v / 10), q[0] === 1 ? 'rgb(0,0,160)' : 'rgb(255,0,0)')
    for (const r of this.data.roads) if (r[0] === 10 || r[0] === 11 || r[0] === 9) { m.strokeStyle = 'rgb(0,0,60)'; m.lineWidth = ((r[1] / 10) / L) * 4096; m.beginPath(); const p = r.slice(5); for (let i = 0; i < p.length; i += 2) m.lineTo(mp(p[i] / 10), mp(p[i + 1] / 10)); m.stroke() }
    for (const w of this.data.water) { const p = w.map((v) => v / 10); fill(p, 'rgb(0,255,0)'); this.raster(p, 2) }
    const mt = new THREE.CanvasTexture(mc); mt.flipY = false; mt.anisotropy = 8; mt.generateMipmaps = true; mt.minFilter = THREE.LinearMipmapLinearFilter

    const REFL = `uniform sampler2D uReflect; uniform mat4 uReflMat; uniform float uReflOn,uRain,uReflLod;
      vec3 refl(vec3 p,vec2 n,float lod){ if(uReflOn<.5) return vec3(0.); lod=max(lod+uReflLod,0.); vec4 q=uReflMat*vec4(p,1.); vec2 u=q.xy/q.w+n; vec3 c=vec3(0.); float s=.012+.02*lod; c+=textureLod(uReflect,u,lod).rgb*.34; c+=textureLod(uReflect,u+vec2(0.,s*.5),lod+.5).rgb*.22; c+=textureLod(uReflect,u-vec2(0.,s*.5),lod+.5).rgb*.22; c+=textureLod(uReflect,u+vec2(0.,s*1.3),lod+1.).rgb*.11; c+=textureLod(uReflect,u-vec2(0.,s*1.3),lod+1.).rgb*.11; return c*uReflOn; }
      vec2 ripple(vec2 p,float t){ vec2 r=vec2(0.); for(int k=0;k<3;k++){ vec2 q=p*(1.6+.7*float(k))+float(k)*7.3; vec2 i=floor(q),f=fract(q)-.5; float h=h21(i); float a=fract(t*1.1+h); vec2 o=(vec2(h21(i+3.),h21(i+9.))-.5)*.5; vec2 d=f-o; float l=length(d); r+=d/(l+1e-3)*sin((l-a*.45)*60.)*exp(-abs(l-a*.45)*24.)*(1.-a); } return r; }`
    const RU = { uReflect: U.uReflect, uReflMat: U.uReflMat, uReflOn: U.uReflOn, uReflLod: U.uReflLod, uRain: U.uRain }
    const wetEm = `{ vec3 V=normalize(cameraPosition-vWP); float d=length(cameraPosition-vWP); float NV=max(V.y,.0); float fr=.03+.97*pow(1.-NV,5.);
        float pud=uWet>.01?smoothstep(.5,.64,fbm2(vWP.xz*.16)+uWet*.07)*uWet:0.; vec2 rn=d<260.&&pud<.99?(vec2(fbm2(vWP.xz*3.),fbm2(vWP.zx*3.+9.))-.5)*(1.-pud):vec2(0.);
        vec2 rp=uRain>.01&&d<90.?ripple(vWP.xz*1.4,uTime)*uRain*exp(-d*.06):vec2(0.);
        float wt=mix(.10,mix(.62,1.,pud),uWet)*gRef; totalEmissiveRadiance+=refl(vWP,rn*.03/(1.+d*.03)+rp*.012,mix(mix(4.4,2.6,uWet),.6,pud))*fr*wt*1.25; }`
    // terrain + ground plane (fine near the centre)
    const N = 220, half = 7000, pos: number[] = [], ix: number[] = [], warp = (t: number) => Math.sign(t) * (Math.abs(t) * 1400 + Math.pow(Math.abs(t), 4) * (half - 1400))
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = warp((i / N) * 2 - 1), z = warp((j / N) * 2 - 1); pos.push(x, this.height(x, z), z) }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; ix.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2) }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setIndex(ix); gg.computeVertexNormals()
    const gm = patchLit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), {
      key: 'ground', uniforms: { uMask: { value: mt }, ...RU }, frag: REFL + 'uniform sampler2D uMask; float gRef; float gWat; vec2 wn;',
      fragColor: `{ vec2 mu=(vWP.xz+1400.)/2800.; vec4 mk=all(greaterThan(mu,vec2(0.)))&&all(lessThan(mu,vec2(1.)))?texture2D(uMask,mu):vec4(0.); float hill=smoothstep(2.,14.,vWP.y); float grass=max(smoothstep(.35,.65,mk.r),hill); gWat=smoothstep(.4,.6,mk.g)*(1.-hill);
        float d=length(cameraPosition-vWP); float n=fbm2(vWP.xz*.35), nf=mix(vn2(vWP.xz*9.),.5,smoothstep(20.,80.,d));
        vec2 tl=vWP.xz/vec2(.6,.6); vec2 tf=abs(fract(tl)-.5); float ta=fwidth(tl.x)+fwidth(tl.y); float jt=smoothstep(.5-.02-ta,.5,max(tf.x,tf.y))*(1.-smoothstep(.15,.5,ta));
        vec3 pave=mix(vec3(.19,.18,.17),vec3(.26,.245,.23),mix(h21(floor(tl)),.5,smoothstep(.2,.6,ta)))*mix(.75,1.1,n)*(1.-.22*jt); if(mk.b>.45&&mk.r<.3) pave=vec3(.05,.12,.09); 
        vec3 gr=mix(vec3(.018,.035,.012),vec3(.05,.075,.022),n)*(.55+.9*nf); gr=mix(gr,vec3(.008,.017,.007)*(.6+n),hill);
        diffuseColor.rgb=mix(mix(pave,gr,grass),vec3(.004,.008,.009),gWat)*mix(1.,.55,uWet*(1.-grass)*(1.-gWat)); gRef=(1.-grass*.93)*(1.-gWat);
        wn=gWat<.01?vec2(0.):(vec2(fbm2(vWP.xz*.8+uTime*.35),fbm2(vWP.zx*.8-uTime*.3))-.5)+(vec2(vn2(vWP.xz*3.+uTime*.9),vn2(vWP.zx*3.1-uTime*.8))-.5)*.4; }`,
      fragRough: 'roughnessFactor=mix(mix(.88,.35,uWet*gRef),.05,gWat);',
      fragEmissive: `if(gWat>.01){ vec3 V=normalize(cameraPosition-vWP); float d=length(cameraPosition-vWP); float fr=.03+.97*pow(1.-max(V.y,0.),4.); vec2 rp=uRain>.01&&d<180.?ripple(vWP.xz*1.2,uTime)*uRain*exp(-d*.03):vec2(0.); totalEmissiveRadiance+=refl(vWP,wn*vec2(.02,.075)/(1.+d*.012)+rp*.02,1.5)*fr*gWat*.85; }
      if(gRef>.05&&vWP.y<1.&&uReflOn>.5)` + wetEm,
    })
    const gmesh = new THREE.Mesh(gg, gm); gmesh.layers.set(1); gmesh.receiveShadow = false; gmesh.renderOrder = -2; this.group.add(gmesh)

    // roads
    const RP: number[] = [], RU2: number[] = [], RA: number[] = []
    for (const r of this.data.roads) {
      const k = r[0]; if (k > 8) continue
      const w = r[1] / 10 / 2, p = r.slice(5).map((v) => v / 10), n = p.length / 2; let len = 0; const ls = [0]; for (let i = 1; i < n; i++) { len += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); ls.push(len) }
      const el = r[4] * 6.5, side: number[][] = []
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1; side.push([-dz / l, dx / l]) }
      const lanes = r[2] || (k < 3 ? 4 : k < 5 ? 2 : 0), y0 = 0.025 + (8 - k) * 0.006
      for (let i = 0; i + 1 < n; i++) {
        const q = [i, i + 1].flatMap((j) => [-1, 1].map((s) => [p[j * 2] + side[j][0] * w * s, el * sstep(0, 60, Math.min(ls[j], len - ls[j]) + (len < 130 ? 60 : 0)) + y0 + this.height(p[j * 2], p[j * 2 + 1]), p[j * 2 + 1] + side[j][1] * w * s, s, ls[j]]))
        for (const t of [0, 1, 2, 2, 1, 3]) { const v = q[t]; RP.push(v[0], v[1], v[2]); RU2.push(v[3], v[4]); RA.push(w, lanes, r[3], len) }
      }
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(RP, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(RU2, 2)); rg.setAttribute('aR', new THREE.Float32BufferAttribute(RA, 4)); rg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(RP.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    const rm = patchLit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), {
      key: 'road', uniforms: RU, vert: 'attribute vec4 aR; varying vec4 vR; varying vec2 vF;', vertMain: 'vR=aR; vF=uv;', frag: REFL + 'varying vec4 vR; varying vec2 vF; float gRef;',
      fragColor: `{ float x=vF.x*vR.x, s=vF.y; float d=length(cameraPosition-vWP); float gn=mix(vn2(vWP.xz*26.),.5,smoothstep(8.,40.,d)); vec3 a=vec3(.052,.052,.055)*mix(.7,1.25,fbm2(vWP.xz*.22))*(.7+.6*gn);
        float ed=min(s,vR.w-s); float ax=fwidth(x)+.004; float mark=0.; float wm=(.55+.45*vn2(vWP.xz*4.));
        if(vR.y>.5&&vR.w>26.){ float vis=smoothstep(9.,10.,ed); float lw=(2.*vR.x-1.)/vR.y; float lx=x+vR.x-.5; float li=abs(fract(lx/lw+.5)-.5)*lw; float idx=floor(lx/lw+.5); float inner=step(.5,idx)*step(idx,vR.y-.5);
          float dash=step(fract(s/10.),.4); float cen=(vR.z<.5&&abs(idx-vR.y*.5)<.1)?1.:0.; mark=smoothstep(.075+ax,.075-ax,li)*inner*mix(dash,0.,cen)*vis; float cy=(smoothstep(.06+ax,.06-ax,abs(abs(x)-.14)))*step(vR.z,.5)*step(abs(mod(vR.y,2.)),.1)*vis; 
          a=mix(a,vec3(.62,.44,.06)*wm,cy*.9); float edge=smoothstep(.07+ax,.07-ax,abs(abs(x)-vR.x+.45))*vis; mark=max(mark,edge*.8);
          float zb=smoothstep(3.6,3.8,ed)*(1.-smoothstep(7.6,7.8,ed)); float st=smoothstep(.22,.28,abs(fract(x/1.0)-.5)); mark=max(mark,zb*st*step(abs(x),vR.x-.6)); mark=max(mark,smoothstep(8.5,8.55,ed)*(1.-smoothstep(8.9,8.95,ed))*step(abs(x),vR.x-.5)); }
        a=mix(a,vec3(.62)*wm,mark*.92); diffuseColor.rgb=a*mix(1.,.6,uWet); gRef=1.; }`,
      fragRough: 'roughnessFactor=mix(.8,.3,uWet);', fragEmissive: wetEm,
    })
    const rmesh = new THREE.Mesh(rg, rm); rmesh.layers.set(1); rmesh.frustumCulled = false; rmesh.renderOrder = -1; this.group.add(rmesh)
  }
  lampPts: number[][] = []

  private lamps() {
    const pole = (n: number, open: boolean) => mergeGeometries([new THREE.CylinderGeometry(0.07, 0.12, 9, n, 1, open).translate(0, 4.5, 0), new THREE.CylinderGeometry(0.05, 0.06, 2.2, Math.max(3, n - 1), 1, open).rotateZ(Math.PI / 2 - 0.12).translate(1.05, 9.05, 0), new THREE.BoxGeometry(0.8, 0.1, 0.3).translate(2.2, 9.14, 0)])!
    const pm = patchLit(new THREE.MeshStandardMaterial({ color: 0x3c4246, roughness: 0.5, metalness: 0.7 }), { key: 'plain' }), hm = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.3, 3.3) })
    const near = this.lampPts.filter((p) => Math.hypot(p[0], p[1]) < 1300), d = new THREE.Object3D()
    const M = near.map((p) => { d.position.set(p[0], this.height(p[0], p[1]), p[1]); d.rotation.y = -p[2]; const s = p[3] ? 1 : 0.72; d.scale.setScalar(s); d.updateMatrix(); return d.matrix.clone() })
    const f = new LodField([pole(7, false), pole(3, true)], [70, 1400], pm, M, { radius: 4, height: 10 }), hd = new LodField([new THREE.BoxGeometry(0.7, 0.04, 0.24).translate(2.2, 9.07, 0)], [], hm, M, { radius: 4, height: 10 })
    this.fields.push(f, hd); this.group.add(f.group, hd.group)
  }
  // ---------------------------------------------------------------- trees
  private trees() {
    const R = rng(9), list: number[][][] = [[], [], []], t = this.data.trees
    /** `keep` of the `leaves` are drawn, enlarged so the crown stays as dense; each level is a subset of the finer one */
    const mkTree = (leaves: number, seed: number, wide: number, keep = leaves, sides = 5) => {
      const r = rng(seed), P: number[] = [], N: number[] = [], K: number[] = [], I: number[] = [], grow = Math.sqrt(leaves / keep)
      const vert = (a: THREE.Vector3, n: number[], k: number) => { P.push(a.x, a.y, a.z); N.push(...n); K.push(k); return K.length - 1 }
      const seg = (a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number) => { const dir = b.clone().sub(a).normalize(), u = new THREE.Vector3(1, 0, 0.3).cross(dir).normalize(), v = u.clone().cross(dir), o = K.length; for (let i = 0; i < sides; i++) { const an = (i / sides) * 6.283, n = u.clone().multiplyScalar(Math.cos(an)).addScaledVector(v, Math.sin(an)), e = n.toArray(); vert(a.clone().addScaledVector(n, ra), e, 0); vert(b.clone().addScaledVector(n, rb), e, 0) } for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; I.push(o + i * 2, o + i * 2 + 1, o + j * 2, o + j * 2, o + i * 2 + 1, o + j * 2 + 1) } }
      const top = new THREE.Vector3(0.1, 0.42, 0); if (keep > 10) seg(new THREE.Vector3(), top, 0.028, 0.018); const cl: THREE.Vector3[] = []
      for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283 + r(), e = new THREE.Vector3(Math.cos(a) * wide * (0.2 + r() * 0.14), 0.58 + r() * 0.28, Math.sin(a) * wide * (0.2 + r() * 0.14)); if (keep >= 40) seg(top, e, 0.012, 0.004); cl.push(e) } cl.push(new THREE.Vector3(0, 0.84, 0))
      for (let i = 0; i < keep; i++) {
        const c = cl[i % cl.length], a = r() * 6.283, y = r() * 2 - 1, s = Math.sqrt(1 - y * y), q = 0.07 + 0.1 * Math.cbrt(r()), o = new THREE.Vector3(Math.cos(a) * s * wide, y * 0.72, Math.sin(a) * s * wide), p = c.clone().addScaledVector(o, q), n = p.clone().sub(new THREE.Vector3(0, 0.6, 0)).normalize().toArray()
        const u = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), v = u.clone().cross(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5)).normalize(), z = (0.032 + r() * 0.02) * grow
        const k1 = 0.5 + r() * 0.5, k = (k1 + 0.5 + r() * 0.5) / 2, A = vert(p.clone().addScaledVector(u, z), n, k), B = vert(p.clone().addScaledVector(v, z * 0.62), n, k), C1 = vert(p.clone().addScaledVector(u, -z), n, k), D = vert(p.clone().addScaledVector(v, -z * 0.62), n, k)
        I.push(A, B, C1, A, C1, D)
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I); return g
    }
    for (let i = 0; i < t.length; i += 2) { const x = t[i] / 10, z = t[i + 1] / 10; if (this.cell(x, z) === 0) list[Math.hypot(x, z) < 1500 ? 0 : 1].push([x, z, 6 + R() * 5]) }
    // park planting where OSM only has the polygon
    for (const q of this.data.green) { if (q[0] === 1) continue; const p = q.slice(1).map((v) => v / 10); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]) }
      const n = Math.min(90, ((x1 - x0) * (z1 - z0)) / 190); for (let i = 0; i < n; i++) { const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0); let c = false; for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2) if (p[a + 1] > z !== p[b + 1] > z && x < ((p[b] - p[a]) * (z - p[a + 1])) / (p[b + 1] - p[a + 1]) + p[a]) c = !c
        if (c && this.cell(x, z) === 0 && this.height(x, z) < 2 && !this.keepClear(x, z)) list[Math.hypot(x, z) < 1500 ? 0 : 1].push([x, z, 5 + R() * 5]) } }
    // the Four Beasts hills
    for (let i = 0, k = 0; i < 60000 && k < 9000; i++) { const x = -1500 + R() * 4200, z = -900 + R() * 4000, h = this.height(x, z); if (h > 5 && !this.keepClear(x, z)) { list[2].push([x, z, 9 + R() * 7]); k++ } }
    const mat = patchLit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide }), {
      key: 'tree', vert: 'attribute float aK; varying float vK;', vertMain: `vK=aK; { float w=sin(uTime*1.3+instanceMatrix[3].x*.3+position.y*4.)*.012*position.y; transformed.x+=w; transformed.z+=w*.6; }`, frag: 'varying float vK;',
      fragColor: 'diffuseColor.rgb=vK<.1?vec3(.09,.07,.05):mix(vec3(.02,.045,.012),vec3(.055,.095,.025),(vK-.5)*2.);', fragEmissive: 'if(vK>.1) totalEmissiveRadiance+=diffuseColor.rgb*lampAt(vWP)*.5;',
    })
    const d = new THREE.Object3D()
    const kinds: [number, number, number, number[]][] = [[420, 3, 1, [170, 72, 30, 14, 7]], [110, 4, 1, [80, 48, 24, 12, 7]], [90, 6, 1.15, [70, 40, 20, 9, 5]]]
    kinds.forEach(([leaves, seed, wide, keep], k) => {
      const cells = new Map<string, number[][]>(); for (const p of list[k]) { const key = Math.floor(p[0] / 500) + ',' + Math.floor(p[1] / 500); (cells.get(key) ?? cells.set(key, []).get(key)!).push(p) }
      const M: THREE.Matrix4[] = []; for (const l of cells.values()) for (const p of l) { d.position.set(p[0], this.height(p[0], p[1]) - 0.1, p[1]); d.rotation.y = R() * 6.28; d.scale.set(p[2] * 1.05, p[2], p[2] * 1.05); d.updateMatrix(); M.push(d.matrix.clone()) }
      const f = new LodField([mkTree(leaves, seed, wide), ...keep.map((n) => mkTree(leaves, seed, wide, n, 3))], [48, 120, 300, 800, 1500], mat, M, { radius: 8, height: 16, mirror: 2, mirrorLast: 3 }); this.fields.push(f); this.group.add(f.group)
    })
  }
  clear: { x: number; z: number; r: number; dir: number }[] = []
  /** keeps sight-lines open at the curated viewpoints */
  keepClear(x: number, z: number) { return this.clear.some((c) => { const dx = x - c.x, dz = z - c.z, l = Math.hypot(dx, dz); if (l < c.r) return true; if (l > c.r * 6) return false; const L = Math.hypot(c.x, c.z); return (dx * -c.x + dz * -c.z) / (l * L) > 0.86 }) }

  private props() { // vertical shop signs, a signature of Taipei streets
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const g = cv.getContext('2d')!, W = ['牛肉麵', '豆漿店', '藥　局', '眼　鏡', '珍珠奶茶', '小籠包', '便　當', '書　局', '銀　行', '鹹酥雞', '咖　啡', '火鍋城', '美　髮', '診　所', '水餃館', '超　市'], bgc = ['#c8161d', '#0d5fb3', '#0a7d3b', '#e8a200', '#7b1fa2', '#b71c1c', '#00838f', '#f4f4ef']
    W.forEach((w, i) => { const x = i * 64; g.fillStyle = bgc[i % 8]; g.fillRect(x, 0, 64, 512); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 3; g.strokeRect(x + 4, 4, 56, 504); g.fillStyle = i % 8 === 7 ? '#c8161d' : i % 8 === 3 ? '#3a0a00' : '#fff'; g.font = '900 50px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif'; g.textAlign = 'center'; [...w].forEach((c, k, a) => g.fillText(c, x + 32, 60 + ((k + 0.45) * 440) / a.length)) })
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8
    const R = rng(21), P: number[] = [], UV: number[] = []
    for (const d of this.data.b) {
      if (d[2] > 2 || d[0] < 100 || d[0] > 600 || d[1] > 0 || R() < 0.45) continue
      const p = d.slice(4).map((v) => v / 10), n = p.length / 2, i = (R() * n) | 0, j = (i + 1) % n, L = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); if (L < 5 || Math.hypot(p[0], p[1]) > 1500) continue
      const nx = (p[j * 2 + 1] - p[i * 2 + 1]) / L, nz = -(p[j * 2] - p[i * 2]) / L, f = 0.2 + R() * 0.6, x = p[i * 2] + (p[j * 2] - p[i * 2]) * f, z = p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * f; if (this.cell(x + nx * 4, z + nz * 4)) continue
      const w = 0.9 + R() * 0.4, h = 4 + R() * 3, y = 4.3 + R() * 1.5 + this.height(x, z), k = (R() * 16) | 0, a = [x + nx * 0.3, z + nz * 0.3], b = [x + nx * (0.3 + w), z + nz * (0.3 + w)]
      for (const s of [0, 1]) { const A = s ? b : a, B = s ? a : b, o = s ? 0.1 : -0.1, ox = (-nz) * o, oz = nx * o; P.push(A[0] + ox, y, A[1] + oz, B[0] + ox, y, B[1] + oz, B[0] + ox, y + h, B[1] + oz, A[0] + ox, y, A[1] + oz, B[0] + ox, y + h, B[1] + oz, A[0] + ox, y + h, A[1] + oz); const u0 = k / 16, u1 = (k + 1) / 16; UV.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1) }
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2))
    // choose the winding that reads correctly from outside
    this.group.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: tx, side: THREE.FrontSide, color: new THREE.Color(0.75, 0.75, 0.75) })))
  }
}

/** night sky: overcast lit by the city from below, and by the fireworks around the tower */
export function makeSky() {
  const uniforms = { uTime: U.uTime, uCloud: { value: 0.8 }, uWindDir: U.uWindDir, uW10: U.uW10, uFlash: U.uFlash, uLightPos: U.uLightPos, uLightCol: U.uLightCol, uBase: { value: 900 }, uHazeCol: U.uHazeCol }
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform float uTime,uCloud,uW10,uBase; uniform vec3 uWindDir,uFlash,uHazeCol,uLightPos[${NL}],uLightCol[${NL}];
    ${GLSL_HASH}
    void main(){ vec3 d=normalize(vD); float up=max(d.y,0.);
      vec3 zen=vec3(.0035,.0045,.0075); vec3 c=mix(uHazeCol*1.25,zen,1.-exp(-up*4.5));
      vec2 sp=d.xz/(abs(d.y)+.2)*160.; vec2 si=floor(sp); float sr=h21(si); float st=step(.9965,sr)*smoothstep(.5,.0,length(fract(sp)-.5))*smoothstep(.05,.4,d.y); c+=vec3(.7,.8,1.)*st*.16*(1.-uCloud*.9)*(.7+.3*sin(uTime*3.+sr*900.));
      if(d.y>.012){ float t=uBase/d.y; vec3 p=cameraPosition+d*t; vec2 q=p.xz*.00085-uWindDir.xz*uTime*uW10*.0016; float f=fbm2(q+fbm2(q*1.9)*.7), f2=fbm2(q*4.1+3.);
        float dens=smoothstep(1.-uCloud*.92-.12,1.12-uCloud*.5,f*.86+f2*.24); float fade=exp(-t*.00016);
        vec3 lit=vec3(.052,.043,.038)*(.5+1.15*(1.-f2)); // sodium + LED city glow
        vec3 fw=vec3(0.); for(int i=0;i<${NL};i++){ vec3 e=p-uLightPos[i]; fw+=uLightCol[i]/(dot(e,e)+30000.); } lit+=fw*.05*(.5+f2);
        c=mix(c,lit,dens*fade*.92); }
      else c=uHazeCol*1.2;
      gl_FragColor=vec4(c+uFlash*.00000012*exp(-up*3.),1.); }` })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m); mesh.frustumCulled = false; mesh.renderOrder = -10
  return { mesh, uniforms }
}
