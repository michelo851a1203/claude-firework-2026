// Converts raw OpenStreetMap (Overpass) extracts into the compact public/data/city.json used at runtime.
// usage: node scripts/build-city.mjs buildings.json roads.json elevation.json
import fs from 'node:fs'
const [bf, rf, ef] = process.argv.slice(2)
const B = JSON.parse(fs.readFileSync(bf)).elements, R = JSON.parse(fs.readFileSync(rf)).elements
const CX = 31.3, CZ = 3.6, ROT = (-1.08 * Math.PI) / 180
const cr = Math.cos(ROT), sr = Math.sin(ROT)
// local metres, tower centre = origin, +x east, +z south, rotated so the tower is axis aligned
const P = (p) => {
  const x = (p.lon - 121.5645) * 100900 - CX, z = -(p.lat - 25.0337) * 110772 - CZ
  return [x * cr - z * sr, x * sr + z * cr]
}
const area = (g) => { let a = 0; for (let i = 0; i < g.length; i++) { const p = g[i], q = g[(i + 1) % g.length]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }
const cen = (g) => [g.reduce((s, p) => s + p[0], 0) / g.length, g.reduce((s, p) => s + p[1], 0) / g.length]
const inside = (g, x, z) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) { const [xi, zi] = g[i], [xj, zj] = g[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c } return c }
const open = (g) => { const a = g[0], b = g[g.length - 1]; return Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05 ? g.slice(0, -1) : g }
function simplify(g) { // drop near-collinear / tiny vertices
  const o = []
  for (let i = 0; i < g.length; i++) {
    const a = o.length ? o[o.length - 1] : g[g.length - 1], b = g[i], c = g[(i + 1) % g.length]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.35) continue
    const d = Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1)
    if (d < 0.12) continue
    o.push(b)
  }
  return o.length >= 3 ? o : g
}
function rings(e) {
  if (e.type === 'way') return [e.geometry.map(P)]
  const segs = (e.members || []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry.map(P)), out = []
  while (segs.length) {
    let r = segs.shift(), again = true
    while (again && Math.hypot(r[0][0] - r.at(-1)[0], r[0][1] - r.at(-1)[1]) > 0.1) {
      again = false
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], e1 = r.at(-1), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.1
        if (d(s[0], e1)) { r = r.concat(s.slice(1)); segs.splice(i, 1); again = true; break }
        if (d(s.at(-1), e1)) { r = r.concat(s.slice(0, -1).reverse()); segs.splice(i, 1); again = true; break }
      }
    }
    out.push(r)
  }
  return out
}
const rand = (s) => { const x = Math.sin(s * 12.9898) * 43758.5453; return x - Math.floor(x) }
const TOWER = new Set([198637969, 615183621, 615183622, 615183623, 615184269, 1339487717, 1339487718, 1339487719, 1339487720, 1339487721, 1159328965])
const items = []
for (const e of B) {
  if (TOWER.has(e.id)) continue
  const t = e.tags || {}
  if (e.type === 'relation' && /101/.test(t.name || '')) continue
  for (const r0 of rings(e)) {
    const g = simplify(open(r0)); if (g.length < 3) continue
    const a = Math.abs(area(g)); if (a < 12) continue
    if (area(g) < 0) g.reverse()
    const c = cen(g), lv = parseFloat(t['building:levels']) || 0, k = t.building || t['building:part'] || 'yes'
    const office = /office|commercial|retail|hotel|bank/.test(k + (t['building:use'] || '')) || t.office || t.shop
    let h = parseFloat(t.height) || (lv ? lv * (office ? 4 : 3.2) + 1.5 : 0)
    if (!h) h = /school|public|civic|temple|church|university/.test(k) ? 14 : a < 45 ? 4 : a > 2500 ? 22 : 11 + Math.floor(rand(e.id % 99991) * 4) * 3.2
    if (/roof|carport|shed|garage/.test(k) && !lv && !t.height) h = 4.5
    let min = parseFloat(t.min_height) || (parseFloat(t['building:min_level']) || 0) * 4
    if (/^roof$/.test(k) && !min) min = Math.max(0, h - 0.8)
    if (min >= h) min = 0
    const part = !!t['building:part'] && !t.building
    let style = 0
    if (/school|public|civic|government|university|hospital|temple/.test(k)) style = 4
    else if (/retail|mall|department/.test(k) || part && Math.hypot(...c) < 130) style = 3
    else if (h > 45) style = office || h > 95 ? 2 : 1
    else if (office) style = 2
    else if (h > 26) style = 1
    items.push({ id: e.id, g, h, min, style, part, a, c, name: t.name || '' })
  }
}
const parts = items.filter((i) => i.part)
const keep = items.filter((i) => {
  if (i.part) return true
  const ps = parts.filter((p) => inside(i.g, p.c[0], p.c[1])); if (!ps.length) return true
  return ps.reduce((s, p) => s + p.a, 0) < i.a * 0.5
})
const q = (v) => Math.round(v * 10)
const b = keep.map((i) => [q(i.h), q(i.min), i.style, /南山廣場/.test(i.name) ? 1 : 0, ...i.g.flatMap((p) => [q(p[0]), q(p[1])])])
const W = { motorway: 14, trunk: 14, primary: 14, secondary: 11, tertiary: 8.5, residential: 6.5, unclassified: 6.5, living_street: 5, service: 4, pedestrian: 6, footway: 2.4, path: 1.4, steps: 2 }
const K = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'pedestrian', 'footway', 'path', 'steps']
const roads = [], green = [], water = [], trees = [], lamps = []
for (const e of R) {
  const t = e.tags || {}
  if (e.type === 'node') { const p = P(e); (t.natural === 'tree' ? trees : lamps).push(q(p[0]), q(p[1])); continue }
  const g = e.geometry.map(P)
  if (t.highway) {
    if (t.tunnel && t.tunnel !== 'no') continue
    if (t.area === 'yes') continue
    const lanes = parseFloat(t.lanes) || 0, br = t.bridge && t.bridge !== 'no' ? (parseFloat(t.layer) || 1) : 0
    if (br && /footway|path|steps|pedestrian/.test(t.highway)) continue
    let w = lanes ? lanes * 3.3 + 1 : W[t.highway]; if (/footway|path|steps/.test(t.highway)) w = W[t.highway]
    roads.push([K.indexOf(t.highway), q(w), lanes, t.oneway === 'yes' ? 1 : 0, br, ...g.flatMap((p) => [q(p[0]), q(p[1])])])
  } else if (t.natural === 'water') water.push(simplify(open(g)).flatMap((p) => [q(p[0]), q(p[1])]))
  else if (t.natural === 'tree_row') {
    for (let i = 1; i < g.length; i++) { const l = Math.hypot(g[i][0] - g[i - 1][0], g[i][1] - g[i - 1][1]); for (let d = 0; d < l; d += 8) trees.push(q(g[i - 1][0] + ((g[i][0] - g[i - 1][0]) * d) / l), q(g[i - 1][1] + ((g[i][1] - g[i - 1][1]) * d) / l)) }
  } else green.push([t.leisure === 'pitch' ? 1 : t.natural === 'wood' || t.landuse === 'forest' ? 2 : 0, ...simplify(open(g)).flatMap((p) => [q(p[0]), q(p[1])])])
}
let terrain = null
if (ef && fs.existsSync(ef)) terrain = JSON.parse(fs.readFileSync(ef))
fs.mkdirSync('public/data', { recursive: true })
fs.writeFileSync('public/data/city.json', JSON.stringify({ attribution: '© OpenStreetMap contributors (ODbL)', b, roads, green, water, trees, lamps, terrain }))
console.log({ buildings: b.length, roads: roads.length, green: green.length, water: water.length, trees: trees.length / 2, lamps: lamps.length / 2, terrain: !!terrain, MB: fs.statSync('public/data/city.json').size / 1e6 })
