import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { GLSL_HASH } from './shared'

const VS = 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'
const mk = (fs: string, u: Record<string, THREE.IUniform>, add = false) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: 'in vec2 vUv; out vec4 o;\n' + fs, uniforms: u, depthTest: false, depthWrite: false, blending: add ? THREE.CustomBlending : THREE.NoBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: add })
const LV = 7

export class Post {
  scene: THREE.WebGLRenderTarget; sparks: THREE.WebGLRenderTarget; smoke: THREE.WebGLRenderTarget; hdr: THREE.WebGLRenderTarget
  private mips: THREE.WebGLRenderTarget[] = []
  private q = new FullScreenQuad()
  private comp; private down; private up; private fin
  smokeScale = 0.5
  /** the part of the scene-sized targets in use, in pixels and as a fraction: resolution changes without reallocating */
  w = 4; h = 4; view = new THREE.Vector2(1, 1)
  private smokePx = new THREE.Vector2(1, 1); private smokeView = new THREE.Vector2(1, 1)
  constructor() {
    const T = THREE.HalfFloatType, L = THREE.LinearFilter, o = { type: T, minFilter: L, magFilter: L, depthBuffer: false } as const
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType)
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: T, minFilter: L, magFilter: L, samples: 4, depthTexture: depth })
    this.sparks = new THREE.WebGLRenderTarget(4, 4, o); this.smoke = new THREE.WebGLRenderTarget(4, 4, o); this.hdr = new THREE.WebGLRenderTarget(4, 4, o)
    for (let i = 0; i < LV; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, o))
    this.comp = mk(`uniform sampler2D tS,tP,tK,tD; uniform vec2 uS,uK,uN;
      float ld(float d){ return 1./(1.0001-d); }
      void main(){ vec2 v=vUv*uS; vec3 s=texture(tS,v).rgb,p=texture(tP,v).rgb; float d=ld(texture(tD,v).r); vec4 k=vec4(0.); float w=0.;
        // depth-aware upsample of the half-res smoke so it never bleeds over the tower's edge
        vec2 b=vUv*uN-.5, f=fract(b); vec2 i=floor(b)+.5; for(int y=0;y<2;y++) for(int x=0;x<2;x++){ vec2 u=clamp(i+vec2(x,y),vec2(.5),uN-.5)/uN; float dd=ld(texture(tD,u*uS).r); float g=((x==0)?1.-f.x:f.x)*((y==0)?1.-f.y:f.y); g*=1./(.02+abs(dd-d)/max(d,1.)); g+=1e-5; k+=texture(tK,u*uK)*g; w+=g; } k/=w;
        vec3 c=s*k.a+k.rgb+p*mix(1.,k.a,.6); o=vec4(min(max(c,vec3(0.)),vec3(900.)),1.); }`, { tS: { value: this.scene.texture }, tP: { value: this.sparks.texture }, tK: { value: this.smoke.texture }, tD: { value: depth }, uS: { value: this.view }, uK: { value: this.smokeView }, uN: { value: this.smokePx } })
    this.down = mk(`uniform sampler2D t; uniform vec2 px,uS; uniform float first;
      vec3 s(vec2 d){ vec3 c=texture(t,min(vUv*uS+d*px,uS-.5*px)).rgb; if(first>.5) c/=1.+max(c.r,max(c.g,c.b))*.045; return c; }
      void main(){ vec3 e=s(vec2(0)); vec3 a=s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)); vec3 b=s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)); vec3 c=s(vec2(-2,-2))+s(vec2(2,-2))+s(vec2(-2,2))+s(vec2(2,2)); o=vec4(e*.125+a*.125+b*.0625+c*.03125,1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, uS: { value: new THREE.Vector2(1, 1) }, first: { value: 0 } })
    this.up = mk(`uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c=texture(t,vUv).rgb*4.; for(int i=0;i<4;i++){ vec2 a=vec2(i<2?-1.:1.,i%2==0?-1.:1.); c+=texture(t,vUv+a*px).rgb; vec2 b=i<2?vec2(i==0?-1.:1.,0.):vec2(0.,i==2?-1.:1.); c+=texture(t,vUv+b*px).rgb*2.; } o=vec4(c/16.*k,1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, true)
    this.fin = mk(`uniform sampler2D t,tB; uniform float uE,uB,uTime,uFade; uniform vec2 uS,uPx; uniform float uSharp; ${GLSL_HASH}
      vec3 at(vec2 u){ return texture(t,clamp(u*uS,.5*uPx,uS-.5*uPx)).rgb; }
      vec3 cmp(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); }
      // filmic response with a gentle path-to-white, the way a camera sensor clips a star
      vec3 film(vec3 x){ const mat3 A=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777), B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x=A*x; vec3 a=x*(x+.0245786)-.000090537,b=x*(.983729*x+.432951)+.238081; return clamp(B*(a/b),0.,1.); }
      void main(){ vec2 c=vUv-.5; float r2=dot(c,c); vec2 ca=c*r2*.0035; vec3 h=vec3(at(vUv+ca).r,at(vUv).g,at(vUv-ca).b);
        // scaled up: restore edges, limited to the local range so sparks do not ring
        if(uSharp>.001){ vec2 e=uPx/uS; vec3 m=cmp(h),a=cmp(at(vUv+vec2(e.x,0.))),b=cmp(at(vUv-vec2(e.x,0.))),c2=cmp(at(vUv+vec2(0.,e.y))),d=cmp(at(vUv-vec2(0.,e.y))); vec3 lo=min(m,min(min(a,b),min(c2,d))),hi=max(m,max(max(a,b),max(c2,d)));
          m=clamp(m+(m*4.-a-b-c2-d)*uSharp,lo,hi); h=m/max(1.-max(m.r,max(m.g,m.b)),1e-3); } vec3 b=texture(tB,vUv).rgb; h=h+b*uB; h*=uE*(1.-r2*.55);
        h*=1.25; float pk=max(h.r,max(h.g,h.b))+1e-5; vec3 hp=h/pk*film(vec3(pk)).g; hp=mix(hp,vec3(film(vec3(pk)).g),smoothstep(7.,70.,pk)); vec3 m=mix(film(h),hp,.55); m=mix(vec3(dot(m,vec3(.2126,.7152,.0722))),m,1.1); m=pow(max(m,0.),vec3(1./2.2)); float g=h21(gl_FragCoord.xy+fract(uTime)*917.)-.5; m+=g*.022*(1.-m*.7); o=vec4(m*uFade,1.); }`, { t: { value: this.hdr.texture }, tB: { value: this.mips[0].texture }, uE: { value: 1 }, uB: { value: 0.06 }, uTime: { value: 0 }, uFade: { value: 1 }, uS: { value: this.view }, uPx: { value: new THREE.Vector2() }, uSharp: { value: 0 } })
  }
  size(w: number, h: number) {
    if (this.scene.width !== w || this.scene.height !== h) {
      // the depth texture is also sampled by the spark shaders, so it must be replaced at the new size rather than reused
      const old = this.scene.depthTexture; this.scene.setSize(w, h); this.scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); old?.dispose()
    }
    this.sparks.setSize(w, h); this.hdr.setSize(w, h)
    this.smoke.setSize(Math.ceil(w * this.smokeScale), Math.ceil(h * this.smokeScale))
    this.setView(1)
    let a = w, b = h; for (const m of this.mips) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); m.setSize(a, b) }
  }
  /** render at `scale` of the allocated size */
  setView(scale: number) {
    const W = this.scene.width, H = this.scene.height; this.w = Math.min(W, Math.max(2, Math.round(W * scale))); this.h = Math.min(H, Math.max(2, Math.round(H * scale))); this.view.set(this.w / W, this.h / H)
    for (const t of [this.scene, this.sparks, this.hdr]) t.viewport.set(0, 0, this.w, this.h)
    this.smokePx.set(Math.min(this.smoke.width, Math.ceil(this.w * this.smokeScale)), Math.min(this.smoke.height, Math.ceil(this.h * this.smokeScale))); this.smoke.viewport.set(0, 0, this.smokePx.x, this.smokePx.y); this.smokeView.set(this.smokePx.x / this.smoke.width, this.smokePx.y / this.smoke.height)
  }
  private pass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget | null) { this.q.material = m; r.setRenderTarget(t); this.q.render(r) }
  render(r: THREE.WebGLRenderer, o: { exposure: number; bloom: number; time: number; fade: number; wide: number; sharp: number }) {
    this.pass(r, this.comp, this.hdr)
    let src = this.hdr
    this.mips.forEach((m, i) => { this.down.uniforms.t.value = src.texture; this.down.uniforms.px.value.set(1 / src.width, 1 / src.height); this.down.uniforms.first.value = i ? 0 : 1; if (i) this.down.uniforms.uS.value.set(1, 1); else this.down.uniforms.uS.value.copy(this.view); this.pass(r, this.down, m); src = m })
    const ac = r.autoClear; r.autoClear = false
    for (let i = LV - 1; i > 0; i--) { this.up.uniforms.t.value = this.mips[i].texture; this.up.uniforms.px.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); this.up.uniforms.k.value = 0.62 + o.wide * 0.3; this.pass(r, this.up, this.mips[i - 1]) }
    r.autoClear = ac
    const u = this.fin.uniforms; u.uE.value = o.exposure; u.uB.value = o.bloom; u.uTime.value = o.time; u.uFade.value = o.fade; u.uSharp.value = o.sharp; u.uPx.value.set(1 / this.hdr.width, 1 / this.hdr.height)
    this.pass(r, this.fin, null)
  }
}
