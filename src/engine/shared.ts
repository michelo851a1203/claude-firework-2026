import * as THREE from 'three'

export const NL = 12
export const HALF = 26.4 // half width of the tower at a module ledge
export const TIER_Y = Array.from({ length: 8 }, (_, i) => 118 + 33.6 * (i + 1)) // 34F, 42F … 90F ledges
export const CROWN_Y = 392
export const ROOF_Y = 448
export const SPIRE_Y = 508

export const lightPos = Array.from({ length: NL }, () => new THREE.Vector3(0, 300, 0))
export const lightCol = Array.from({ length: NL }, () => new THREE.Vector3())

/** uniforms shared by reference between every material */
export const U = {
  uTime: { value: 0 },
  uT: { value: -10 },
  uWindDir: { value: new THREE.Vector3(-1, 0, 0) },
  uW10: { value: 4 },
  uWA: { value: 0.25 },
  uHaze: { value: 0.0001 },
  uHazeCol: { value: new THREE.Color(0.02, 0.022, 0.028) },
  uWet: { value: 0 },
  uRain: { value: 0 },
  uLightPos: { value: lightPos },
  uLightCol: { value: lightCol },
  uFlash: { value: new THREE.Vector3() }, // summed firework power, for clouds + ambient
  uLamp: { value: null as THREE.Texture | null },
  uReflect: { value: null as THREE.Texture | null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: { value: 1 },
  uReflLod: { value: 0 }, // compensates the blur for mirrors smaller than the reference size
  uLampOrigin: { value: new THREE.Vector3(-1400, -1400, 2800) },
}

export function windAt(y: number, out = new THREE.Vector3()) {
  return out.copy(U.uWindDir.value).multiplyScalar(U.uW10.value * Math.pow(Math.max(y, 2) / 10, U.uWA.value))
}

export const GLSL_WIND = /* glsl */ `
uniform vec3 uWindDir; uniform float uW10, uWA;
vec3 windAt(float y){ return uWindDir * uW10 * pow(max(y,2.)/10., uWA); }
`
export const GLSL_HASH = /* glsl */ `
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm2(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vn2(p); p=p*2.03+17.1; a*=.5; } return s; }
`

/** 64³ tiling lattice of random values: one filtered lookup replaces eight hashes per noise sample */
export function noiseTexture() {
  const n = 64, d = new Uint8Array(n * n * n * 4), R = rng(2049); for (let i = 0; i < d.length; i++) d[i] = R() * 256
  const t = new THREE.Data3DTexture(d, n, n, n); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.needsUpdate = true; return t
}
export const GLSL_NOISE = /* glsl */ `
uniform sampler3D uNoise;
vec4 noise4(vec3 p){ vec3 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return textureLod(uNoise,(i+f+.5)/64.,0.); }
float n3(vec3 p){ return noise4(p).r; }
`

/** deterministic RNG so every show replays (and scrubs) identically */
export function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

export type FrameUniform = { value: unknown }

/**
 * Patches a MeshStandardMaterial with the things every surface in the city shares:
 * street-lamp irradiance (baked top-down light map) and a distance haze.
 */
export function patchLit(
  mat: THREE.MeshStandardMaterial,
  o: { vert?: string; vertMain?: string; frag?: string; fragColor?: string; fragRough?: string; fragNormal?: string; fragEmissive?: string; uniforms?: Record<string, FrameUniform>; key: string; lamp?: boolean; worldPos?: string },
) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLamp: U.uLamp, uLampOrigin: U.uLampOrigin, uTime: U.uTime, uT: U.uT, uHaze: U.uHaze, uHazeCol: U.uHazeCol, uWet: U.uWet, uFlash: U.uFlash }, o.uniforms)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP; uniform float uTime; uniform float uT;\n${o.vert ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertMain ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 wp4 = vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wp4 = instanceMatrix*wp4;
        #endif
        vWP=(modelMatrix*wp4).xyz; ${o.worldPos ?? ''} }`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; uniform sampler2D uLamp; uniform vec3 uLampOrigin; uniform float uTime,uT,uHaze,uWet; uniform vec3 uHazeCol,uFlash;
        ${GLSL_HASH}
        vec3 lampAt(vec3 p){ vec2 q=(p.xz-uLampOrigin.xy)/uLampOrigin.z; if(any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.)))) return vec3(.05,.045,.036); return texture2D(uLamp,q).rgb; }
        ${o.frag ?? ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${o.fragColor ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.fragRough ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.fragNormal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${o.lamp === false ? '' : 'totalEmissiveRadiance += diffuseColor.rgb*lampAt(vWP)*exp(-max(vWP.y,0.)/10.)*2.1;'}
        ${o.fragEmissive ?? ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { float hd=length(vWP-cameraPosition); float hf=1.-exp(-hd*uHaze*mix(1.,.45,clamp(vWP.y/420.,0.,1.)));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,uHazeCol+uFlash*.00000035,hf); }`)
  }
  mat.customProgramCacheKey = () => o.key
  return mat
}
