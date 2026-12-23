import * as THREE from 'three'
import { U, GLSL_HASH } from './shared'
import { sparkUniforms } from './Particles'
const MAX = 72
/** beam fixtures: thin additive ribbons that only show up because the night air is hazy */
export class Lasers {
  mesh: THREE.Mesh
  private a = new Float32Array(MAX * 4); private b = new Float32Array(MAX * 4); private c = new Float32Array(MAX * 3)
  private g = new THREE.InstancedBufferGeometry(); n = 0
  constructor() {
    this.g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3))
    this.g.setAttribute('iA', new THREE.InstancedBufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage)); this.g.setAttribute('iB', new THREE.InstancedBufferAttribute(this.b, 4).setUsage(THREE.DynamicDrawUsage)); this.g.setAttribute('iC', new THREE.InstancedBufferAttribute(this.c, 3).setUsage(THREE.DynamicDrawUsage))
    this.mesh = new THREE.Mesh(this.g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { ...sparkUniforms, uTime: U.uTime },
      vertexShader: `attribute vec4 iA,iB; attribute vec3 iC; uniform float uPx; varying vec3 vC; varying vec2 vU; varying float vL;
        void main(){ float L=iA.w; float s=position.x*position.x; vec3 p=iA.xyz+iB.xyz*L*s; vec3 V=normalize(cameraPosition-p); vec3 sd=normalize(cross(iB.xyz,V)); float d=distance(cameraPosition,p); float w=iB.w*(1.+s*L*.0035); float mn=1.1*d/uPx; float ww=max(w,mn);
          p+=sd*position.y*ww; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); float mie=.35+1.8*pow(max(0.,dot(-iB.xyz,V)),0.)*pow(max(0.,dot(iB.xyz,V))*.5+.5,6.); vC=iC*w/ww*mie; vU=vec2(s,position.y); vL=L; }`,
      fragmentShader: `varying vec3 vC; varying vec2 vU; varying float vL; uniform sampler2D uDepth; uniform float uUseDepth,uTime; uniform vec2 uRes; ${GLSL_HASH}
        void main(){ if(uUseDepth>.5&&gl_FragCoord.z>texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r+1e-6) discard; float e=exp(-vU.y*vU.y*4.); float h=.6+.6*vn2(vec2(vU.x*vL*.05-uTime*.6,vL)); gl_FragColor=vec4(vC*e*h*pow(1.-vU.x,1.4),1.); }`,
    }))
    this.mesh.frustumCulled = false
  }
  begin() { this.n = 0 }
  beam(o: number[], d: number[], len: number, w: number, c: readonly number[], i: number) {
    if (this.n >= MAX || i < 0.002) return; const k = this.n++, l = Math.hypot(d[0], d[1], d[2])
    this.a.set([o[0], o[1], o[2], len], k * 4); this.b.set([d[0] / l, d[1] / l, d[2] / l, w], k * 4); this.c.set([c[0] * i, c[1] * i, c[2] * i], k * 3)
  }
  end() { this.g.instanceCount = this.n; for (const k of ['iA', 'iB', 'iC']) this.g.attributes[k].needsUpdate = true; this.mesh.visible = this.n > 0 }
}
