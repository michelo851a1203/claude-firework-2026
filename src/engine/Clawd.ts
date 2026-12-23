import * as THREE from 'three'
import { GLSL_HASH, GLSL_WIND, rng } from './shared'
import { sparkUniforms } from './Particles'

/*
 * Claude Code's mascot, "Clawd", as one volumetric firework. The terminal glyph
 *    ▐▛███▜▌ / ▝▜█████▛▘ / ▘▘ ▝▝
 * is read back into its quadrant grid (each quadrant is 1 wide x 2 tall), extruded into a voxel
 * body, and every star is assigned a point on that solid. Stars are launched from the burst centre
 * and brake into place, so the figure has real depth and can be walked around.
 */
const BOXES: { b: number[]; part: number }[] = [
  { b: [-6, 6, 2, 10, -3.5, 3.5], part: 0 }, // body
  { b: [-8, -6, 4, 6, -1.6, 1.6], part: 1 }, { b: [6, 8, 4, 6, -1.6, 1.6], part: 2 }, // arms
  { b: [-5, -4, 0, 2, 0.6, 2.4], part: 3 }, { b: [-3, -2, 0, 2, -2.4, -0.6], part: 4 }, { b: [2, 3, 0, 2, -2.4, -0.6], part: 5 }, { b: [4, 5, 0, 2, 0.6, 2.4], part: 6 },
]
const EYES = [[-4, -3, 6, 8], [3, 4, 6, 8]]
export const CLAWD = { start: { value: -1e9 }, hold: { value: 26 }, pos: { value: new THREE.Vector3(0, 560, 0) }, scale: { value: 15 }, yaw: { value: 0 }, pitch: { value: 0 } }

export function makeClawd() {
  const R = rng(404), P: number[] = [], N: number[] = [], K: number[] = []
  const LAG = 5
  const star = (x: number, y: number, z: number, nx: number, ny: number, nz: number, part: number, i: number) => { const s = R(); for (let l = 0; l < LAG; l++) { P.push(x, y - 5, z); N.push(nx, ny, nz); K.push(part, i, s, l) } }
  for (const { b, part } of BOXES) {
    const step = part ? 0.22 : 0.235
    for (let ax = 0; ax < 3; ax++) for (const s of [0, 1]) {
      const u = (ax + 1) % 3, v = (ax + 2) % 3, n = [0, 0, 0]; n[ax] = s ? 1 : -1
      const lu = b[u * 2 + 1] - b[u * 2], lv = b[v * 2 + 1] - b[v * 2], nu = Math.round(lu / step), nv = Math.round(lv / step)
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
        const p = [0, 0, 0]; p[ax] = b[ax * 2 + s]; p[u] = b[u * 2] + (lu * i) / nu; p[v] = b[v * 2] + (lv * j) / nv
        const edge = (i === 0 || i === nu ? 1 : 0) + (j === 0 || j === nv ? 1 : 0)
        let pt = part
        if (!part && ax === 2 && s === 1) { const e = EYES.find((q) => p[0] > q[0] - 0.16 && p[0] < q[1] + 0.16 && p[1] > q[2] - 0.16 && p[1] < q[3] + 0.16); if (e) pt = 9 }
        if (!edge) { p[u] += (R() - 0.5) * step * 0.4; p[v] += (R() - 0.5) * step * 0.4 }
        star(p[0], p[1], p[2], n[0], n[1], n[2], pt, edge ? 1.5 : 0.62)
      }
    }
  }
  // a bright rim keeps the dark eyes legible through smoke
  for (const q of EYES) { const x0 = q[0] - 0.18, x1 = q[1] + 0.18, y0 = q[2] - 0.18, y1 = q[3] + 0.18; for (let i = 0; i <= 14; i++) { const f = i / 14; for (const x of [x0, x1]) star(x, y0 + (y1 - y0) * f, 3.52, 0, 0, 1, 0, 1.25); if (i < 9) for (const y of [y0, y1]) star(x0 + (x1 - x0) * (i / 8), y, 3.52, 0, 0, 1, 0, 1.25) } }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4))
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { ...sparkUniforms, uStart: CLAWD.start, uHold: CLAWD.hold, uPos: CLAWD.pos, uScale: CLAWD.scale, uYaw: CLAWD.yaw, uPitch: CLAWD.pitch },
    vertexShader: `attribute vec3 aN; attribute vec4 aK; uniform float uT,uPx,uStart,uHold,uScale,uYaw,uPitch,uGain; uniform vec3 uPos; varying vec3 vC;
    ${GLSL_HASH}${GLSL_WIND}
    mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
    void main(){
      float lag=aK.w*.045; float ta=uT-uStart; float t=ta-lag; float seed=aK.z; vC=vec3(0.);
      if(ta<0.||ta>uHold+7.||t<0.){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
      vec3 p=position, n=aN; int part=int(aK.x+.5);
      float live=smoothstep(2.6,3.6,t)*(1.-smoothstep(uHold-1.,uHold,t));
      float bt=t*3.6;
      // tiny walk cycle
      if(part==3||part==5) p.y+=max(0.,sin(bt))*1.1*live*step(p.y,-3.01);
      if(part==4||part==6) p.y+=max(0.,-sin(bt))*1.1*live*step(p.y,-3.01);
      // waving arms: hinge at the shoulder
      float wv=smoothstep(6.,7.,t)*(1.-smoothstep(uHold-3.,uHold-2.,t));
      if(part==2){ float a=(.95+.55*sin(t*7.))*wv; vec2 h=vec2(6.,0.); p.xy=h+rot(-a)*(p.xy-h); n.xy=rot(-a)*n.xy; }
      if(part==1){ float a=(.25+.35*sin(t*3.6))*wv; vec2 h=vec2(-6.,0.); p.xy=h+rot(a)*(p.xy-h); n.xy=rot(a)*n.xy; }
      float hop=smoothstep(12.,12.5,t)*(1.-smoothstep(17.,17.5,t)); float hp=abs(sin(t*3.4))*hop;
      p.y=(p.y+5.)*(1.+.06*sin(bt*2.)*live-.10*hop*(1.-hp))-5.+hp*2.6;
      float sway=live*.42*sin(t*.55); p.xz=rot(-sway)*p.xz; n.xz=rot(-sway)*n.xz;
      p.yz=rot(-uPitch)*p.yz; n.yz=rot(-uPitch)*n.yz; // lean down towards the crowd
      float yaw=uYaw;
      p.xz=rot(-yaw)*p.xz; n.xz=rot(-yaw)*n.xz;
      // burst → brake into place
      float k=1.-exp(-2.3*max(t,0.)); float wob=exp(-1.4*t);
      vec3 q=p*k; vec3 rnd=vec3(h11(seed*311.),h11(seed*517.),h11(seed*733.))-.5; q+=rnd*(.10+wob*1.6*k);
      vec3 w=uPos+q*uScale;
      // release: willow fall
      float f=max(t-uHold-seed*.9,0.); vec3 wd=windAt(uPos.y); w+=wd*(f-(1.-exp(-f)))*.8+rnd*vec3(26.,14.,26.)*(1.-exp(-1.6*f)); w.y-=11.*(f-(1.-exp(-.9*f))/.9)*1.2;
      vec4 mv=viewMatrix*vec4(w,1.); gl_Position=projectionMatrix*mv; float d=max(-mv.z,1.);
      vec3 V=normalize(cameraPosition-w); float face=dot(normalize(n),V);
      // solid shading: front warm coral, top light, sides deep, back hidden
      vec3 coral=vec3(1.,.235,.092); vec3 c=coral*(.72+.38*clamp(n.y,0.,1.)+.35*clamp(face,0.,1.)); c=mix(c,vec3(1.,.5,.28),max(n.y,0.)*.55);
      float vis=mix(.012,1.,smoothstep(-.02,.12,face));
      float blink=step(fract(t*.23+.1),.035)+step(abs(t-13.),.12)+step(1.2,-1.); if(part==9){ vis*=mix(0.,1.,clamp(blink,0.,1.)*step(3.,t)); }
      float flash=exp(-t*2.6); c=mix(c,vec3(1.,.86,.66),clamp(flash*1.2,0.,1.)); vis=mix(vis,1.,flash);
      float tw=.72+.55*step(.72,h21(vec2(floor(uT*15.+seed*31.),seed*917.)))+.0;
      float fall=step(.001,f); vec3 gold=mix(vec3(1.,.56,.2),vec3(1.,.3,.07),clamp(f*.4,0.,1.)); c=mix(c,gold,clamp(f*1.4,0.,1.)); vis=mix(vis,.9,clamp(f*3.,0.,1.));
      float fl=1.-smoothstep(2.4,4.6,f+seed*.8);
      float lg=aK.w<.5?1.:(fall>.5?pow(.8,aK.w):exp(-t*1.3)*pow(.72,aK.w)); if(lg<.02||fl<.01||vis<.002){ gl_Position=vec4(2.,2.,2.,1.); return; }
      vC=c*aK.y*vis*tw*lg*fl*(1.+7.*flash)*4.6*uGain*smoothstep(0.,.05,ta);
      float s=uScale*.12*uPx/d; float mx=max(s,1.2); gl_PointSize=min(mx*4.6,70.); vC*=clamp(s/mx,.3,1.);
    }`,
    fragmentShader: `varying vec3 vC; uniform sampler2D uDepth; uniform float uUseDepth; uniform vec2 uRes;
    void main(){ if(uUseDepth>.5&&gl_FragCoord.z>texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r+1e-6) discard; vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; gl_FragColor=vec4(vC*(exp(-r*20.)+exp(-r*5.)*.1),1.); }`,
  })
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.visible = false
  return pts
}

/** the same glyph as pixels: 16x10 quadrant units */
export function drawClawd(g: CanvasRenderingContext2D, cx: number, cy: number, s: number, t: number, col = '#d97757') {
  const hop = Math.max(0, Math.sin(t * 6)) * s, w = Math.sin(t * 6) > 0 ? 1 : 0
  const r = (x: number, y: number, ww: number, h: number) => g.fillRect(Math.round(cx + x * s), Math.round(cy - (y + h) * s - hop), Math.ceil(ww * s), Math.ceil(h * s))
  g.fillStyle = col; r(-6, 2, 12, 8); r(-8, 4 + w, 2, 2); r(6, 5 - w, 2, 2);[-5, -3, 2, 4].forEach((x, i) => r(x, (i + w) % 2 ? 0.5 : 0, 1, 2.1))
  if (t % 3 > 0.14) { g.fillStyle = '#000'; r(-4, 6, 1, 2); r(3, 6, 1, 2) }
}
