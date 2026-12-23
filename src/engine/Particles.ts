import * as THREE from 'three'
import { U, GLSL_WIND, GLSL_HASH } from './shared'
import { LAYER_MAIN, LAYER_MIRROR } from './Lod'

/*
 * Every star is one closed-form ballistic trajectory (linear drag + gravity + wind-relative
 * terminal velocity) evaluated on the GPU, so the show can be paused, scrubbed or replayed exactly.
 *  A: origin.xyz birth | B: velocity.xyz life | C: colorA.rgb drag | D: colorB.rgb changeTime | E: gravity size type+seed trail
 */
const STRIDE = 20
const PAGE = 4096
const SEG = 12

export const T = { NORMAL: 0, TWINKLE: 1, STROBE: 2, CRACKLE: 3, LATE: 4 } as const
export const TK = { OWN: 0, GOLD: 1, SILVER: 2 } as const

const COMMON = /* glsl */ `
precision highp float; precision highp int;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition;
uniform float uT, uPx, uHaze, uGain; uniform vec2 uRes;
${GLSL_WIND}${GLSL_HASH}
vec3 starPos(vec3 p0, vec3 v0, float k, float g, float a){
  vec3 vt = windAt(p0.y)*.85 + vec3(0.,-g/k,0.);
  return p0 + vt*a + (v0-vt)*(1.-exp(-k*a))/k;
}
float envelope(float age,float life,float type,float seed,float tc,out float white){
  white=0.;
  float f=age/life;
  float b=smoothstep(0.,.05,age)*(1.-smoothstep(.62,1.,f))*(1.+1.8*exp(-age*7.));
  if(type<.5) return b;
  if(type<1.5){ float r=h21(vec2(floor(uT*22.+seed*9.),seed*991.)); return b*mix(1.,step(.6,r)*2.4+.12,smoothstep(.2,.45,f)); }
  if(type<2.5){ float ph=fract(age*(4.5+3.5*seed)+seed*17.); float on=smoothstep(.0,.03,ph)*(1.-smoothstep(.1,.2,ph)); white=.7; return (1.-smoothstep(.85,1.,f))*mix(.35,on*4.5+.02,smoothstep(.1,.25,f)); }
  if(type<3.5){ float r=h21(vec2(floor(uT*34.+seed*13.),seed*733.)); float c=smoothstep(.5,.6,f); white=c; return mix(b*1.3,step(.86,r)*7.*(1.-smoothstep(.9,1.,f)),c); }
  return b*smoothstep(tc-.05,tc+.05,age);
}
`

const POINT_VS = `${COMMON}
in vec3 position; in float aBirth; in vec4 aB,aC,aD,aE;
out vec3 vCol; out float vWhite;
void main(){
  float age=uT-aBirth;
  if(age<0.||age>aB.w){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
  float type=floor(mod(aE.z,8.)); float seed=fract(aE.z);
  vec3 p=starPos(position,aB.xyz,aC.w,aE.x,age);
  float w; float b=envelope(age,aB.w,type,seed,aD.w,w);
  vec3 c=type>3.5?aC.rgb:mix(aC.rgb,aD.rgb,smoothstep(aD.w-.12,aD.w+.12,age));
  vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
  float d=max(-mv.z,1.);
  float px=aE.y*uPx/d; float s=max(px,1.15);
  gl_PointSize=min(s*5.,90.);
  float cover=clamp(px/s,.3,1.);
  vCol=mix(c,vec3(dot(c,vec3(.33))*1.4),w)*b*cover*uGain*exp(-d*uHaze*.55); vWhite=.35;
  if(b<.004) gl_Position=vec4(2.,2.,2.,1.);
}`
const DEPTH_FS = /* glsl */ `
uniform sampler2D uDepth; uniform float uUseDepth; uniform vec2 uRes;
void depthCut(){ if(uUseDepth>.5 && gl_FragCoord.z>texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r+1e-6) discard; }
`
const POINT_FS = `precision highp float; in vec3 vCol; in float vWhite; out vec4 o;
${DEPTH_FS}
void main(){ depthCut(); vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard;
  float core=exp(-r*22.), halo=exp(-r*5.)*.12; float l=max(vCol.r,max(vCol.g,vCol.b));
  o=vec4(vCol*(core+halo)+vec3(l)*core*core*vWhite,1.); }`

const RIB_VS = `${COMMON}
in vec3 position; in vec4 iA,iB,iC,iD,iE;
out vec3 vCol; out vec3 vK; out float vSpark;
// position along the trail; the wind terms are shared by the two neighbouring samples each vertex needs
vec3 ball(float te,vec3 vt){ float k=iC.w; return iA.xyz+vt*te+(iB.xyz-vt)*(1.-exp(-k*te))/k; }
vec3 emb(vec3 p,vec3 wind,float te,float age,float seed){ float d=age-te;
  return p+wind*d*.9+vec3(sin(te*31.+seed*40.),-2.2-d*1.1,cos(te*27.+seed*70.))*d*vec3(.7,1.,.7); }
void main(){
  float age=uT-iA.w, life=iB.w, trail=iE.w;
  if(age<0.||age>life+trail){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float type=floor(mod(iE.z,8.)), tk=floor(iE.z/8.), seed=fract(iE.z);
  float head=min(age,life), tail=min(max(0.,age-trail),head);
  float s=position.x; float te=mix(head,tail,s*s*.6+s*.4);
  vec3 vt=windAt(iA.y)*.85+vec3(0.,-iE.x/iC.w,0.); float tq=max(te-.03,0.); vec3 p=ball(te,vt), q=ball(tq,vt), wd=windAt(p.y);
  p=emb(p,wd,te,age,seed); q=emb(q,wd,tq,age,seed);
  vec4 cp=projectionMatrix*viewMatrix*vec4(p,1.), cq=projectionMatrix*viewMatrix*vec4(q,1.);
  if(cp.w<.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec2 dir=(cp.xy/cp.w-cq.xy/max(cq.w,.5))*uRes; float L=length(dir); dir=L>1e-4?dir/L:vec2(0.,1.);
  vec2 nrm=vec2(-dir.y,dir.x);
  float px=iE.y*uPx/cp.w*(1.+s*1.6); float wpx=max(px,1.);
  gl_Position=cp; gl_Position.xy+=nrm*position.y*wpx*1.6/uRes*2.*cp.w;
  float w; float b=envelope(min(te+.001,life*.999),life,0.,seed,0.,w);
  float d=(age-te)/max(trail,.001);
  vec3 c=mix(iC.rgb,iD.rgb,smoothstep(iD.w-.12,iD.w+.12,te)); if(type>3.5) c=iC.rgb*smoothstep(iD.w-.05,iD.w+.05,te);
  float lum=max(c.r,max(c.g,c.b));
  vec3 ember=tk<.5?c:(tk<1.5?mix(vec3(1.,.62,.24),vec3(1.,.28,.05),smoothstep(.1,.9,d)):mix(vec3(.95,.97,1.),vec3(.7,.75,.9),d))*lum;
  vCol=mix(c,ember,smoothstep(0.,.06,d))*b*pow(1.-clamp(d,0.,1.),1.7)*clamp(px/wpx,.28,1.)*uGain*exp(-cp.w*uHaze*.55);
  vK=vec3(te*70.,position.y,seed); vSpark=smoothstep(.02,.25,d)*(tk>.5?1.:.55);
}`
const RIB_FS = `precision highp float; in vec3 vCol; in vec3 vK; in float vSpark; out vec4 o; uniform float uT;
${DEPTH_FS}${GLSL_HASH}
void main(){ depthCut();
  float e=exp(-vK.y*vK.y*3.5);
  float g=h31(vec3(floor(vK.x),floor(vK.y*2.+2.),floor(uT*16.)+floor(vK.z*512.)));
  float sp=mix(1.,.28+3.2*pow(g,6.),vSpark);
  o=vec4(vCol*e*sp,1.); }`

interface Page { twin: THREE.Mesh | null; data: Float32Array; buf: THREE.InterleavedBuffer; obj: THREE.Mesh | THREE.Points; n: number; death: number; geo: THREE.BufferGeometry; dirty: number }

/** ribbon strip using every `step`-th cross-section */
const strip = (step: number) => { const ix: number[] = []; for (let i = 0; i < SEG; i += step) { const j = i + step; ix.push(i * 2, i * 2 + 1, j * 2, j * 2, i * 2 + 1, j * 2 + 1) } return ix }

export class ParticlePool {
  pages: Page[] = []
  cur: Page | null = null
  group = new THREE.Group()
  mat: THREE.RawShaderMaterial
  live = 0
  private step = 1
  /** 1 = smoothest trails; 2, 3… use fewer segments */
  setStep(k: number) { if (!this.ribbon || k === this.step) return; this.step = k; for (const p of this.pages) p.geo.setIndex(strip(k)) }
  private ribbon: boolean
  constructor(ribbon: boolean, uniforms: Record<string, THREE.IUniform>) {
    this.ribbon = ribbon
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms, vertexShader: ribbon ? RIB_VS : POINT_VS, fragmentShader: ribbon ? RIB_FS : POINT_FS,
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    })
  }
  private make(): Page {
    const data = new Float32Array(PAGE * STRIDE)
    let geo: THREE.BufferGeometry, buf: THREE.InterleavedBuffer, obj: THREE.Mesh | THREE.Points
    const at = (n: number, o: number) => new THREE.InterleavedBufferAttribute(buf, n, o)
    if (this.ribbon) {
      const g = new THREE.InstancedBufferGeometry()
      buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1)
      const v: number[] = []
      for (let i = 0; i <= SEG; i++) v.push(i / SEG, -1, 0, i / SEG, 1, 0)
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(strip(this.step))
      ;['iA', 'iB', 'iC', 'iD', 'iE'].forEach((k, i) => g.setAttribute(k, at(4, i * 4)))
      g.instanceCount = 0; geo = g; obj = new THREE.Mesh(g, this.mat)
    } else {
      geo = new THREE.BufferGeometry(); buf = new THREE.InterleavedBuffer(data, STRIDE)
      geo.setAttribute('position', at(3, 0)); geo.setAttribute('aBirth', at(1, 3))
      ;['aB', 'aC', 'aD', 'aE'].forEach((k, i) => geo.setAttribute(k, at(4, 4 + i * 4)))
      geo.setDrawRange(0, 0); obj = new THREE.Points(geo, this.mat)
    }
    buf.setUsage(THREE.DynamicDrawUsage)
    obj.frustumCulled = false; obj.visible = false
    this.group.add(obj)
    let twin: THREE.Mesh | null = null
    if (this.ribbon) {
      // the mirror image is small and rippled: a quarter of the segments is enough
      const g = new THREE.InstancedBufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k])
      g.setIndex(strip(4)); g.instanceCount = 0; twin = new THREE.Mesh(g, this.mat); twin.frustumCulled = false; twin.visible = false; obj.layers.set(LAYER_MAIN); twin.layers.set(LAYER_MIRROR); this.group.add(twin)
    }
    const p: Page = { twin, data, buf, obj, n: 0, death: -1e9, geo, dirty: 0 }
    buf.onUpload(() => { p.dirty = p.n })
    this.pages.push(p)
    return p
  }
  push(v: ArrayLike<number>, death: number, now: number) {
    let p = this.cur
    if (!p || p.n >= PAGE) {
      p = this.pages.find((q) => q !== this.cur && q.death < now) ?? this.make()
      p.n = 0; p.death = -1e9; p.dirty = 0; this.cur = p
    }
    p.data.set(v, p.n * STRIDE); p.n++
    if (death > p.death) p.death = death
  }
  flush(now: number) {
    this.live = 0
    for (const p of this.pages) {
      if (p.n > p.dirty) {
        // `dirty` only advances once the GPU has the data (several steps may run between two renders)
        p.buf.clearUpdateRanges(); p.buf.addUpdateRange(p.dirty * STRIDE, (p.n - p.dirty) * STRIDE); p.buf.needsUpdate = true
      }
      const on = p.n > 0 && p.death > now
      p.obj.visible = on; if (p.twin) { p.twin.visible = on; (p.twin.geometry as THREE.InstancedBufferGeometry).instanceCount = p.n }
      if (on) this.live += p.n
      if (this.ribbon) (p.geo as THREE.InstancedBufferGeometry).instanceCount = p.n
      else p.geo.setDrawRange(0, p.n)
    }
  }
  clear() { for (const p of this.pages) { p.n = 0; p.death = -1e9; p.dirty = 0; p.obj.visible = false; if (p.twin) p.twin.visible = false } this.cur = null }
}

export const sparkUniforms = {
  uT: U.uT, uPx: { value: 1000 }, uHaze: U.uHaze, uGain: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) },
  uWindDir: U.uWindDir, uW10: U.uW10, uWA: U.uWA, uDepth: { value: null as THREE.Texture | null }, uUseDepth: { value: 0 },
}
