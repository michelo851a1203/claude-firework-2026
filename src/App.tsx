import { useCallback, useEffect, useRef, useState } from 'react'
import { World, VIEWS, type Snapshot } from './engine/World'
import { SHOWS } from './engine/shows'
import type { Level, Setting } from './engine/Quality'
import './App.css'

const Q = new URLSearchParams(location.search)
const touch = matchMedia('(pointer: coarse)').matches
const LEVEL: Record<Level, string> = { high: '高', medium: '中', low: '低' }
const QUALITY: { id: Setting; name: string; note: string }[] = [
  { id: 'auto', name: '自動', note: '依這台裝置的規格選擇，跟不上時會自動調降' },
  { id: 'high', name: '高', note: '完整畫質，解析度固定不調降' },
  { id: 'medium', name: '中', note: '適合 MacBook Air 這類輕薄筆電' },
  { id: 'low', name: '低', note: '適合較舊的電腦、內建顯示晶片與手機' },
]
type Panel = 'views' | 'info' | 'quality'
const mmss = (t: number) => (t < 0 ? `−${Math.ceil(-t)}` : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`)

function Stick({ world }: { world: World }) {
  const [p, set] = useState({ x: 0, y: 0 }), id = useRef<number | null>(null)
  const mv = (e: React.PointerEvent<HTMLDivElement>) => { if (id.current !== e.pointerId) return; const b = e.currentTarget.getBoundingClientRect(); let x = (e.clientX - b.left - b.width / 2) / 44, y = (e.clientY - b.top - b.height / 2) / 44; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l } world.controls.stick = { x, y }; set({ x, y }) }
  const end = () => { id.current = null; world.controls.stick = { x: 0, y: 0 }; set({ x: 0, y: 0 }) }
  // hiding the interface mid-drag must not leave the visitor walking
  useEffect(() => () => { world.controls.stick = { x: 0, y: 0 } }, [world])
  return <div className="stick" onPointerDown={(e) => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); mv(e) }} onPointerMove={mv} onPointerUp={end} onPointerCancel={end}><i style={{ transform: `translate(${p.x * 40}px,${p.y * 40}px)` }} /></div>
}

export default function App() {
  const cv = useRef<HTMLCanvasElement>(null), [world, setWorld] = useState<World | null>(null), [load, setLoad] = useState({ p: 0, s: '' }), [err, setErr] = useState('')
  const [begun, setBegun] = useState(Q.has('auto')), [s, setS] = useState<Snapshot | null>(null), [ui, setUi] = useState(Q.get('ui') !== '0'), [hint, setHint] = useState(false), [panel, setPanel] = useState<Panel | null>(null), [mute, setMute] = useState(false), [music, setMusic] = useState(true)
  useEffect(() => {
    let w: World, dead = false
    try { w = new World(cv.current!) } catch (e) { queueMicrotask(() => setErr(String(e))); return }
    void w.init((p, m) => { if (!dead) setLoad({ p, s: m }) }).then(() => {
      if (dead) return
      const i = SHOWS.findIndex((h) => h.id === Q.get('show')); if (i >= 0) w.selectShow(i, false)
      const v = VIEWS.findIndex((h) => h.id === Q.get('view')); if (v >= 0) w.goto(v)
      if (Q.has('t')) w.seek(Number(Q.get('t'))); if (Q.has('auto')) w.playing = true
      if (!Q.has('manual')) w.start()
      Object.assign(window, { __world: w }); setWorld(w); setS(w.snapshot())
    }).catch((e) => { console.error(e); setErr(String(e?.message ?? e)) })
    return () => { dead = true; w.dispose() }
  }, [])
  useEffect(() => { if (!world) return; const id = setInterval(() => setS(world.snapshot()), 200); return () => clearInterval(id) }, [world])

  const choose = useCallback((i: number) => { if (!world) return; world.sound.start(); setBegun(true); world.selectShow(i, false); setPanel(null) }, [world])
  const enter = () => { if (!world) return; world.sound.start(); world.hold(); setBegun(true); setS(world.snapshot()) }
  const start = useCallback(() => { if (!world) return; world.sound.start(); world.begin(); setPanel(null); setS(world.snapshot()); if (!touch) world.controls.lock() }, [world])
  const toggle = (p: Panel) => setPanel((v) => (v === p ? null : p))
  /** nothing but the fireworks; Esc or a double tap brings the interface back */
  const hide = useCallback(() => { setUi(false); setHint(true); setPanel(null) }, [])
  const watch = () => { if (!world) return; if (world.standby) { world.sound.start(); world.begin(); setS(world.snapshot()) } hide() }
  useEffect(() => {
    if (!world || ui) return
    const c = world.controls, back = () => setUi(true)
    // Chrome keeps the Esc that releases the mouse to itself, so the release is the only signal. Switching windows also releases it, but without focus.
    const unlock = () => { if (!document.pointerLockElement && document.hasFocus()) back() }
    c.onDoubleTap = back; document.addEventListener('pointerlockchange', unlock)
    return () => { c.onDoubleTap = () => {}; document.removeEventListener('pointerlockchange', unlock) }
  }, [world, ui])
  useEffect(() => {
    if (!world || !panel) return
    // the buttons that open a panel close it themselves
    const out = (e: PointerEvent) => { const el = e.target as Element; if (el.closest('aside, [aria-expanded]')) return; setPanel(null); if (el === cv.current) world.controls.skipLock = true }
    document.addEventListener('pointerdown', out, true); return () => document.removeEventListener('pointerdown', out, true)
  }, [world, panel])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (!world || e.metaKey || e.ctrlKey || e.repeat) return
      if (e.code === 'Escape') { if (ui) setPanel(null); else setUi(true) } else if (e.code === 'KeyH') { if (ui) hide(); else setUi(true) } else if (e.code === 'KeyM') setMute((m) => { world.sound.setMuted(!m); return !m }); else if (e.code === 'KeyR') world.hold(); else if (e.code === 'Enter' && begun && world.standby) { e.preventDefault(); start() } else if (e.code === 'KeyP') { if (world.standby) start(); else world.playing = !world.playing }
      else if (/^Digit[1-9]$/.test(e.code)) world.goto(Number(e.code.slice(5)) - 1); else if (e.code === 'BracketRight') choose((world.showIx + 1) % SHOWS.length); else if (e.code === 'BracketLeft') choose((world.showIx + SHOWS.length - 1) % SHOWS.length) }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [world, choose, start, begun, ui, hide])

  const show = SHOWS[s?.show ?? 5], ch = show.chapters[s?.chapter ?? 0], t = s?.t ?? -10, ended = !!s && !s.playing && t > show.dur
  return (
    <main className={(ui ? '' : 'bare ') + (show.id === 'claude' ? 'claude ' : '') + (s && s.level !== 'high' ? 'lite' : '')}>
      <canvas ref={cv} tabIndex={0} aria-label="台北 101 跨年煙火 3D 場景" />
      {err && <div className="gate"><h1>無法啟動 3D 畫面</h1><p>{err}</p><p>請使用支援 WebGL 2 的瀏覽器，並開啟硬體加速。</p></div>}
      {!err && !begun && (
        <div className="gate">
          <h1>台北 101 跨年煙火</h1>
          <p className="lead">站在信義區的街上，重看六個真實的跨年夜，還有一場只存在於這裡的演出。</p>
          {world ? <button className="go" onClick={enter}>進入現場</button> : <div className="bar" role="progressbar" aria-valuenow={Math.round(load.p * 100)}><i style={{ width: `${load.p * 100}%` }} /><span>{load.s}</span></div>}
          <p className="keys">{touch ? '左下搖桿移動，拖曳畫面轉動視角，雙指縮放' : 'WASD 移動・滑鼠或觸控板轉動視角・空白鍵跳躍・連按兩下 W 奔跑'}<br />進場後先選年份和觀看地點，準備好再開始倒數<br />建議開啟聲音，爆炸聲會依距離延遲抵達</p>
        </div>)}
      {world && s && begun && ui && <>
        <nav className="years" aria-label="選擇年份">{SHOWS.map((h, i) => <button key={h.id} aria-pressed={i === s.show} className={h.id === 'claude' ? 'sp' : ''} onClick={(e) => { choose(i); e.currentTarget.blur() }}>{h.tab}</button>)}</nav>
        <header><h2>{show.title}</h2><p>{show.sub}</p><p className="wx">{show.date}<br />{show.wx.text}</p></header>
        {t >= 0 && t < show.dur && <section className="cap" key={show.id + s.chapter}><h3>{ch.name}</h3><p>{ch.note}</p></section>}
        {t < 0 && t > -10 && <div className="count" key={Math.ceil(-t)}>{Math.ceil(-t)}</div>}
        {ended && <button className="again" onClick={() => { world.hold(); setS(world.snapshot()) }}>再看一次</button>}
        {s.standby && <section className="ready" aria-label="選擇觀看地點">
          <h3>你想站在哪裡看？</h3>
          <div>{VIEWS.map((v, i) => <button key={v.id} aria-pressed={i === s.view} onClick={(e) => { world.goto(i); setS(world.snapshot()); e.currentTarget.blur() }}><b>{v.name}</b><span>{v.note}</span></button>)}</div>
          <button className="go" onClick={start}>開始倒數</button>
          <p>{touch ? '拖曳畫面可以先環顧四周' : '也可以先用 WASD 走到喜歡的位置，再按 Enter 開始'}</p>
        </section>}
        <footer>
          <button onClick={() => { if (world.standby) return start(); if (ended) world.hold(); else world.playing = !world.playing; setS(world.snapshot()) }} aria-label={s.playing ? '暫停' : '播放'}>{s.playing ? '暫停' : '播放'}</button>
          <span className="tm">{mmss(t)}</span>
          <div className="track"><input type="range" aria-label="時間軸" min={-10} max={show.dur} step={0.5} value={Math.min(t, show.dur)} onChange={(e) => { world.seek(Number(e.target.value)); world.playing = true }} onPointerUp={(e) => e.currentTarget.blur()} />{show.chapters.slice(1).map((c) => <i key={c.t} style={{ left: `${((c.t + 10) / (show.dur + 10)) * 100}%` }} />)}</div>
          <span className="tm end">{mmss(show.dur)}</span>
          <button disabled={s.standby} onClick={() => toggle('views')} aria-expanded={panel === 'views'}>視角</button>
          <button onClick={() => toggle('info')} aria-expanded={panel === 'info'}>考據</button>
          <button onClick={() => toggle('quality')} aria-expanded={panel === 'quality'}>畫質</button>
          <button onClick={() => { world.sound.setMuted(!mute); setMute(!mute) }}>{mute ? '開聲音' : '靜音'}</button>
          <button className="opt" onClick={() => { world.sound.music = !music; setMusic(!music) }}>{music ? '關配樂' : '開配樂'}</button>
          <button onClick={watch} title="隱藏所有介面，只看煙火">純欣賞</button>
        </footer>
        {panel === 'quality' && <aside className="views quality" aria-label="畫質">{QUALITY.map((q) => <button key={q.id} aria-pressed={q.id === s.setting} onClick={(e) => { world.setQuality(q.id); setS(world.snapshot()); e.currentTarget.blur() }}><b>{q.name}{q.id === 'auto' && s.setting === 'auto' ? `（目前：${LEVEL[s.level]}）` : ''}</b><span>{q.note}</span></button>)}<p>目前 {s.fps} fps，解析度 {Math.round(s.res * 100)}%</p></aside>}
        {panel === 'views' && !s.standby && <aside className="views">{VIEWS.map((v, i) => <button key={v.id} onClick={(e) => { world.goto(i); setPanel(null); e.currentTarget.blur() }}><kbd>{i + 1}</kbd><b>{v.name}</b><span>{v.note}</span></button>)}<p>{s.fly ? '飛行中：空白鍵上升、C 下降、F 落地' : 'F 切換自由飛行，H 隱藏介面，P 暫停，R 重來'}</p></aside>}
        {panel === 'info' && <aside className="info"><h3>{show.tab} 的還原依據</h3><dl><dt>有紀錄可查</dt><dd>{show.known}</dd><dt>本作推定</dt><dd>{show.guess}</dd><dt>規模</dt><dd>{show.dur} 秒，{show.shots}。模擬已施放 {s.shots.toLocaleString()} 發，畫面上約 {s.stars.toLocaleString()} 顆星體。</dd><dt>風</dt><dd>{show.id === 'claude' ? '自訂。' : '採用當晚零時 ERA5 再分析資料的 10 m 與 100 m 風速風向，煙與火星皆依此飄移。'}</dd></dl>{show.sources.length > 0 && <p>{show.sources.map((u) => <a key={u} href={u.split(' ')[0]} target="_blank" rel="noreferrer">{new URL(u.split(' ')[0]).hostname}</a>)}</p>}<p className="osm">城市圖資 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>（ODbL）。氣象與高程 Open‑Meteo / Copernicus。非官方作品，與台北 101 無關。</p></aside>}
        {touch && !s.standby && !panel && <><Stick world={world} /><button className="jump" onPointerDown={() => world.controls.jump()}>跳</button></>}
      </>}
      {begun && !ui && hint && <p className="hint" role="status">{touch ? '連點畫面兩下，恢復介面' : '按 ESC 恢復介面'}</p>}
    </main>
  )
}
