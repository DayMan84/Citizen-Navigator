import { useEffect, useRef, useState } from 'react'
import { LOOKS } from '@/components/CaveView'
import { getBody } from '@/data/stanton'
import { HAZARDS, LINK_KINDS, MOST, NODE_KINDS, STROKES, estimateKm, legOf, nodeOf, turnTo, type CaveLink, type CaveMap, type CaveNode, type Hazard, type LinkKind, type NodeKind, type Picture, type Solved } from '@/nav/cave'
import { latLonOf } from '@/nav/frames'
import { READING_MS, addLevel, addMeasured, addPicture, canRedo, canUndo, choose, confirmHere, confirmPlace, edit, exportCave, lastReading, levelInUse, markOutside, patchLink, patchNode, patchPicture, pictureOf, redo, removeChosen, removeLevel, undo, useCaves, type CaveTool } from '@/store/caveStore'
import { useNavStore } from '@/store/navStore'

const TOOLS: [CaveTool, string, string][] = [
  ['move', 'Select', 'Choose and move things. Drag empty ground to move the view.'],
  ['passage', 'Passages', 'Click to go on from the chosen point. Click another point to join them.'],
  ['draw', 'Draw', 'Draw walls and water by hand'],
  ['erase', 'Erase', 'Rub out drawn lines'],
]
const options = (list: Record<string, string>) => Object.entries(list).map(([id, name]) => <option key={id} value={id}>{name}</option>)
type Center = () => { x: number; y: number; width: number }

export function CavePanel({ map, solved, onFit, onClose, center }: { map: CaveMap; solved: Solved; onFit: () => void; onClose: () => void; center: Center }) {
  const { tool, level, side, chosen, stroke, linkKind } = useCaves()
  const node = chosen?.type === 'node' ? nodeOf(map, chosen.id) : undefined
  const link = chosen?.type === 'link' ? map.links.find((l) => l.id === chosen.id) : undefined
  const picture = chosen?.type === 'picture' ? map.pictures.find((p) => p.id === chosen.id) : undefined
  const now = map.levels.findIndex((l) => l.id === level)
  const bad = solved.loops.filter((l) => l.gapM > Math.max(3, l.lengthM * 0.1))
  return (
    <aside className="survey-panel cave-panel" aria-label="Cave map tools">
      <header className="survey-row"><input aria-label="Name of this map" maxLength={MOST.name} value={map.name} onChange={(e) => edit((m) => ({ ...m, name: e.target.value }), 'name')} /><button type="button" onClick={onClose}>Close</button></header>
      <div className="survey-row">
        <button type="button" disabled={!canUndo()} onClick={undo}>Undo</button>
        <button type="button" disabled={!canRedo()} onClick={redo}>Redo</button>
        <button type="button" onClick={onFit}>Fit</button>
        <button type="button" aria-pressed={side} title="Look at the cave from the side, to see its shafts" onClick={() => useCaves.setState({ side: !side, tool: 'move' })}>Side view</button>
      </div>
      {!side && (
        <>
          <div className="survey-tools cave-tools">
            {TOOLS.map(([id, label, title]) => <button key={id} type="button" title={title} aria-pressed={tool === id} onClick={() => useCaves.setState({ tool: id, scale: [] })}>{label}</button>)}
          </div>
          {tool === 'passage' && <label>Draw a<select value={linkKind} onChange={(e) => useCaves.setState({ linkKind: e.target.value as LinkKind })}>{options(LINK_KINDS)}</select></label>}
          {tool === 'draw' && <label>Draw a<select value={stroke} onChange={(e) => useCaves.setState({ stroke: e.target.value as typeof stroke })}>{options(STROKES)}</select></label>}
          <small>{map.nodes.length === 0 && tool !== 'passage' ? 'Start with Passages: your first click is the entrance.' : TOOLS.find(([id]) => id === tool)?.[2]}</small>
        </>
      )}

      {bad.length > 0 && (
        <p className="cave-warning" role="status">
          {bad.length === 1 ? 'A measured way round does' : `${bad.length} measured ways round do`} not meet: off by {Math.round(Math.max(...bad.map((l) => l.gapM)))} m. Check the distances and directions there.{' '}
          <button type="button" onClick={() => { const l = map.links.find((x) => x.a === bad[0].a && x.b === bad[0].b) ; if (l) choose({ type: 'link', id: l.id }) }}>Show</button>
        </p>
      )}

      {node && <NodeForm key={node.id} map={map} node={node} solved={solved} />}
      {link && <LinkForm key={link.id} map={map} link={link} />}
      {picture && <PictureForm key={picture.id} picture={picture} />}

      <section>
        <strong>Levels</strong>
        <div className="survey-row">
          <button type="button" aria-label="Level above in the list" disabled={now <= 0} onClick={() => useCaves.setState({ level: map.levels[now - 1].id })}>▲</button>
          <select aria-label="Level shown" value={level} onChange={(e) => useCaves.setState({ level: Number(e.target.value) })}>{map.levels.map((l) => <option key={l.id} value={l.id}>{l.name || 'Unnamed level'}</option>)}</select>
          <button type="button" aria-label="Level below in the list" disabled={now >= map.levels.length - 1} onClick={() => useCaves.setState({ level: map.levels[now + 1].id })}>▼</button>
        </div>
        <input aria-label="Name of this level" maxLength={MOST.name} value={map.levels[now]?.name ?? ''} onChange={(e) => edit((m) => ({ ...m, levels: m.levels.map((l) => (l.id === level ? { ...l, name: e.target.value } : l)) }), `level${level}`)} />
        <div className="survey-row">
          <button type="button" onClick={addLevel}>Add level</button>
          <button type="button" disabled={levelInUse(map, level)} title="Only an empty level can be removed" onClick={() => removeLevel(level)}>Remove</button>
        </div>
      </section>

      <Pictures map={map} level={level} center={center} />

      <details>
        <summary>Map settings and file</summary>
        <div className="cave-details">
          <label className="survey-check"><input type="checkbox" checked={map.compass} onChange={(e) => edit((m) => ({ ...m, compass: e.target.checked }))} /> My directions are from a compass</label>
          <small>{map.compass ? 'The top of the map is north.' : solved.north !== null ? 'Your confirmed points show where north is.' : 'The top of the map is any direction you like. Two confirmed points show where north is.'}</small>
          <label>Notes<textarea rows={3} maxLength={MOST.note} value={map.note} onChange={(e) => edit((m) => ({ ...m, note: e.target.value }), 'note')} /></label>
          <SaveFile map={map} />
        </div>
      </details>
    </aside>
  )
}

/** A number the player can clear. It is only passed on once it makes sense. */
function Num({ label, value, min, max, step = 0.1, unit, onChange }: { label: string; value: number | null; min?: number; max?: number; step?: number; unit?: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(Math.round(value * 10) / 10))
  const sent = useRef(value)
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value === null ? '' : String(Math.round(value * 10) / 10)) } }, [value])
  return (
    <label>{label}{unit && ` (${unit})`}
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={text} onChange={(e) => {
        setText(e.target.value)
        const v = e.target.value.trim() === '' ? null : Number(e.target.value)
        if (v !== null && (!Number.isFinite(v) || v < (min ?? -MOST.reach) || v > (max ?? MOST.reach))) return
        sent.current = v
        onChange(v)
      }} />
    </label>
  )
}

function Hazards({ value, onChange }: { value: Hazard[]; onChange: (v: Hazard[]) => void }) {
  return (
    <details open={value.length > 0}>
      <summary>Hazards{value.length > 0 && ` (${value.length})`}</summary>
      <div className="cave-hazards">
        {(Object.keys(HAZARDS) as Hazard[]).map((h) => <button key={h} type="button" aria-pressed={value.includes(h)} onClick={() => onChange(value.includes(h) ? value.filter((x) => x !== h) : [...value, h])}>{HAZARDS[h]}</button>)}
      </div>
    </details>
  )
}

function NodeForm({ map, node, solved }: { map: CaveMap; node: CaveNode; solved: Solved }) {
  const [error, setError] = useState('')
  const sure = solved.sure.get(node.id)!, off = solved.offM.get(node.id) ?? 0
  const near = estimateKm(map, solved, node.id), fix = node.fix
  const spot = fix ? (fix.body ? { body: fix.body, km: fix.km } : null) : near
  const at = spot && latLonOf(spot.km)
  const reading = lastReading()
  const photos = map.pictures.filter((p) => p.node === node.id)
  return (
    <section>
      <div className="survey-row">
        <input aria-label="Name of this point" maxLength={MOST.name} value={node.name} onChange={(e) => patchNode(node.id, { name: e.target.value }, 'name')} />
        <button type="button" onClick={removeChosen}>Remove</button>
      </div>
      <div className="survey-row">
        <label>Type<select value={node.kind} onChange={(e) => patchNode(node.id, { kind: e.target.value as NodeKind })}>{options(NODE_KINDS)}</select></label>
        <label>Level<select value={node.level} onChange={(e) => { patchNode(node.id, { level: Number(e.target.value) }); useCaves.setState({ level: Number(e.target.value) }) }}>{map.levels.map((l) => <option key={l.id} value={l.id}>{l.name || 'Unnamed level'}</option>)}</select></label>
      </div>
      <div className="cave-sure" style={{ borderColor: LOOKS[sure].color }}>
        <b style={{ color: LOOKS[sure].color }}>{LOOKS[sure].label}</b>
        <small>
          {sure === 'confirmed' ? `Position from ${fix!.source === 'map' ? 'the map’s data for this place' : `/showlocation, ${new Date(fix!.at).toLocaleString()}`}.`
            : sure === 'measured' ? (off < 1 ? 'Your distances start here.' : `Worked out from your distances and directions. May be off by about ${Math.round(off)} m.`)
              : 'Drawn by hand. Add distances and directions to its passages to make it measured.'}
        </small>
        {at && <small>{!fix && 'About '}{Math.abs(at.lat).toFixed(4)}° {at.lat < 0 ? 'S' : 'N'}, {Math.abs(at.lon).toFixed(4)}° {at.lon < 0 ? 'W' : 'E'} on {getBody(spot.body)?.name ?? spot.body}{!fix && '. This is an estimate, not a confirmed coordinate.'}</small>}
        {!fix && <button type="button" title="Stand at this point in the game when you use the command" onClick={() => setError(confirmHere(node.id) ?? '')}>I used /showlocation here{reading && ` ${Math.max(0, Math.round((Date.now() - reading.at) / 1000))} s ago`}</button>}
        {!fix && map.place && (node.kind === 'entrance' || node.kind === 'exit') && <button type="button" onClick={() => confirmPlace(node.id)}>Use the map’s position of this cave</button>}
        {fix && <div className="survey-row"><button type="button" onClick={() => markOutside(node)}>Marker on the main map</button><button type="button" onClick={() => patchNode(node.id, { fix: undefined })}>Not confirmed</button></div>}
        {error && <small role="alert">{error} It counts for {READING_MS / 60000} minutes.</small>}
      </div>
      {sure === 'sketched' && <Num label="Height against the entrance" unit="m" value={node.z} onChange={(v) => patchNode(node.id, { z: v ?? 0 }, 'z')} />}
      <Hazards value={node.hazards} onChange={(hazards) => patchNode(node.id, { hazards })} />
      <label>Notes<textarea rows={2} maxLength={MOST.note} value={node.note} onChange={(e) => patchNode(node.id, { note: e.target.value }, 'note')} /></label>
      <div className="cave-photos">{photos.map((p) => <Photo key={p.id} picture={p} />)}</div>
      <PickPicture label="Add a photo of this point" onPick={(f) => addPicture(f, node.id, { x: node.x, y: node.y, width: 10 })} />
      <Measured map={map} from={node} />
    </section>
  )
}

const CLOCK = ['Straight on', '1 o’clock', '2 o’clock', '3 o’clock, right', '4 o’clock', '5 o’clock', 'Back', '7 o’clock', '8 o’clock', '9 o’clock, left', '10 o’clock', '11 o’clock']
/** The direction the player walks when they get to a point. */
function headingInto(map: CaveMap, id: string): number | null {
  const link = [...map.links].reverse().find((l) => l.b === id && l.bearing != null) ?? [...map.links].reverse().find((l) => l.a === id && l.bearing != null && !map.links.some((o) => o.b === id))
  return !link ? null : link.b === id ? link.bearing : turnTo(link.bearing! + 180)
}
/** A direction as degrees, or as a turn from the way the player came. */
function Direction({ value, into, onChange }: { value: number | null; into: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="survey-row">
      <Num label="Direction" unit="°" min={0} max={360} step={1} value={value} onChange={onChange} />
      <label>or turn from the way in
        <select value="" onChange={(e) => { if (e.target.value) onChange(Math.round(turnTo((into ?? 0) + Number(e.target.value) * 30))) }}>
          <option value="">Choose</option>{CLOCK.map((c, i) => <option key={c} value={i}>{c}</option>)}
        </select>
      </label>
    </div>
  )
}

/** Goes on from a point by numbers alone. */
function Measured({ map, from }: { map: CaveMap; from: CaveNode }) {
  const [distance, setDistance] = useState<number | null>(null)
  const [bearing, setBearing] = useState<number | null>(null)
  const [rise, setRise] = useState<number | null>(null)
  const [kind, setKind] = useState<LinkKind>('passage')
  const [to, setTo] = useState<NodeKind>('point')
  const [level, setLevel] = useState(from.level)
  const long = distance ?? (kind === 'shaft' && rise ? Math.abs(rise) : null)
  const steep = long !== null && Math.abs(rise ?? 0) > long
  return (
    <details>
      <summary>Next point by measurement</summary>
      <form className="cave-details" onSubmit={(e) => { e.preventDefault(); if (long && !steep) addMeasured(from.id, { distance: long, bearing, rise: rise ?? 0, kind, to, level }) }}>
        <div className="survey-row"><Num label="Distance" unit="m" min={0.1} value={distance} onChange={setDistance} /><Num label="Up (+) or down (−)" unit="m" value={rise} onChange={setRise} /></div>
        <Direction value={bearing} into={headingInto(map, from.id)} onChange={setBearing} />
        <div className="survey-row">
          <label>Way<select value={kind} onChange={(e) => setKind(e.target.value as LinkKind)}>{options(LINK_KINDS)}</select></label>
          <label>Leads to<select value={to} onChange={(e) => setTo(e.target.value as NodeKind)}>{options(NODE_KINDS)}</select></label>
        </div>
        <label>On level<select value={level} onChange={(e) => setLevel(Number(e.target.value))}>{map.levels.map((l) => <option key={l.id} value={l.id}>{l.name || 'Unnamed level'}</option>)}</select></label>
        {steep && <small role="alert">The height can’t be more than the distance.</small>}
        <button type="submit" className="survey-main" disabled={!long || steep}>Add point</button>
      </form>
    </details>
  )
}

function LinkForm({ map, link }: { map: CaveMap; link: CaveLink }) {
  const a = nodeOf(map, link.a), b = nodeOf(map, link.b), done = legOf(link) !== null
  const look = LOOKS[done ? 'measured' : 'sketched']
  return (
    <section>
      <div className="survey-row"><span>From <b>{a?.name}</b> to <b>{b?.name}</b></span><button type="button" onClick={removeChosen}>Remove</button></div>
      <label>Type<select value={link.kind} onChange={(e) => patchLink(link.id, { kind: e.target.value as LinkKind })}>{options(LINK_KINDS)}</select></label>
      <div className="survey-row">
        <Num label="Distance" unit="m" min={0} value={link.distance} onChange={(v) => patchLink(link.id, { distance: v || null, rise: v ? Math.max(-v, Math.min(v, link.rise)) : link.rise }, 'distance')} />
        <Num label="Up (+) or down (−)" unit="m" min={link.distance ? -link.distance : undefined} max={link.distance ?? undefined} value={link.rise} onChange={(v) => patchLink(link.id, { rise: v ?? 0 }, 'rise')} />
      </div>
      <Direction value={link.bearing} into={headingInto(map, link.a)} onChange={(v) => patchLink(link.id, { bearing: v === null ? null : turnTo(v) }, 'bearing')} />
      <small style={{ color: look.color }}>{done ? 'Measured' : `Sketched: ${link.distance ? 'the direction' : 'the distance'} is missing`}</small>
      <label className="survey-check"><input type="checkbox" checked={link.oneWay} onChange={(e) => patchLink(link.id, { oneWay: e.target.checked })} /> One way only, such as a drop</label>
      <button type="button" onClick={() => patchLink(link.id, { a: link.b, b: link.a, bearing: link.bearing == null ? null : turnTo(link.bearing + 180), rise: -link.rise || 0 })}>Turn around</button>
      <Hazards value={link.hazards} onChange={(hazards) => patchLink(link.id, { hazards })} />
      <label>Notes<textarea rows={2} maxLength={MOST.note} value={link.note} onChange={(e) => patchLink(link.id, { note: e.target.value }, 'note')} /></label>
    </section>
  )
}

function PickPicture({ label, onPick }: { label: string; onPick: (file: File) => Promise<string | null> }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  return (
    <>
      <button type="button" onClick={() => input.current?.click()}>{label}</button>
      <input ref={input} type="file" accept="image/*" hidden onChange={async (e) => {
        const file = e.target.files?.[0]
        // The same file can be chosen again.
        e.target.value = ''
        if (file) setError(await onPick(file) ?? '')
      }} />
      {error && <small role="alert">{error}</small>}
    </>
  )
}

function Photo({ picture }: { picture: Picture }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [large, setLarge] = useState(false)
  useEffect(() => {
    let on = true
    void pictureOf(picture.id).then((image) => {
      const el = canvas.current
      if (!on || !el || !image) return
      el.width = large ? image.width : 240
      el.height = Math.round(el.width * (image.height / image.width))
      el.getContext('2d')!.drawImage(image, 0, 0, el.width, el.height)
    })
    return () => { on = false }
  }, [picture.id, large])
  return (
    <figure className={large ? 'large' : ''}>
      <button type="button" aria-label={large ? 'Make the photo small' : `Show ${picture.name || 'the photo'} larger`} onClick={() => setLarge(!large)}><canvas ref={canvas} /></button>
      <figcaption>{picture.name}<button type="button" onClick={() => edit((m) => ({ ...m, pictures: m.pictures.filter((p) => p.id !== picture.id) }))}>Remove</button></figcaption>
    </figure>
  )
}

/** Sketches and screenshots to draw over. */
function Pictures({ map, level, center }: { map: CaveMap; level: number; center: Center }) {
  const chosen = useCaves((s) => s.chosen)
  const plans = map.pictures.filter((p) => p.kind === 'plan' && p.level === level)
  return (
    <section>
      <strong>Pictures to draw over</strong>
      {plans.map((p) => (
        <div key={p.id} className="survey-row">
          <button type="button" className="cave-name" aria-pressed={chosen?.id === p.id} onClick={() => { useCaves.setState({ tool: 'move' }); choose({ type: 'picture', id: p.id }) }}>{p.name || 'Picture'}</button>
          <button type="button" onClick={() => patchPicture(p.id, { visible: !p.visible })}>{p.visible ? 'Hide' : 'Show'}</button>
        </div>
      ))}
      <PickPicture label="Add a sketch or screenshot" onPick={(f) => addPicture(f, null, center())} />
    </section>
  )
}

function PictureForm({ picture }: { picture: Picture }) {
  const tool = useCaves((s) => s.tool), scale = useCaves((s) => s.scale)
  const [real, setReal] = useState<number | null>(null)
  const drawn = scale.length === 2 ? Math.hypot(scale[1][0] - scale[0][0], scale[1][1] - scale[0][1]) : 0
  const resize = () => {
    if (!real || !drawn) return
    // The first of the two points stays where it is.
    const by = real / drawn, [x, y] = scale[0]
    patchPicture(picture.id, { width: Math.min(MOST.reach, picture.width * by), x: x + (picture.x - x) * by, y: y + (picture.y - y) * by })
    useCaves.setState({ tool: 'move', scale: [] })
  }
  return (
    <section>
      <div className="survey-row"><input aria-label="Name of this picture" maxLength={MOST.name} value={picture.name} onChange={(e) => patchPicture(picture.id, { name: e.target.value }, 'name')} /><button type="button" onClick={removeChosen}>Remove</button></div>
      <small>Drag the picture to move it.</small>
      <label className="survey-slide">Opacity<output>{Math.round(picture.opacity * 100)}%</output><input type="range" min={0.05} max={1} step={0.05} value={picture.opacity} onChange={(e) => patchPicture(picture.id, { opacity: Number(e.target.value) }, 'opacity')} /></label>
      <label className="survey-slide">Turn<output>{Math.round(picture.turn)}°</output><input type="range" min={-180} max={180} value={picture.turn} onChange={(e) => patchPicture(picture.id, { turn: Number(e.target.value) }, 'turn')} /></label>
      <Num label="Width of the picture" unit="m" min={0.1} value={picture.width} onChange={(v) => { if (v) patchPicture(picture.id, { width: v }, 'width') }} />
      <button type="button" aria-pressed={tool === 'scale'} onClick={() => useCaves.setState({ tool: tool === 'scale' ? 'move' : 'scale', scale: [] })}>Set the size from a known distance</button>
      {tool === 'scale' && (scale.length < 2 ? <small>Click two spots that you know the distance between.</small> : (
        <form className="survey-row" onSubmit={(e) => { e.preventDefault(); resize() }}><Num label="They are apart" unit="m" min={0.1} value={real} onChange={setReal} /><button type="submit" disabled={!real}>Apply</button></form>
      ))}
    </section>
  )
}

function SaveFile({ map }: { map: CaveMap }) {
  const [pictures, setPictures] = useState(false)
  return (
    <>
      <button type="button" onClick={() => void exportCave(pictures).catch(() => useNavStore.getState().setHint('The map could not be saved as a file.'))}>Save as a file to share</button>
      {map.pictures.length > 0 && <label className="survey-check"><input type="checkbox" checked={pictures} onChange={(e) => setPictures(e.target.checked)} /> Put my {map.pictures.length} pictures in the file</label>}
      <small>{pictures ? 'Only share pictures that you made or may pass on.' : 'Your pictures stay on this computer.'} The file holds the confirmed positions, but not where you are.</small>
    </>
  )
}
