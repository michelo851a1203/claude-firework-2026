import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { patchLit, U, rng } from './shared'
import { LodField } from './Lod'
import type { City } from './City'

/**
 * One person. q 0 is the close-up model; 1 and 2 keep the same silhouette with fewer facets; 3 and 4 are a few pixels tall.
 * Vertices are shared (indexed), which alone cuts the vertex work of the original model several times over.
 */
function person(q: 0 | 1 | 2 | 3 | 4) {
  const G: THREE.BufferGeometry[] = [], P = <X,>(...a: [X, X, X]) => a[Math.min(q, 2)]
  const part = (g: THREE.BufferGeometry, k: number) => { g.deleteAttribute('uv'); g.setAttribute('aP', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1)); if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)); G.push(g) }
  const limb = (a: number[], b: number[], ra: number, rb: number, k: number) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(), g = q < 2 ? new THREE.CapsuleGeometry(1, 1, P(2, 1, 1), P(7, 5, 4)) : new THREE.CylinderGeometry(1, 1, 3, q < 3 ? 4 : 3, 1, true); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), top = y > 0, r = top ? rb : ra; p.setXYZ(i, p.getX(i) * r, (top ? L / 2 + (y - 0.5) * r : -L / 2 + (y + 0.5) * r), p.getZ(i) * r) } g.computeVertexNormals(); g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1))); part(g, k) }
  const coat = (pts: number[][], n: number) => part(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n).scale(1, 1, 0.68), 0)
  const phone = () => part(new THREE.BoxGeometry(0.076, 0.158, 0.01).rotateX(-0.35).translate(0.12, 1.73, 0.385), 5)
  if (q === 4) { coat([[0.13, 0.05], [0.2, 1.3], [0.1, 1.72]], 3); part(new THREE.PlaneGeometry(0.1, 0.17).rotateY(Math.PI).translate(0.12, 1.73, 0.385), 5); return mergeGeometries(G)! }
  if (q === 3) {
    for (const s of [-1, 1]) limb([s * 0.09, 0.8, 0], [s * 0.1, 0.05, 0], 0.085, 0.06, 2)
    coat([[0.19, 0.76], [0.21, 1.33], [0.07, 1.5]], 4)
    part(new THREE.SphereGeometry(0.115, 4, 2).scale(0.92, 1.2, 1.04).translate(0, 1.625, 0), 3)
    limb([0.195, 1.38, 0.01], [0.15, 1.66, 0.36], 0.06, 0.04, 4); phone()
    part(new THREE.SphereGeometry(0.62, 5, 2, 0, 6.2832, 0, 1.0).scale(1, 0.68, 1).translate(-0.16, 1.74, 0.1), 6)
    return mergeGeometries(G)!
  }
  for (const s of [-1, 1]) { limb([s * 0.085, 0.86, 0], [s * 0.095, 0.46, 0.02], 0.088, 0.064, 2); limb([s * 0.095, 0.46, 0.02], [s * 0.1, 0.09, -0.01], 0.062, 0.046, 2); part(new THREE.BoxGeometry(0.09, 0.075, 0.25).translate(s * 0.1, 0.038, 0.045), 3) }
  // padded winter coat
  coat([[0.02, 0.76], [0.185, 0.77], [0.198, 0.9], [0.182, 1.06], [0.2, 1.24], [0.212, 1.35], [0.17, 1.44], [0.085, 1.485], [0.07, 1.5]].filter((_, i) => q < 1 || i !== 0 && (q < 2 || i % 2 === 1 || i === 8)), P(14, 9, 6))
  if (q < 2) part(new THREE.TorusGeometry(0.075, 0.034, P(6, 4, 3), P(12, 7, 5)).rotateX(1.45).translate(0, 1.485, 0), 0)
  part(new THREE.SphereGeometry(0.098, P(12, 8, 5), P(10, 6, 4)).scale(0.88, 1.2, 1).translate(0, 1.615, 0.012), 1)
  part(new THREE.SphereGeometry(0.108, P(12, 8, 5), P(8, 5, 3), 0, 6.2832, 0, 1.7).scale(0.93, 1.16, 1.03).rotateX(-0.5).translate(0, 1.628, -0.008), 3)
  part(new THREE.CapsuleGeometry(0.085, 0.16, P(3, 2, 1), P(10, 6, 4)).scale(1.05, 1, 0.6).translate(0, 1.5, -0.062), 9) // long hair
  part(new THREE.CapsuleGeometry(0.13, 0.2, P(3, 2, 1), P(10, 7, 5)).scale(1, 1, 0.62).translate(0, 1.18, -0.19), 10) // backpack
  const hand = (x: number, y: number, z: number, k: number) => { if (q < 2) part(new THREE.SphereGeometry(0.04, P(6, 5, 3), P(5, 3, 2)).translate(x, y, z), k) }
  limb([-0.198, 1.38, 0], [-0.245, 1.11, -0.01], 0.064, 0.054, 0); limb([-0.245, 1.11, -0.01], [-0.215, 0.87, 0.07], 0.052, 0.042, 0); hand(-0.21, 0.83, 0.085, 1)
  limb([0.198, 1.38, 0], [0.245, 1.11, -0.01], 0.064, 0.054, 8); limb([0.245, 1.11, -0.01], [0.215, 0.87, 0.07], 0.052, 0.042, 8)
  // raised arms holding a phone
  limb([0.195, 1.38, 0.01], [0.25, 1.3, 0.24], 0.064, 0.052, 4); limb([0.25, 1.3, 0.24], [0.15, 1.6, 0.36], 0.05, 0.036, 4); hand(0.14, 1.65, 0.37, 5.6)
  phone()
  // umbrella
  part(new THREE.CylinderGeometry(0.008, 0.008, 1, P(4, 3, 3), 1, true).translate(-0.16, 1.62, 0.1), 7); part(new THREE.SphereGeometry(0.62, P(12, 12, 8), P(5, 3, 2), 0, 6.2832, 0, 1.0).scale(1, 0.68, 1).translate(-0.16, 1.74, 0.1), 6)
  return mergeGeometries(G)!
}

/** tens of thousands of people looking up, filming on their phones, under umbrellas when it rained */
export function makeCrowd(city: City, spots: { x: number; z: number; r: number; n: number }[]) {
  const mat = patchLit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, side: THREE.DoubleSide }), {
    key: 'crowd', uniforms: { uRain: U.uRain },
    vert: 'attribute float aP; varying float vP; varying float vS; uniform float uRain; varying vec3 vLp; varying vec3 vLn;',
    vertMain: `vP=aP; vS=fract(sin(dot(instanceMatrix[3].xz,vec2(12.9898,78.233)))*43758.5453); vLp=position; vLn=normal;
      { float cheer=smoothstep(-.5,.6,uT)*(1.-smoothstep(9.,16.,uT)); float b=sin(uTime*(2.+4.*cheer)+vS*40.); transformed.x+=b*.012*position.y*(1.+cheer*2.); transformed.y+=abs(b)*cheer*.13*step(.45,vS);
        vec3 no=vec3(0.,1.1,0.); if(aP>3.5&&aP<5.8&&vS<.42) transformed=no; if(aP>7.5&&aP<8.5&&vS>=.42) transformed=no; if(aP>5.8&&aP<7.5&&(uRain<.05||fract(vS*7.7)>uRain*.8||vS>.42)) transformed=no; if(aP>8.5&&aP<9.5&&fract(vS*5.3)>.42) transformed=no; if(aP>9.5&&fract(vS*3.1)>.3) transformed=no; }`,
    frag: 'varying float vP,vS; varying vec3 vLp,vLn;',
    fragColor: `{ vec3 c=diffuseColor.rgb; if((vP>.5&&vP<1.5)||(vP>5.55&&vP<5.65)) c=vec3(.5,.32,.23); else if(vP>1.5&&vP<2.5) c=mix(vec3(.018,.02,.028),vec3(.05,.07,.12),fract(vS*3.)); else if((vP>2.5&&vP<3.5)||(vP>8.5&&vP<9.5)) c=vLp.y<1.?vec3(.03):mix(vec3(.012,.01,.009),vec3(.06,.03,.015),step(.7,fract(vS*5.3+.4)));  else if(vP>9.5) c=.015+.05*fract(vS*vec3(41.,57.,73.)); else if(vP>4.5&&vP<5.5) c=vec3(.01); else if(vP>5.5&&vP<6.5) c=mix(vec3(.02,.02,.025),.25+.25*cos(6.28*(vS*9.+vec3(0.,.33,.67))),step(.55,fract(vS*31.))); else if(vP<9.) c*=.8+.14*smoothstep(-.9,.2,sin(vLp.y*56.))*step(.6,vS)+.2*vn2(vLp.xy*14.); diffuseColor.rgb=c; }`,
    fragEmissive: 'if(vP>4.5&&vP<5.5&&vLn.z<0.){ vec2 q=(vLp.xy-vec2(.12,1.73))*vec2(13.,6.6); vec3 sc=vec3(.02,.025,.04)+vec3(.5,.4,.32)*exp(-dot(q*vec2(3.,1.2),q*vec2(3.,1.2))*5.)+uFlash*.0000025; totalEmissiveRadiance+=min(sc,vec3(1.4))*1.3; }',
  })
  const R = rng(1234), M: THREE.Matrix4[] = [], K: THREE.Color[] = [], d = new THREE.Object3D()
  const pal = [0x15171c, 0x1f2430, 0x2b2b2e, 0x3a3f4a, 0x5a4636, 0x7a1f22, 0x24435f, 0xb8b2a4, 0x8a8f96, 0x2f4a37, 0xa0522d, 0xc9c4bb, 0x5b2f56]
  for (const s of spots) {
    const L: number[][] = []
    for (let i = 0; i < s.n * 5 && L.length < s.n; i++) { const a = R() * 6.283, r = 2.2 + Math.pow(R(), 0.6) * s.r, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; if (city.cell(x, z) !== 0) continue; const y = city.height(x, z); if (y > 3 && s.r > 20) continue
      const tl = Math.hypot(s.x, s.z), vx = -s.x / tl, vz = -s.z / tl, dx = x - s.x, dz = z - s.z, f = dx * vx + dz * vz, l = Math.abs(dx * -vz + dz * vx); if (f > -1 && f < 7 && l < 1.4 + f * 0.25) continue // leave a gap in front of the visitor
      if (L.some((q) => q[0] > x - 0.55 && q[0] < x + 0.55 && q[2] > z - 0.55 && q[2] < z + 0.55)) continue; L.push([x, y, z]) }
    const cells = new Map<string, number[][]>(); for (const p of L) { const k = Math.floor(p[0] / 60) + ',' + Math.floor(p[2] / 60); (cells.get(k) ?? cells.set(k, []).get(k)!).push(p) }
    for (const l of cells.values()) {
      for (const p of l) { const h = 0.9 + R() * 0.16; d.position.set(p[0], p[1], p[2]); d.rotation.y = Math.atan2(-p[0], -p[2]) + (R() - 0.5) * 0.7; d.scale.set(h, h, h); d.updateMatrix(); M.push(d.matrix.clone()); K.push(new THREE.Color(pal[(R() * pal.length) | 0])) }
    }
  }
  return new LodField([person(0), person(1), person(2), person(3), person(4)], [13, 42, 150, 330], mat, M, { radius: 1, height: 2.2, colors: K, mirrorLast: 3 })
}
