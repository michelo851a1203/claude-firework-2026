import * as THREE from 'three'
import { U, GLSL_HASH, GLSL_WIND, NL } from './shared'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

/*
 * Eulerian smoke: density + heat live in a 192x64x80 voxel box (stored as a 2D atlas) aligned with the
 * night's real wind. Each step does semi-Lagrangian advection through the measured wind profile, a curl-noise
 * turbulence field, the tower's wake, and buoyancy. A second atlas holds in-scattered firework light.
 */
const NX = 192, NY = 64, NZ = 80, GX = 8, GY = 10
const SIZE = new THREE.Vector3(1440, 660, 640)
const MAXS = 48
const VOX = /* glsl */ `
const vec3 N=vec3(${NX}.,${NY}.,${NZ}.); const vec2 G=vec2(${GX}.,${GY}.);
uniform sampler2D uD;
vec2 at(vec3 v,float z){ return (vec2(mod(z,G.x),floor(z/G.x))*N.xy+clamp(v.xy,vec2(.5),N.xy-.5))/(N.xy*G); }
vec4 fetch(sampler2D t,vec3 u){ vec3 v=u*N; float z=v.z-.5; float z0=clamp(floor(z),0.,N.z-1.), z1=min(z0+1.,N.z-1.); return mix(texture(t,at(v,z0)),texture(t,at(v,z1)),clamp(z-z0,0.,1.)); }
`
const BOX = /* glsl */ `
uniform vec3 uBoxO,uBoxX,uBoxZ,uBoxS; // world origin (corner), axes, size
vec3 toWorld(vec3 u){ vec3 m=u*uBoxS; return uBoxO+uBoxX*m.x+vec3(0.,m.y,0.)+uBoxZ*m.z; }
vec3 toBox(vec3 w){ vec3 d=w-uBoxO; return vec3(dot(d,uBoxX),d.y,dot(d,uBoxZ))/uBoxS; }
`
const VS = 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'

interface Src { x: number; y: number; z: number; r: number; a: number; h: number }

export class Smoke {
  private a: THREE.WebGLRenderTarget
  private b: THREE.WebGLRenderTarget
  private light: THREE.WebGLRenderTarget
  private sim: THREE.ShaderMaterial
  private lit: THREE.ShaderMaterial
  private march: THREE.ShaderMaterial
  private quad = new FullScreenQuad()
  private box = { uBoxO: { value: new THREE.Vector3() }, uBoxX: { value: new THREE.Vector3(1, 0, 0) }, uBoxZ: { value: new THREE.Vector3(0, 0, 1) }, uBoxS: { value: SIZE } }
  private q: Src[] = []
  private src = Array.from({ length: MAXS }, () => new THREE.Vector4())
  private srcA = Array.from({ length: MAXS }, () => new THREE.Vector4())
  private acc = 0
  amount = 1 // low-smoke shells emit less
  constructor() {
    const mk = (t: THREE.TextureDataType) => new THREE.WebGLRenderTarget(NX * GX, NY * GY, { type: t, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
    this.a = mk(THREE.HalfFloatType); this.b = mk(THREE.HalfFloatType); this.light = mk(THREE.HalfFloatType)
    this.sim = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: { uD: { value: null }, uDt: { value: 1 / 30 }, uT: U.uT, uWindDir: U.uWindDir, uW10: U.uW10, uWA: U.uWA, uS: { value: this.src }, uSA: { value: this.srcA }, uN: { value: 0 }, uRain: U.uRain, ...this.box },
      vertexShader: VS,
      fragmentShader: `in vec2 vUv; out vec4 o; uniform float uDt,uT,uRain; uniform vec4 uS[${MAXS}], uSA[${MAXS}]; uniform int uN;
      ${VOX}${BOX}${GLSL_WIND}${GLSL_HASH}
      float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
      vec3 pot(vec3 p){ return vec3(n3(p),n3(p+31.4),n3(p+77.7)); }
      vec3 curl(vec3 p){ const float e=.12; vec3 a=pot(p+vec3(e,0,0))-pot(p-vec3(e,0,0)),b=pot(p+vec3(0,e,0))-pot(p-vec3(0,e,0)),c=pot(p+vec3(0,0,e))-pot(p-vec3(0,0,e));
        return vec3(b.z-c.y,c.x-a.z,a.y-b.x)/(2.*e); }
      void main(){
        vec2 px=vUv*N.xy*G; vec2 tile=floor(px/N.xy); float z=tile.x+tile.y*G.x; vec3 v=vec3(px-tile*N.xy,z+.5); vec3 u=v/N; vec3 w=toWorld(u);
        vec4 here=fetch(uD,u);
        vec3 wind=windAt(w.y); float spd=length(wind);
        // tower wake: the wind slows and swirls behind the building
        vec2 rel=vec2(dot(w.xz,uWindDir.xz),dot(w.xz,vec2(-uWindDir.z,uWindDir.x)));
        float wake=smoothstep(470.,380.,w.y)*exp(-pow(rel.y/30.,2.))*smoothstep(-28.,10.,rel.x)*exp(-max(rel.x,0.)/110.);
        vec3 vel=wind*(1.-.72*wake);
        vec3 c1=curl(w*.012-vec3(0.,uT*.03,0.)-uWindDir*uT*.05), c2=curl(w*.034+vec3(uT*.09,0.,0.)-uWindDir*uT*.12);
        vel+=(c1*3.4+c2*1.7)*(.45+.12*spd)*(1.+1.3*wake);
        vel.y+=here.g*5.5+.25;
        vec3 d=vec3(dot(vel,uBoxX),vel.y,dot(vel,uBoxZ))/uBoxS;
        vec3 bk=u-d*uDt;
        vec4 s=(any(lessThan(bk,vec3(0.)))||any(greaterThan(bk,vec3(1.))))?vec4(0.):fetch(uD,bk);
        s.r*=exp(-uDt*(.018+.02*uRain)); s.g*=exp(-uDt*.42);
        for(int i=0;i<uN;i++){ vec3 q=w-uS[i].xyz; float r=uS[i].w; float e=exp(-dot(q,q)/(r*r)); s.r+=uSA[i].x*e*(.55+.9*n3(w*.09+uT)); s.g+=uSA[i].y*e; }
        s.r*=smoothstep(0.,.03,u.x)*smoothstep(1.,.9,u.x)*smoothstep(0.,.05,u.z)*smoothstep(1.,.95,u.z)*smoothstep(1.,.93,u.y);
        // inside the tower
        if(max(abs(w.x),abs(w.z))<20.&&w.y<385.) s.r*=.5;
        o=vec4(min(s.r,3.),min(s.g,3.),0.,1.);
      }`,
    })
    this.lit = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: { uD: { value: null }, uLightPos: U.uLightPos, uLightCol: U.uLightCol, ...this.box }, vertexShader: VS,
      fragmentShader: `in vec2 vUv; out vec4 o; uniform vec3 uLightPos[${NL}],uLightCol[${NL}];
      ${VOX}${BOX}
      void main(){ vec2 px=vUv*N.xy*G; vec2 tile=floor(px/N.xy); float z=tile.x+tile.y*G.x; vec3 u=vec3(px-tile*N.xy,z+.5)/N; vec3 w=toWorld(u);
        float rho=fetch(uD,u).r; if(rho<.001){ o=vec4(0.); return; }
        vec3 L=vec3(0.);
        for(int i=0;i<${NL};i++){ vec3 d=uLightPos[i]-w; float d2=dot(d,d); vec3 c=uLightCol[i]; if(c.r+c.g+c.b<1.) continue;
          float od=0.; vec3 st=d*.2; for(int k=1;k<4;k++) od+=fetch(uD,toBox(w+st*float(k))).r; od*=length(d)*.25*.011;
          L+=c/(d2+900.)*(exp(-od)*.8+exp(-od*.25)*.2); }
        float up=0.; for(int k=1;k<4;k++) up+=fetch(uD,toBox(w-vec3(0.,float(k)*26.,0.))).r;
        vec3 city=vec3(.034,.029,.024)*exp(-up*.25)*exp(-w.y/500.);
        o=vec4(L*.0796+city,1.); }`,
    })
    this.march = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: { uD: { value: null }, uL: { value: null }, uDepth: { value: null }, uPVI: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uT: U.uT, uWindDir: U.uWindDir, uW10: U.uW10, uWA: U.uWA, uFrame: { value: 0 }, uHaze: U.uHaze, uHazeCol: U.uHazeCol, uSteps: { value: 56 }, ...this.box }, vertexShader: VS,
      fragmentShader: `in vec2 vUv; out vec4 o; uniform sampler2D uL,uDepth; uniform mat4 uPVI; uniform vec3 uCam,uHazeCol; uniform float uT,uFrame,uHaze,uSteps;
      ${VOX}${BOX}${GLSL_WIND}${GLSL_HASH}
      float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){
        float dz=texture(uDepth,vUv).r; vec4 h=uPVI*vec4(vUv*2.-1.,dz*2.-1.,1.); vec3 e=h.xyz/h.w; vec3 rd=e-uCam; float tm=dz>=1.?1e5:length(rd); rd=normalize(rd);
        vec3 ro=toBox(uCam), rb=vec3(dot(rd,uBoxX),rd.y,dot(rd,uBoxZ))/uBoxS; vec3 iv=1./(rb+sign(rb)*1e-7+1e-9);
        vec3 t0=(0.-ro)*iv,t1=(1.-ro)*iv; vec3 a=min(t0,t1),b=max(t0,t1); float n=max(max(a.x,a.y),max(a.z,0.)), f=min(min(b.x,b.y),min(b.z,tm));
        o=vec4(0.,0.,0.,1.); if(f<=n) return;
        float dt=(f-n)/uSteps; float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uFrame*.61803);
        float T=1.; vec3 S=vec3(0.);
        for(float i=0.;i<uSteps;i++){ float t=n+(i+j)*dt; vec3 u=ro+rb*t; float r=fetch(uD,u).r;
          if(r>.004){ vec3 w=uCam+rd*t; vec3 adv=w-windAt(w.y)*mod(uT+20.,400.)*.8;
            float d=n3(adv*.045)*.6+n3(adv*.11+9.)*.3+n3(adv*.24+4.)*.15; r*=smoothstep(.12,.85,d+min(r,.7)*.35)*1.9;
            float ext=r*.012; float at=exp(-ext*dt); vec3 li=fetch(uL,u).rgb; li/=1.+max(li.r,max(li.g,li.b))*.22; S+=T*(1.-at)*li*.92*3.2; T*=at; if(T<.02) break; } }
        float fog=exp(-n*uHaze*.7); o=vec4(S*fog,mix(1.,T,fog)); }`,
    })
  }
  setWind() {
    const d = U.uWindDir.value, z = new THREE.Vector3(-d.z, 0, d.x)
    this.box.uBoxX.value.copy(d); this.box.uBoxZ.value.copy(z)
    this.box.uBoxO.value.copy(d).multiplyScalar(-250).addScaledVector(z, -SIZE.z / 2).setY(20)
  }
  emit(x: number, y: number, z: number, r: number, a: number, heat = 0.6) {
    a *= this.amount
    // merge neighbours so a dense barrage stays within the source budget
    for (let i = this.q.length - 1; i >= Math.max(0, this.q.length - 40); i--) {
      const s = this.q[i]
      if (Math.abs(s.x - x) < 18 && Math.abs(s.y - y) < 14 && Math.abs(s.z - z) < 18 && s.a < 0.5) { s.a += a * 0.8; s.r = Math.max(s.r, r); return }
    }
    this.q.push({ x, y, z, r, a, h: heat * a })
  }
  drop() { this.q.length = 0 }
  clear(r: THREE.WebGLRenderer) {
    this.q.length = 0; this.acc = 0
    for (const t of [this.a, this.b, this.light]) { r.setRenderTarget(t); r.setClearColor(0, 0); r.clear(true, false, false) }
    r.setRenderTarget(null)
  }
  private pass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget) { this.quad.material = m; r.setRenderTarget(t); this.quad.render(r) }
  step(r: THREE.WebGLRenderer, dt: number) {
    const n = Math.min(this.q.length, MAXS)
    for (let i = 0; i < n; i++) { const s = this.q[i]; this.src[i].set(s.x, s.y, s.z, Math.max(s.r, 9)); this.srcA[i].set(s.a, s.h, 0, 0) }
    this.q.splice(0, n)
    if (this.q.length > 400) this.q.splice(0, this.q.length - 400)
    this.sim.uniforms.uN.value = n; this.sim.uniforms.uDt.value = dt; this.sim.uniforms.uD.value = this.a.texture
    this.pass(r, this.sim, this.b);[this.a, this.b] = [this.b, this.a]
  }
  update(r: THREE.WebGLRenderer, dt: number) {
    this.acc = Math.min(this.acc + dt, 0.12)
    while (this.acc >= 1 / 30) { this.step(r, 1 / 30); this.acc -= 1 / 30 }
    this.lit.uniforms.uD.value = this.a.texture; this.pass(r, this.lit, this.light)
  }
  render(r: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera, depth: THREE.Texture, out: THREE.WebGLRenderTarget, frame: number, steps: number) {
    const u = this.march.uniforms
    u.uD.value = this.a.texture; u.uL.value = this.light.texture; u.uDepth.value = depth; u.uFrame.value = frame % 32; u.uSteps.value = steps
    u.uPVI.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert(); cam.getWorldPosition(u.uCam.value)
    this.pass(r, this.march, out)
  }
}
