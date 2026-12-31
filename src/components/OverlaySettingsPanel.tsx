import { ShipMark } from '@/components/ShipMark'
import { SHIP_ICONS, type ShipIconId } from '@/map/shipIcons'
import { DashPanel } from '@/components/DashCard'
import { loadShips } from '@/data/ships'
import { LAYOUTS } from '@/nav/dash'
import { MAKER_THEMES, ON_FOOT, SHIP_THEMES, cabins, pickTheme, themeById, type Flown } from '@/nav/themes'
import { changeSetup, forgetSetup, placeFor, useCockpit, useSetups } from '@/store/cockpitStore'
import type { CardStyle } from '@/store/overlayStore'
import { CARD, RING, STRIP, type CardSettings } from '../../electron/services/cardPlacement'
import { UpdateStatus } from './UpdatePrompt'
import { useUpdate } from '@/store/updateStore'
import { panelPath } from '@/nav/cardFold'
import { DISC } from '@/nav/globeView'
import { bandArc, bandPath, onBand, ringPose, shares } from '@/nav/ringFold'
import { useTrail } from '@/store/trailStore'
import { hotkeyTrouble, useHotkeys } from '@/store/hotkeyStore'
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { TelemetryPanel } from './Telemetry'
import { NAV_STATUS_TIP, NavFeedback } from '@/components/NavFeedback'
import { Folds, PanelSection } from '@/components/PanelSection'
import { Tip } from '@/components/Tip'
import {
  useOverlayStore,
  type FollowHeading,
  type NavHudPlacement,
  type OverlayDisplay,
  type RenderStyle,
} from '@/store/overlayStore'
import { SERVICE } from '@/store/dangerStore'
import { leave } from '@/store/passengerStore'
import { useNavStore } from '@/store/navStore'
import { togglePinned, useWindowStore } from '@/store/windowStore'
import { foldKey, toggleFold, unfold, useSettingsFolds } from '@/store/settingsFolds'
import { TextureProgress } from '@/components/TextureJobBar'
import type { HiResProgress, TextureJob } from '../../electron/services/hiResTextures'

const VERSEGUIDE_TEXTURES = 'https://verseguide.com/tools/textures'
const SPHEREX_MAP = 'https://www.jpl.nasa.gov/images/pia26600-spherexs-first-all-sky-map/'

function openExternal(url: string) {
  if (window.scNav?.openExternal) void window.scNav.openExternal(url)
  else window.open(url, '_blank', 'noopener')
}

function openVerseGuide() {
  openExternal(VERSEGUIDE_TEXTURES)
}

function packLabel(ready: number | null, total: number) {
  if (ready == null) return 'Checking what is installed…'
  if (total > 0 && ready >= total) return 'Installed.'
  if (ready > 0) return `${ready} of ${total} installed.`
  return 'Not installed.'
}

function OptionalDownloads() {
  const [job, setJob] = useState<HiResProgress | null>(null)
  const [liteReady, setLiteReady] = useState<number | null>(null)
  const [hiReady, setHiReady] = useState<number | null>(null)
  const [total, setTotal] = useState(29)
  const native = typeof window !== 'undefined' && Boolean(window.scNav?.ensureTexturePack || window.scNav?.ensureHiResTextures)

  useEffect(() => {
    if (!window.scNav?.onHiResProgress) return
    const pull = (next: HiResProgress) => {
      setLiteReady(next.liteReady)
      setHiReady(next.hiReady)
      setTotal(next.total)
      if (next.phase !== 'idle') setJob(next)
    }
    const status = window.scNav.textureStatus ?? window.scNav.hiResStatus
    if (status) void status().then(pull)
    return window.scNav.onHiResProgress(pull)
  }, [])

  const busy = job?.phase === 'downloading' || job?.phase === 'installing'
  const showJob =
    job &&
    (job.phase === 'downloading' ||
      job.phase === 'installing' ||
      job.phase === 'error' ||
      (job.phase === 'done' && job.ready < job.total))

  const bothDone = liteReady != null && hiReady != null && total > 0 && liteReady >= total && hiReady >= total

  const start = (tier: TextureJob) => {
    const ready =
      tier === 'both' ? Math.min(liteReady ?? 0, hiReady ?? 0) : tier === '2k' ? (liteReady ?? 0) : (hiReady ?? 0)
    const message =
      tier === 'both' ? 'Starting 2K and 8K download…' : tier === '2k' ? 'Starting 2K download…' : 'Starting 8K download…'
    setJob({
      phase: 'downloading',
      tier,
      ready,
      total,
      liteReady: liteReady ?? 0,
      hiReady: hiReady ?? 0,
      current: '',
      message,
      fraction: 0,
      bytes: 0,
      bytesTotal: 0,
    })
    const run = window.scNav?.ensureTexturePack
      ? window.scNav.ensureTexturePack(tier)
      : Promise.reject(new Error('Restart the overlay to download texture packs.'))
    void run
      .then((next) => {
        if (!next || next.phase === 'idle') return
        setLiteReady(next.liteReady)
        setHiReady(next.hiReady)
        setTotal(next.total)
        setJob(next)
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Download failed'
        setJob((prev) => (prev ? { ...prev, phase: 'error', message, fraction: 0 } : prev))
      })
  }

  const buttonLabel = (tier: TextureJob, ready: number | null) => {
    if (busy && job?.tier === tier) return 'Working…'
    if (tier === 'both') {
      if (bothDone) return 'Installed'
      if ((liteReady ?? 0) > 0 || (hiReady ?? 0) > 0) return 'Resume both'
      return 'Install both'
    }
    if (ready != null && ready >= total && total > 0) return 'Installed'
    if (ready) return tier === '2k' ? 'Resume 2K' : 'Resume 8K'
    return tier === '2k' ? 'Download 2K' : 'Download 8K'
  }

  return (
    <PanelSection
      title="Optional downloads"
      tip="Placeholders draw immediately. Each VerseGuide archive is unpacked and then deleted. Install both writes the 2K and 8K maps from that one download."
      alert={job?.phase === 'error' && job.message}
    >
      <div className="set-pack">
        <span>Built-in placeholders</span>
        <span className="set-badge">ALWAYS ON</span>
      </div>
      <div className="set-pack">
        <Tip about="2K surface pack" tip={<><p>{packLabel(liteReady, total)}</p><p>Lighter install, about 1 MB per body. Used for the whole map, including the overview.</p></>}>2K surface pack</Tip>
      </div>
      <div className="set-pack">
        <Tip about="8K surface pack" tip={<><p>{packLabel(hiReady, total)}</p><p>Full detail for close-ups. Much larger on disk and in memory than the 2K pack.</p></>}>8K surface pack</Tip>
      </div>
      <div className="ovl-row">
        <button
          type="button"
          className="ghost-btn"
          disabled={!native || busy || (liteReady != null && total > 0 && liteReady >= total)}
          onClick={() => start('2k')}
        >
          {buttonLabel('2k', liteReady)}
        </button>
        <button
          type="button"
          className="ghost-btn"
          disabled={!native || busy || (hiReady != null && total > 0 && hiReady >= total)}
          onClick={() => start('8k')}
        >
          {buttonLabel('8k', hiReady)}
        </button>
        <button
          type="button"
          className="ghost-btn"
          disabled={!native || busy || bothDone}
          onClick={() => start('both')}
        >
          {buttonLabel('both', null)}
        </button>
      </div>
      {showJob && <TextureProgress progress={job} className="in-panel" />}
      <Toggle
        label="Use 8K up close"
        k="hiResTextures"
        hint="After the 8K pack is installed, close-ups use it. Everything else stays on the 2K pack when that is installed."
      />
      {!native && <p className="muted ovl-note">Download runs in the desktop app.</p>}
      <p className="muted ovl-note">
        Surface maps are hosted by{' '}
        <button type="button" className="ovl-credit" onClick={openVerseGuide}>
          VerseGuide
        </button>
        .
      </p>
    </PanelSection>
  )
}

type Anchor = 'tl' | 'tc' | 'tr' | 'cl' | 'c' | 'cr' | 'bl' | 'bc' | 'br'

const ANCHORS: Anchor[] = ['tl', 'tc', 'tr', 'cl', 'c', 'cr', 'bl', 'bc', 'br']

const SIZE_PRESETS: { id: string; label: string; width: number; height: number }[] = [
  { id: 'mini', label: 'Minimap', width: 0.24, height: 0.34 },
  { id: 'compact', label: 'Compact', width: 0.34, height: 0.5 },
  { id: 'medium', label: 'Medium', width: 0.48, height: 0.68 },
  { id: 'large', label: 'Large', width: 0.62, height: 0.86 },
  { id: 'side', label: 'Sidebar', width: 0.3, height: 0.96 },
  { id: 'full', label: 'Full', width: 1, height: 1 },
]

const STYLES: { id: RenderStyle; label: string }[] = [
  { id: 'textured', label: 'Textured' },
  { id: 'color', label: 'Color' },
  { id: 'outline', label: 'Outline' },
  { id: 'wireframe', label: 'Wireframe' },
]

const ROUTE_SWATCHES = ['#39ff9c', '#3dd6ff', '#ff8a2a', '#ffd84a', '#ff4f9a', '#ffffff']
const TRAIL_SWATCHES = ['#ffb347', '#ff4f9a', '#ffd84a', '#39ff9c', '#3dd6ff', '#ffffff']
const LABEL_SWATCHES = ['#ffffff', '#d7f1ff', '#5ec8ff', '#ffc86a', '#39ff9c']

type HotkeyId =
  | 'toggleVisible'
  | 'seatbeltSign'
  | 'passengerList'
  | 'toggleInteractive'
  | 'toggleChrome'
  | 'toggleBackground'
  | 'toggleFollow'
  | 'miniZoomIn'
  | 'miniZoomOut'
  | 'miniZoomReset'
  | 'logOre'
  | 'nextOre'
  | 'reportPvp'
  | 'reportGriefing'
  | 'areaActive'
  | 'areaQuiet'
  | 'caveCrumb'
  | 'caveBack'
  | 'toggleAlwaysOnTop'
  | 'showLocation'

const HOTKEY_LABELS: Record<HotkeyId, string> = {
  toggleVisible: 'Hide / show overlay',
  seatbeltSign: 'Seatbelt sign on / off',
  passengerList: 'Passenger flights list',
  toggleAlwaysOnTop: 'Always on top (framed)',
  toggleInteractive: 'Game mode on / off',
  toggleChrome: 'Frame on / off',
  toggleBackground: 'Map background on / off',
  toggleFollow: 'Follow player',
  miniZoomIn: 'Mini map zoom in',
  miniZoomOut: 'Mini map zoom out',
  miniZoomReset: 'Mini map reset zoom',
  logOre: 'Log the chosen ore here',
  nextOre: 'Choose the next ore',
  reportPvp: 'Report PvP here',
  reportGriefing: 'Report griefing here',
  areaActive: 'Reported area: still there / take the safer route',
  areaQuiet: 'Reported area: not there / cancel a report / keep the route',
  caveCrumb: 'Drop a breadcrumb in a cave',
  caveBack: 'Back at the breadcrumb before',
  showLocation: 'Send /showlocation once',
}

const REPORT_KEYS: HotkeyId[] = ['reportPvp', 'reportGriefing', 'areaActive', 'areaQuiet']
const HOTKEY_GROUPS: [string, HotkeyId[]][] = [
  ['Window', ['toggleVisible', 'toggleAlwaysOnTop', 'toggleInteractive', 'toggleChrome', 'toggleBackground']],
  ['Ore finds', ['logOre', 'nextOre']],
  ['Navigation and mini map', ['toggleFollow', 'showLocation', 'miniZoomIn', 'miniZoomOut', 'miniZoomReset']],
  ['Caves and interiors', ['caveCrumb', 'caveBack']],
  ['Passengers', ['seatbeltSign', 'passengerList']],
  ['PvP and griefing', REPORT_KEYS],
]

function acceleratorFrom(e: KeyboardEvent<HTMLInputElement>): string | null {
  const key = e.key
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null
  const parts: string[] = []
  if (e.ctrlKey) parts.push('CommandOrControl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  let k = key.length === 1 ? key.toUpperCase() : key
  if (k === ' ') k = 'Space'
  if (k === '+') k = 'Plus'
  if (e.code === 'NumpadAdd') k = 'numadd'
  if (e.code === 'NumpadSubtract') k = 'numsub'
  if (k.startsWith('Arrow')) k = k.slice(5)
  parts.push(k)
  return parts.length > 1 || /^F\d+$/.test(k) ? parts.join('+') : null
}

function prettyAccel(accel: string) {
  return accel.replace('CommandOrControl', 'Ctrl')
}

/** The keys that belong to a block, with a way to change them. */
function KeyList({ ids, hotkeys, onEdit }: { ids: HotkeyId[]; hotkeys: Record<HotkeyId, string> | null; onEdit: (ids: HotkeyId[]) => void }) {
  if (!hotkeys) return <p className="muted">Hotkeys are available in the desktop app.</p>
  return (
    <>
      <dl className="set-keys">
        {ids.map((id) => <div key={id}><dt>{HOTKEY_LABELS[id]}</dt><dd>{prettyAccel(hotkeys[id] || 'Unassigned')}</dd></div>)}
      </dl>
      <button type="button" className="ovl-chip" onClick={() => onEdit(ids)}>Edit hotkeys</button>
    </>
  )
}

function Toggle({
  label,
  k,
  hint,
  tip,
  off = (go) => go(),
}: {
  /** Gets what switches it off, and may ask the player first. */
  off?: (go: () => void) => void
  label: string
  k: keyof OverlayDisplay
  hint?: string
  /** Help behind an i, in the place of a hint. */
  tip?: ReactNode
}) {
  const value = useOverlayStore((s) => s[k]) as boolean
  const set = useOverlayStore((s) => s.set)
  const row = (
    <label className="ovl-toggle" title={hint}>
      <input
        type="checkbox"
        className="ovl-switch-input"
        checked={value}
        onChange={(e) => (e.target.checked ? set({ [k]: true }) : off(() => set({ [k]: false })))}
      />
      <span className="ovl-switch" aria-hidden />
      <span className="ovl-toggle-label">{label}</span>
    </label>
  )
  return tip ? <Tip about={label} tip={tip}>{row}</Tip> : row
}

function Slider({
  label,
  k,
  min,
  max,
  step,
  format = (v: number) => `${Math.round(v * 100)}%`,
}: {
  label: string
  k:
    | 'opacity'
    | 'gameCardOpacity'
    | 'routeWidth'
    | 'uiScale'
    | 'skyBrightness'
    | 'titleDelaySeconds'
  min: number
  max: number
  step: number
  format?: (v: number) => string
}) {
  const value = useOverlayStore((s) => s[k])
  const set = useOverlayStore((s) => s.set)
  return (
    <label className="ovl-slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set({ [k]: Number(e.target.value) })}
      />
      <span className="ovl-value">{format(value)}</span>
    </label>
  )
}

/** Placement of the in-game flight card. Kept with the window settings, because Electron places it. */
function GameModeSection({ hotkey }: { hotkey?: string }) {
  const setInteractive = useNavStore((n) => n.setInteractive)
  const interactive = useNavStore((n) => n.interactive)
  const native = Boolean(window.scNav)
  const spread = useOverlayStore((s) => s.cardStyle) === 'dash'
  const [card, setCard] = useState<CardSettings>({ corner: 'bl', width: 0.36, screen: 'main', place: null, strip: 'off', shape: 'card' })
  // Read again on the way back to the map, since the preview changes size and place.
  useEffect(() => {
    void window.scNav?.getSettings().then((cfg) => cfg.gameCard && setCard(cfg.gameCard))
  }, [interactive])
  const change = (patch: Partial<CardSettings>) => {
    setCard({ ...card, ...patch })
    void window.scNav?.setSettings({ gameCard: patch })
  }
  const chips = <K extends 'corner' | 'screen'>(k: K, options: [CardSettings[K], string][]) => (
    <div className="ovl-chips">
      {options.map(([id, label]) => (
        <button key={id} type="button" className={`ovl-chip ${card[k] === id && !card.place ? 'active' : ''}`} onClick={() => change({ [k]: id, place: null } as Partial<CardSettings>)}>
          {label}
        </button>
      ))}
    </div>
  )
  return (
    <PanelSection title="Game mode" tip={`Swaps the map for a small flight card over the game. Clicks go to the game.${hotkey ? ` ${prettyAccel(hotkey)} switches back and forth.` : ''}`}>
      <div className="ovl-chips">
        <button
          type="button"
          className="ovl-chip active"
          disabled={!native}
          onClick={() => void window.scNav.setInteractive(false).then(setInteractive)}
        >
          Enter game mode
        </button>
        <button
          type="button"
          className="ovl-chip"
          disabled={!native}
          title="Shows the card on screen. Drag it to move it, or drag a corner to resize it."
          onClick={() => placeFor(null)}
        >
          {spread ? 'Arrange pieces' : 'Move and resize card'}
        </button>
      </div>
      {!spread && <div className="ovl-row">
        <span>Corner</span>
        {chips('corner', [['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']])}
      </div>}
      <div className="ovl-row">
        <span>Screen</span>
        {chips('screen', [['main', 'Main screen'], ['current', 'Same as the map']])}
      </div>
      {!spread && <label className="ovl-slider">
        <span>Card size</span>
        <input type="range" min={0.08} max={0.6} step={0.01} value={card.width} onChange={(e) => change({ width: Number(e.target.value) })} />
        <span className="ovl-value">{Math.round((card.width / 0.36) * 100)}%</span>
      </label>}
      <Slider label="Background" k="gameCardOpacity" min={0.2} max={1} step={0.05} />
    </PanelSection>
  )
}

/** Pieces round the edge of a windscreen. */
function DashPreview() {
  const { map, main1, main2, ship } = LAYOUTS.fighter
  const box = (p: typeof map) => ({ x: (p.x + 0.89) * 300, y: p.y * 300 - 96, width: p.width * 300, height: p.height * 300 })
  const m = box(map)
  return (
    <svg viewBox="0 0 534 210" aria-hidden>
      <path d="M8 200L70 60Q267 -10 464 60L526 200Z" fill="#0d2233" stroke="#33536b" strokeWidth={3} />
      {[map, main1, main2, ship].map((p, i) => <rect key={i} {...box(p)} rx={4} fill="#080c11" stroke="#8d98a3" strokeWidth={2} />)}
      <circle cx={m.x + m.width / 2} cy={m.y + m.height / 2} r={m.height * 0.38} fill="#2f6b8f" stroke="#c9d2da" strokeWidth={2} />
      {[main1, main2].flatMap((p, i) => [0.2, 0.62].map((y) => <rect key={`${i}${y}`} x={box(p).x + 7} y={box(p).y + box(p).height * y} width={32} height={9} rx={3} fill="#fff" />))}
    </svg>
  )
}

/** A small drawing of each flight card style, made from the same outlines as the real ones. */
function StylePreview({ id }: { id: OverlayDisplay['cardStyle'] }) {
  if (id === 'dash') return <DashPreview />
  const ring = id === 'ring'
  const pose = ringPose(0, 0, 'top')
  const cuts = shares([1, 1, 1.45, 1.45, 1.45, 1.45, 1, 1])
  const globe = ring ? { x: pose.centre.x, y: pose.centre.y } : DISC
  const plate = { fill: '#080c11', stroke: '#8d98a3', strokeWidth: 3 }
  return (
    <svg viewBox={ring ? `0 0 ${RING.size} ${RING.size}` : `0 -4 ${CARD.width} ${CARD.height + STRIP.gap + STRIP.row + 8}`} aria-hidden>
      <defs><radialGradient id={`style-${id}`} cx="0.35" cy="0.3"><stop offset="0" stopColor="#7ec3e6" /><stop offset="0.55" stopColor="#2f6b8f" /><stop offset="1" stopColor="#081827" /></radialGradient></defs>
      {ring ? (
        <>
          <circle cx={globe.x} cy={globe.y} r={208} fill={plate.fill} />
          <path d={bandPath(pose)} {...plate} />
          {cuts.map(({ from, to }, i) => {
            const [a, b] = [onBand(pose, from, 33), onBand(pose, from, -33)]
            const mid = (from + to) / 2
            const half = (to - from) * 0.28
            return (
              <g key={i} fill="none" strokeLinecap="round">
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={plate.stroke} strokeWidth={3} />
                <path d={bandArc(pose, mid - half, mid + half)} stroke={i > 1 && i < 6 ? '#fff' : '#8fa3b3'} strokeWidth={i > 1 && i < 6 ? 18 : 11} />
              </g>
            )
          })}
        </>
      ) : (
        <>
          <path d={panelPath({ x: 0, y: 0, width: CARD.width, height: CARD.height, cut: 20 })} {...plate} />
          <path d={panelPath({ x: 0, y: CARD.height + STRIP.gap, width: CARD.width, height: STRIP.row, cut: 10 })} {...plate} />
          <line x1={425} x2={425} y1={23} y2={391} stroke={plate.stroke} strokeWidth={3} />
          {[0, 1, 2, 3].map((i) => <rect key={i} x={440} y={56 + i * 93} width={118 - (i % 2) * 26} height={22} rx={8} fill="#fff" />)}
          {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={20 + i * 119} y={CARD.height + 28} width={78} height={14} rx={6} fill="#8fa3b3" />)}
        </>
      )}
      <circle cx={globe.x} cy={globe.y} r={DISC.r} fill={`url(#style-${id})`} />
      <circle cx={globe.x} cy={globe.y} r={172} fill="none" stroke="#c9d2da" strokeWidth={3} />
      <path d="M0 -26L18 19L0 10L-18 19Z" transform={`translate(${globe.x} ${globe.y})`} fill="#fff" stroke="#04141a" strokeWidth={3} />
    </svg>
  )
}

const STYLE_NAMES: Record<CardStyle, string> = { card: 'Rectangle', ring: 'Circle', dash: 'Separate pieces' }

function ThemeOptions({ first }: { first: [string, string] }) {
  return (
    <>
      <option value={first[0]}>{first[1]}</option>
      <option value="standard">Standard</option>
      <optgroup label="Manufacturers">{MAKER_THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
      <optgroup label="Ships">{SHIP_THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
    </>
  )
}

const SAMPLE = [{ key: 'a', label: 'HDG', value: '068°' }, { key: 'b', label: 'SPEED', value: '285', unit: 'm/s' }, { key: 'c', label: 'HEIGHT AGL', value: '830', unit: 'm' }]

/** Look of the overlay in the game. */
function ThemeSection() {
  const choice = useOverlayStore((s) => s.theme)
  const set = useOverlayStore((s) => s.set)
  const flown = useCockpit((s) => s.flown)
  const theme = pickTheme(choice, flown)
  return (
    <PanelSection title="Theme" tip="Colours and panel shapes of the overlay in the game. Warnings and your destination keep their colours in every theme.">
      <label className="theme-row">
        <span>Theme</span>
        <select value={themeById(choice) ? choice : 'auto'} onChange={(e) => set({ theme: e.target.value })}><ThemeOptions first={['auto', 'Match my ship']} /></select>
      </label>
      <div className="theme-sample"><DashPanel cells={SAMPLE} piece={{ x: 0, y: 0, width: 0.52, height: 0.085, on: true }} theme={theme} fill={1} /></div>
      <p className="ovl-note">{choice === 'auto'
        ? flown && flown.key !== 'foot' ? `Now: ${flown.name}${theme.name === flown.name ? '' : `, in ${theme.name}`}` : 'Changes with the ship you fly. Needs game telemetry.'
        : theme.name}</p>
    </PanelSection>
  )
}

/** Placement, style and theme for one ship at a time. */
function ShipSetups() {
  const setups = useSetups((s) => s.ships)
  const flown = useCockpit((s) => s.flown)
  const [ships, setShips] = useState<Flown[]>([])
  useEffect(() => void loadShips().then((list) => setShips(cabins(list))).catch(() => undefined), [])
  const listed = Object.values(setups).filter((s) => s.style || s.theme || s.pieces || s.moved || s.listed)
  const free = [ON_FOOT, ...ships].filter((s) => !listed.some((l) => l.key === s.key))
  const add = (key: string) => {
    const ship = free.find((s) => s.key === key) ?? (flown?.key === key ? flown : undefined)
    if (ship) changeSetup(ship, { listed: true })
  }
  const known = flown && !listed.some((l) => l.key === flown.key)
  return (
    <PanelSection title="Ship setups" tip="Give a ship its own overlay. It moves there by itself when you take the seat. Needs game telemetry.">
      <label className="theme-row">
        <span>Add a ship</span>
        <select value="" onChange={(e) => add(e.target.value)}>
          <option value="">Choose…</option>
          {known && <option value={flown.key}>{flown.name} (now)</option>}
          {free.filter((s) => s.key !== flown?.key).map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </select>
      </label>
      {listed.map((s) => (
        <div key={s.key} className="ship-setup">
          <header><strong>{s.name}</strong><span>{s.pieces || s.moved ? 'Own place' : 'Usual place'}</span></header>
          <div>
            <select aria-label={`Style in ${s.name}`} value={s.style ?? ''} onChange={(e) => changeSetup(s, { style: (e.target.value || undefined) as CardStyle | undefined })}>
              <option value="">Usual style</option>
              {(Object.keys(STYLE_NAMES) as CardStyle[]).map((id) => <option key={id} value={id}>{STYLE_NAMES[id]}</option>)}
            </select>
            <select aria-label={`Theme in ${s.name}`} value={s.theme ?? ''} onChange={(e) => changeSetup(s, { theme: e.target.value || undefined })}><ThemeOptions first={['', 'Usual theme']} /></select>
          </div>
          <footer>
            <button type="button" className="ovl-chip" disabled={!window.scNav} onClick={() => placeFor(s)}>Place on screen</button>
            <button type="button" className="ovl-chip" onClick={() => forgetSetup(s.key)}>Remove</button>
          </footer>
        </div>
      ))}
    </PanelSection>
  )
}

const TransitionPreview = lazy(() => import('./TransitionPreview'))

const sections = [
  ['map', 'Map'],
  ['overlay', 'Overlay'],
  ['navigation', 'Navigation'],
  ['telemetry', 'Telemetry'],
  ['reports', 'Reports'],
  ['hotkeys', 'Hotkeys'],
  ['app', 'App'],
] as const

export type SettingsSection = typeof sections[number][0]

export function OverlaySettingsPanel({ section, onSection }: {
  section: SettingsSection
  onSection: (id: SettingsSection) => void
}) {
  const [testing, setTesting] = useState(false)
  const interactive = useNavStore(n => n.interactive)
  useEffect(() => {
    if (!interactive || section !== 'overlay') setTesting(false)
  }, [interactive, section])
  const unfolded = useSettingsFolds((f) => f.open)
  const update = useUpdate((u) => u.state)
  const board = useRef<HTMLDivElement>(null)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const select = (id: SettingsSection) => {
    if (id === section) return
    board.current?.parentElement?.scrollTo({ top: 0 })
    onSection(id)
  }
  /** Opens the hotkey blocks that hold these, and goes to the first. */
  const editKeys = (ids: HotkeyId[]) => {
    unfold(...HOTKEY_GROUPS.filter(([, keys]) => keys.some((k) => ids.includes(k))).map(([title]) => foldKey('hotkeys', title)))
    select('hotkeys')
    requestAnimationFrame(() => document.getElementById(ids[0])?.focus())
  }
  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = sections.length
    const next = event.key === 'ArrowRight' ? (index+1)%count
      : event.key === 'ArrowLeft' ? (index+count-1)%count
      : event.key === 'Home' ? 0 : event.key === 'End' ? count-1 : -1
    if (next < 0) return
    event.preventDefault()
    tabs.current[next]?.focus({ preventScroll: true })
    select(sections[next][0])
  }
  const s = useOverlayStore()
  const logStatus = useNavStore((n) => n.logStatus)
  // Messages of gameLogWatcher.ts that the player has to do something about stay on the page.
  const logTrouble = /^(No Game\.log|Waiting for|Failed)/.test(logStatus ?? '')
  const [anchor, setAnchor] = useState<Anchor>('tr')
  const [sizeId, setSizeId] = useState('medium')
  const [hotkeys, setHotkeys] = useState<Record<HotkeyId, string> | null>(null)
  const [hotkeyMsg, setHotkeyMsg] = useState<string | null>(null)
  const hotkeyState = useHotkeys()
  const trouble = hotkeyTrouble(hotkeyState)
  const native = typeof window !== 'undefined' && Boolean(window.scNav)
  const pinned = useWindowStore((w) => w.pinned)

  useEffect(() => {
    if (!native) return
    void window.scNav.getSettings().then((cfg) => setHotkeys({ ...cfg.hotkeys }))
  }, [native])

  const applyBounds = (nextAnchor: Anchor, nextSize: string) => {
    setAnchor(nextAnchor)
    setSizeId(nextSize)
    const size = SIZE_PRESETS.find((p) => p.id === nextSize) ?? SIZE_PRESETS[2]
    if (!native) return
    void window.scNav.setBoundsPreset({
      anchor: nextAnchor,
      width: size.width,
      height: size.height,
      margin: size.id === 'full' ? 0 : 12,
    })
  }

  const saveHotkeys = async () => {
    if (!hotkeys || !native) return
    const res = await window.scNav.setSettings({ hotkeys })
    setHotkeyMsg(
      res.hotkeyErrors?.length
        ? `Could not bind: ${res.hotkeyErrors.map(prettyAccel).join(', ')}`
        : 'Hotkeys saved',
    )
  }

  const pages = {
    map: (
      <div className="set-columns">
        <div className="set-col">
          <PanelSection title="Background & orbits">
            <div className="ovl-grid">
              <Toggle
                label="Map background"
                k="showBackground"
                hint="Ctrl+Shift+B — opaque space fill. Off = transparent so the game shows through"
              />
              <Toggle label="Orbit lines" k="showOrbits" />
              <div className="backdrop-pick">
                <Tip about="the backdrop" tip={<>
                  Each system has its own starfield. The skybox uses the{' '}
                  <button type="button" className="ovl-credit" onClick={() => openExternal(SPHEREX_MAP)}>
                    NASA/JPL-Caltech SPHEREx
                  </button>{' '}
                  all-sky map. Infrared shows dust and gas. Night sky is stars and galaxies.
                  Rotate the map to look around.
                </>}><span className="ovl-toggle-label">Backdrop</span></Tip>
                <div className="ovl-chips" role="radiogroup" aria-label="Backdrop">
                  {(
                    [
                      ['off', 'Off'],
                      ['stars', 'Starfield'],
                      ['universe', 'Skybox'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={s.backdrop === id}
                      title="Drawn only while map background is on"
                      className={`ovl-chip${s.backdrop === id ? ' active' : ''}`}
                      onClick={() => s.set({ backdrop: id })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="ovl-toggle-label">Skybox image</span>
                <div className="ovl-chips" role="radiogroup" aria-label="Skybox image">
                  {(
                    [
                      ['infrared', 'Infrared'],
                      ['night', 'Night sky'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={s.universeMap === id}
                      title="Choose the skybox panorama"
                      className={`ovl-chip${s.universeMap === id ? ' active' : ''}`}
                      onClick={() => s.set({ universeMap: id, backdrop: 'universe' })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <Slider
                  label="Sky brightness"
                  k="skyBrightness"
                  min={0.15}
                  max={1}
                  step={0.05}
                />
              </div>
            </div>
          </PanelSection>

          <PanelSection title="Labels & details">
            <div className="ovl-grid">
              <Toggle label="Overview labels" k="showLabels" hint="Show names for stars, planets and belts. Hover or select other locations to see their names." />
              <Toggle
                label="Auto-open info panel"
                k="autoInfoPanel"
                hint="Open details when zooming into a POI; off = only via the circled i"
              />
            </div>
            <div className="ovl-row">
              <span>Title colour</span>
              <div className="ovl-swatches">
                {LABEL_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`ovl-swatch ${s.labelColor.toLowerCase() === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => s.set({ labelColor: c })}
                    aria-label={`Title colour ${c}`}
                  />
                ))}
                <label className="ovl-color" title="Object title colour">
                  <input type="color" value={s.labelColor} onChange={(e) => s.set({ labelColor: e.target.value })} />
                </label>
              </div>
            </div>
          </PanelSection>

          <PanelSection title="Renderer" tip="How bodies are drawn.">
            <div className="ovl-chips">
              {STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`ovl-chip ${s.renderStyle === st.id ? 'active' : ''}`}
                  onClick={() => s.set({ renderStyle: st.id })}
                >
                  {st.label}
                </button>
              ))}
              <label className="ovl-color" title="Outline / wireframe / tint colour">
                <input type="color" value={s.styleColor} onChange={(e) => s.set({ styleColor: e.target.value })} />
              </label>
            </div>
            <div className="ovl-row">
              <span>Lighting</span>
              <div className="ovl-chips">
                {(
                  [
                    ['survey', 'Survey (even)'],
                    ['stellar', 'Stellar (day / night)'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`ovl-chip ${s.lighting === id ? 'active' : ''}`}
                    onClick={() => s.set({ lighting: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ovl-grid">
              <Toggle label="Night-side scan tint" k="nightScan" hint="Stellar lighting: teal survey glow on the dark side" />
            </div>
          </PanelSection>
        </div>
        <div className="set-col">
          <PanelSection title="Planet surfaces" tip="Clouds are placeholders and relief is estimated. Turn either off to save graphics power. Both need the Textured style.">
            <div className="ovl-grid">
              <Toggle
                label="Surface relief"
                k="showRelief"
                hint="Shades hills and ridges from the surface maps and adds invented fine detail up close. Not measured heights. On surveyed worlds, the fine detail follows Generated bumps in survey mode."
              />
              <Toggle
                label="Clouds"
                k="showClouds"
                hint="Placeholder clouds for every planet and moon. Not live weather: the game does not share it."
              />
              <Toggle
                label="Volumetric clouds"
                k="volumetricClouds"
                hint="3D clouds you can fly through. The heaviest effect on the map, though drawn small and only as the view changes. Off uses a flat cloud layer."
              />
              <Toggle label="Atmospheres" k="showAtmosphere" />
            </div>
          </PanelSection>

          <OptionalDownloads />
        </div>
      </div>
    ),
    overlay: (
      <div className="set-columns">
        <div className="set-col">
          <PanelSection title="Overlay style" tip="All show the same information. The change is there the next time you enter game mode.">
            <div className="style-pick" role="group" aria-label="Overlay style">
              {(['card', 'ring', 'dash'] as const).map((id) => (
                <div key={id}>
                  <label className={s.cardStyle === id ? 'active' : ''}>
                    <StylePreview id={id} />
                    <span>
                      <input type="checkbox" checked={s.cardStyle === id} onChange={() => s.set({ cardStyle: id })} />
                      {STYLE_NAMES[id]}
                    </span>
                  </label>
                  <Tip about={STYLE_NAMES[id]} tip={id === 'card' ? 'Map on the left, readouts beside it.' : id === 'ring' ? 'Readouts in a ring round the map, which opens into a line.' : 'Separate pieces for the free parts of the dash.'} />
                </div>
              ))}
            </div>
          </PanelSection>

          <ThemeSection />

          <ShipSetups />

          <GameModeSection hotkey={hotkeys?.toggleInteractive} />

          <PanelSection title="Flight card behaviour">
            <div className="ovl-grid">
              <Toggle label="Automatic modes" k="autoMode" hint="The card's large readouts follow what you are doing: in space, flying over a world, landed, driving, on foot, EVA or in quantum" />
              <div className="transition-setting">
                <Toggle label="Animated transitions" k="cardMotion" hint="Fade and scale between views, and smoothly fold or expand the mini map" />
                <button type="button" className="ghost-btn" aria-haspopup="dialog" onClick={() => setTesting(true)}>Test transitions</button>
              </div>
              {testing && <Suspense fallback={<small>Loading preview...</small>}>
                <TransitionPreview onClose={() => setTesting(false)} />
              </Suspense>}
              <Toggle label="Compact at stations" k="compactAtHubs" hint="Landed or on foot at a station or main city, the card folds after the title fades. It opens when you take off, drive a vehicle or leave the area" />
            </div>
          </PanelSection>
        </div>
        <div className="set-col">
          <PanelSection title="Card readouts" tip={<>
            <p>Extra information {s.cardStyle === 'ring' ? 'in the ring' : s.cardStyle === 'dash' ? 'in the Ship and air piece' : 'beside the flight card'}. Needs game telemetry.</p>
            <p>In a sealed ship the game measures the cabin, not the air outside, so readings are marked CABIN, INDOOR or OUTSIDE.</p>
          </>}>
            {s.cardStyle === 'card' && (
              <div className="ovl-row">
                <span title="Where the ship and air readouts sit beside the card">Telemetry location</span>
                <div className="ovl-chips" role="group" aria-label="Telemetry location">
                  {(['off', 'top', 'bottom', 'left', 'right'] as const).map((id) => (
                    <button key={id} type="button" aria-pressed={s.infoSide === id} className={`ovl-chip ${s.infoSide === id ? 'active' : ''}`} onClick={() => s.set({ infoSide: id })}>
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="ovl-grid">
              <Toggle label="Ship model" k="infoShip" />
              <Toggle label="Temperature" k="infoTemperature" />
              <Toggle label="Air quality" k="infoAir" />
              <Toggle label="Pressure" k="infoPressure" />
              <Toggle label="Outside air density" k="infoDensity" hint="The one outside air reading the game gives while you fly" />
              <Toggle label="Armistice icon" k="showArmistice" hint="Green bullets where weapons can be used. Red and crossed out in an armistice zone" />
              <Toggle label="System control icon" k="showLaw" hint="The emblem of whoever polices the place, or a grey skull in uncontrolled space" />
              <Toggle label="Climb / sink rate" k="showClimb" hint="In the bottom right corner of the card's map" />
              <Toggle label="When to slow down" k="brakeCue" hint="Once the app knows how your ship brakes. See Ship handling under Telemetry" />
              <Toggle label="Station view" k="showStation" hint="At a space station, the card shows the station and its name instead of the globe" />
            </div>
          </PanelSection>

          <PanelSection title="Mini map zoom" tip="Manual zoom holds your range until you reset it, change worlds or exit game mode.">
            <div className="ovl-grid">
              <Toggle label="Zoom by surface height" k="zoomByHeight" tip={<><p>Use radar altitude to zoom in as you descend and out as you climb.</p><p>Height zoom follows your position. Without radar height, the map fits your destination, trail or the whole globe.</p></>} />
              <Toggle label="Zoom card to trail" k="zoomToTrail" hint="Fit the last ten minutes of your trail when no height or destination is in use." />
            </div>
            {hotkeys && <div className="ovl-row">
              <span>{prettyAccel(hotkeys.miniZoomIn || 'Unassigned')} in · {prettyAccel(hotkeys.miniZoomOut || 'Unassigned')} out · {prettyAccel(hotkeys.miniZoomReset || 'Unassigned')} reset</span>
              <button type="button" className="ovl-chip" onClick={() => editKeys(['miniZoomIn', 'miniZoomOut', 'miniZoomReset'])}>Edit hotkeys</button>
            </div>}
          </PanelSection>

          <PanelSection title="Arrival titles">
            <div className="ovl-grid">
              <Toggle label="Location titles" k="locationTitles" hint="In game mode, a large title appears over the game when you reach a new place" />
            </div>
            <Slider label="Title delay" k="titleDelaySeconds" min={1} max={20} step={1} format={(v) => `${v}s`} />
            <div className="ovl-row">
              <span>Title exit</span>
              <div className="ovl-chips" role="group" aria-label="Title exit">
                {(['fade', 'invert'] as const).map(exit => (
                  <button key={exit} type="button" aria-pressed={s.titleExit === exit}
                    className={`ovl-chip ${s.titleExit === exit ? 'active' : ''}`}
                    title={exit === 'invert' ? 'Reverse the entrance so the letters spread and fade' : 'Fade the entire title out together'}
                    onClick={() => s.set({ titleExit: exit })}>
                    {exit === 'invert' ? 'Invert' : 'Fade'}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" className="ovl-chip" onClick={() => window.scNav?.showTitle?.({ exit: s.titleExit, kicker: 'PLANET', title: 'Hurston', where: 'Stanton', detail: '31 °C · 0.98 atm · Breathable' })}>
              Preview title
            </button>
          </PanelSection>

          <PanelSection title="Daylight" tip="Worked out from each world's rotation. Not available where the rotation is not known, such as Nyx.">
            <div className="ovl-grid">
              <Toggle label="Local time & sun" k="showSun" hint="Local time, the sun's direction on the compass, and how long until dark or light if you keep going as you are" />
              <Toggle label="Night side on card" k="showNightShade" hint="Darkens the part of the flight card's globe where it is night" />
            </div>
          </PanelSection>
        </div>
      </div>
    ),
    navigation: (
      <div className="set-columns">
        <div className="set-col">
          <PanelSection title="Passenger flights" tip={<>
            <p>Carry virtual passengers between ports and work your way up from Cadet to Captain. Needs game telemetry.</p>
            <p>Passengers are made up by the app. Flights pay rank points, not UEC, and your record stays on this computer.</p>
          </>}>
            <Toggle label="Passenger mode" k="passengers" off={leave} />
            {s.passengers && <>
              <Toggle label="Sign and flights button over the game" k="passengerBar" />
              <Toggle label="Cabin sounds" k="passengerSound" />
              <Toggle label="Flight attendant" k="passengerVoice" />
              <Toggle label="Traffic on the map" k="showTraffic" />
              <KeyList ids={['seatbeltSign', 'passengerList']} hotkeys={hotkeys} onEdit={editKeys} />
              {window.scNav?.resetPassengerBar && <button type="button" className="ovl-chip" onClick={() => window.scNav.resetPassengerBar?.()}>Put the separate sign and flight list back</button>}
            </>}
          </PanelSection>

          <PanelSection title="Send /showlocation" tip={<>
            <p>Types /showlocation into the game's chat, once for each press.</p>
            <p>Let go of all keys first, and finish or close any chat message you are typing. The app never sends it by itself.</p>
          </>}>
            <KeyList ids={['showLocation']} hotkeys={hotkeys} onEdit={editKeys} />
            {window.scNav?.promptShowLocation && <button type="button" className="ovl-chip" onClick={() => void window.scNav.promptShowLocation()}>Send it now</button>}
          </PanelSection>

          <PanelSection
            title="Heading & follow"
            tip="Heading applies to the Mini Map and to the main map while following."
          >
            <div className="ovl-grid">
              <Toggle label="Follow player" k="followPlayer" hint="Camera tracks you and opens your current body" />
              <Toggle
                label="Top-down follow"
                k="followTopDown"
                hint="While following, look straight down on the player marker"
              />
            </div>
            <div className="ovl-row">
              <span title="Applies to the flight card, and to the map while following">Map heading</span>
              <div className="ovl-chips">
                {(
                  [
                    ['free', 'Free'],
                    ['north', 'Lock map north'],
                    ['player', 'Player north'],
                    ['waypoint', 'Face waypoint'],
                  ] as const satisfies ReadonlyArray<readonly [FollowHeading, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`ovl-chip ${s.followHeading === id ? 'active' : ''}`}
                    title={
                      id === 'north'
                        ? 'Map and compass stay north up, and your icon turns'
                        : id === 'player'
                          ? 'Your icon points up, and the map and compass turn around you'
                          : id === 'waypoint'
                            ? 'Rotate map to face the next route leg'
                            : 'Turn the map yourself. The flight card stays north up'
                    }
                    onClick={() => s.set({ followHeading: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </PanelSection>

          <PanelSection
            title="Game route sync"
            alert={logTrouble && `Log: ${logStatus}`}
            tip={<>
              <p>Mirror in-game QT destinations from Game.log onto the overlay (EAC-safe).</p>
              <p>Named places draw to that body. Mission beacons use the last named hop as a proxy — not the projected start body.</p>
              {native && !logTrouble && <p>Log: {logStatus ?? 'starting Game.log watcher…'}</p>}
            </>}
          >
            <div className="ovl-grid">
              <Toggle
                label="Sync game route"
                k="syncGameRoute"
                hint="Needs desktop app + valid Game.log path"
              />
            </div>
            {logTrouble && <p className="muted ovl-note" role="status">Log: {logStatus}</p>}
            {!native && <p className="muted ovl-note">Game-route sync needs the desktop app (Game.log watcher).</p>}
          </PanelSection>
        </div>
        <div className="set-col">
          <PanelSection title="Player marker" tip="What marks you on the map and the flight card. It turns with your heading.">
            <div className="ovl-row">
              <div className="ovl-chips">
                <button type="button" className={`ovl-chip ${s.marker === 'auto' ? 'active' : ''}`} title="Follows the ship you are flying, driving and walking. Needs game telemetry" onClick={() => s.set({ marker: 'auto' })}>
                  Match my ship
                </button>
                <button type="button" className={`ovl-chip ${s.marker === 'arrow' ? 'active' : ''}`} onClick={() => s.set({ marker: 'arrow' })}>
                  Arrow
                </button>
              </div>
            </div>
            <div className="marker-grid">
              {(Object.keys(SHIP_ICONS) as ShipIconId[]).map((id) => (
                <button key={id} type="button" className={`marker-pick ${s.marker === id ? 'active' : ''}`} onClick={() => s.set({ marker: id })}>
                  <svg viewBox="-23 -23 46 46" aria-hidden><ShipMark id={id} colour={s.markerColor} /></svg>
                  {SHIP_ICONS[id].label}
                </button>
              ))}
            </div>
            <div className="ovl-row">
              <span>Marker colour</span>
              <div className="ovl-swatches">
                {['#ffffff', ...TRAIL_SWATCHES].filter((c, i, all) => all.indexOf(c) === i).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`ovl-swatch ${s.markerColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => s.set({ markerColor: c })}
                    aria-label={`Marker colour ${c}`}
                  />
                ))}
                <label className="ovl-color" title="Marker colour">
                  <input type="color" value={s.markerColor} onChange={(e) => s.set({ markerColor: e.target.value })} />
                </label>
              </div>
            </div>
          </PanelSection>

          <PanelSection title="Nav trail" tip="Where you have been since the overlay started, on the map and the flight card.">
            <div className="ovl-grid">
              <Toggle label="Trail line" k="showTrail" />
              <Toggle label="/showlocation dots" k="showFixMarkers" hint="A dot everywhere you used /showlocation" />
            </div>
            <div className="ovl-row">
              <span>Trail colour</span>
              <div className="ovl-swatches">
                {TRAIL_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`ovl-swatch ${s.trailColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => s.set({ trailColor: c })}
                    aria-label={`Trail colour ${c}`}
                  />
                ))}
                <label className="ovl-color" title="Trail colour">
                  <input type="color" value={s.trailColor} onChange={(e) => s.set({ trailColor: e.target.value })} />
                </label>
              </div>
            </div>
            <button type="button" className="ovl-chip" onClick={() => useTrail.getState().clear()}>
              Clear trail
            </button>
          </PanelSection>

          <PanelSection title="Route drawing" tip="Appearance of the active QT / multi-leg path on the map.">
            <div className="ovl-row">
              <span>Route colour</span>
              <div className="ovl-swatches">
                {ROUTE_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`ovl-swatch ${s.routeColor === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => s.set({ routeColor: c })}
                    aria-label={`Route colour ${c}`}
                  />
                ))}
                <label className="ovl-color">
                  <input type="color" value={s.routeColor} onChange={(e) => s.set({ routeColor: e.target.value })} />
                </label>
              </div>
            </div>
            <Slider label="Route width" k="routeWidth" min={1} max={6} step={0.2} format={(v) => `${v.toFixed(1)}px`} />
          </PanelSection>

          <PanelSection title="Destination HUD" tip={<><p>Compact distance / ETA / fix readout over the map.</p><p>Its arrow folds it away to a small tab. <b>Nav status</b> opens more. While the HUD is off, the nav status is here.</p></>}>
            <div className="ovl-grid">
              <Toggle label="Destination HUD" k="showNavHud" hint="Show distance / ETA / fix readout" />
            </div>
            <div className="ovl-row">
              <span>HUD layout</span>
              <div className="ovl-chips">
                {(
                  [
                    ['top', 'Top'],
                    ['bottom', 'Bottom'],
                    ['side', 'Side'],
                    ['panel', 'Panel'],
                  ] as const satisfies ReadonlyArray<readonly [NavHudPlacement, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`ovl-chip ${s.navHudPlacement === id ? 'active' : ''}`}
                    disabled={!s.showNavHud}
                    onClick={() => s.set({ navHudPlacement: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {s.navHudPlacement === 'panel' && (
              <div className="ovl-row">
                <span>Panel place</span>
                <div className="ovl-chips">
                  {([['tc', 'Top center'], ['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']] as const).map(([c, label]) => (
                    <button
                      key={c}
                      type="button"
                      className={`ovl-chip ${s.hudCorner === c ? 'active' : ''}`}
                      disabled={!s.showNavHud}
                      onClick={() => s.set({ hudCorner: c })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </PanelSection>
          {!s.showNavHud && <PanelSection title="Nav status" tip={NAV_STATUS_TIP}><NavFeedback /></PanelSection>}
        </div>
      </div>
    ),
    telemetry: (
      <div className="set-columns">
        <TelemetryPanel />
      </div>
    ),
    reports: (
      <div className="set-columns">
        <div className="set-col">
          <PanelSection title="PvP and griefing" tip={<>
            <p>Areas that other players reported. No report holds a player’s name.</p>
            <p>Each switch works without the other. You can still make reports with both turned off.</p>
          </>}>
            <Toggle label="Show PvP and griefing heatmap" k="showDanger" hint="Shades reported areas on the map and the flight card" />
            <Toggle label="Warn me near reported areas" k="dangerAlerts" hint="A warning on the map and the flight card, and the question whether an area is still active" />
          </PanelSection>

          <PanelSection title="Your reports">
            <Toggle label="Report when another player kills me" k="reportDeaths" hint="Reports the area, without the name, when the game log shows that a player killed you" />
            {SERVICE && <Toggle label="Share my reports with other players" k="shareReports" hint="Off keeps new reports on this computer" />}
          </PanelSection>
        </div>
        <div className="set-col">
          {SERVICE && (
            <PanelSection title="Ore finds" tip="Choose the ore under Filters, Ore map.">
              <Toggle label="Show finds from other players" k="sharedOres" />
              <Toggle label="Share the finds I log" k="shareOres" />
            </PanelSection>
          )}

          <PanelSection title="Report hotkeys">
            <KeyList ids={REPORT_KEYS} hotkeys={hotkeys} onEdit={editKeys} />
          </PanelSection>
        </div>
      </div>
    ),
    hotkeys: (
      <>
        {trouble.map((line) => <p key={line} className="ovl-hotkey-trouble" role="alert">{line}</p>)}
        <div className="set-columns">
          {[HOTKEY_GROUPS.slice(0, 3), HOTKEY_GROUPS.slice(3)].map((groups, i) => (
            <div className="set-col" key={i}>
              {groups.map(([title, ids]) => (
                <PanelSection key={title} title={title} alert={hotkeys && ids.some((id) => hotkeyState.taken.includes(hotkeys[id])) && 'Some keys may not work'}>
                  {hotkeys ? ids.map((id) => (
                  <label key={id} className="ovl-hotkey">
                    <span>{HOTKEY_LABELS[id]}</span>
                    <input
                      readOnly
                      id={id}
                      aria-invalid={hotkeyState.taken.includes(hotkeys[id]) || undefined}
                      value={prettyAccel(hotkeys[id] ?? '')}
                      placeholder="press keys"
                      onKeyDown={(e) => {
                        if (e.key === 'Tab') return
                        e.preventDefault()
                        if (e.key === 'Backspace' || e.key === 'Delete') {
                          setHotkeys({ ...hotkeys, [id]: '' })
                          return
                        }
                        const accel = acceleratorFrom(e)
                        if (accel) setHotkeys({ ...hotkeys, [id]: accel })
                      }}
                    />
                  </label>
                  )) : <p className="muted">Hotkeys are available in the desktop app.</p>}
                </PanelSection>
              ))}
            </div>
          ))}
        </div>
        {hotkeys && (
          <div className="ovl-row set-save">
            <span className="muted" role="status">{hotkeyMsg ?? 'Open a block, click a field, then press the keys. Backspace clears it. Save to apply.'}</span>
            <button type="button" className="ghost-btn" onClick={() => void saveHotkeys()}>
              Save hotkeys
            </button>
          </div>
        )}
      </>
    ),
    app: (
      <div className="set-columns">
        <div className="set-col">
          <PanelSection
            title="Interface"
            tip="Frame, transparency, and how the overlay sits over the game."
          >
            <div className="ovl-grid">
              <Toggle label="Frame & panels" k="showChrome" hint="Title bar, tabs, borders" />
            </div>
            <label className="ovl-toggle" title="Framed window only — the frameless HUD always floats on top">
              <input
                type="checkbox"
                className="ovl-switch-input"
                checked={pinned}
                disabled={!native}
                onChange={() => togglePinned()}
              />
              <span className="ovl-switch" aria-hidden />
              <span className="ovl-toggle-label">Always on top (framed)</span>
            </label>
            <Slider label="Opacity" k="opacity" min={0.2} max={1} step={0.05} />
            <Slider label="UI scale" k="uiScale" min={0.75} max={1.4} step={0.05} />
          </PanelSection>

          <PanelSection title="App updates" alert={update?.status === 'available' && update.version !== s.skippedVersion && `Version ${update.version} is available.`} tip="Looks for a newer version on GitHub at startup, and asks before installing it.">
            <Toggle label="Check for updates" k="checkUpdates" />
            <UpdateStatus />
          </PanelSection>
        </div>
        <div className="set-col">
          <PanelSection
            title="Window size & position"
            tip="Resizes the live application window (framed overlay or frameless HUD). Anchor picks the screen corner."
          >
            <div className="ovl-bounds">
              <div className="ovl-anchor-grid" role="radiogroup" aria-label="Screen position">
                {ANCHORS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`ovl-anchor ${anchor === a ? 'active' : ''}`}
                    title={a}
                    onClick={() => applyBounds(a, sizeId)}
                  />
                ))}
              </div>
              <div className="ovl-chips">
                {SIZE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`ovl-chip ${sizeId === p.id ? 'active' : ''}`}
                    onClick={() => applyBounds(anchor, p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            {!native && <p className="muted">Window placement needs the desktop app.</p>}
          </PanelSection>

          <PanelSection title="Reset" tip="Puts every option here back to how it came. Your choices about sharing reports and ore finds stay as they are.">
            <button type="button" className="ovl-chip" onClick={() => leave(s.reset)}>
              Reset all display defaults
            </button>
          </PanelSection>

          <PanelSection title="Credits and trademarks">
            <p className="marker-legal">
              Ship icons: Made By The Community. This app is not endorsed by or affiliated with the Cloud Imperium or Roberts Space Industries group of companies. Star Citizen®, Roberts Space Industries® and Cloud Imperium® are registered trademarks of Cloud Imperium Rights LLC.
            </p>
          </PanelSection>
        </div>
      </div>
    ),
  }

  return (
    <div className="set-board" ref={board}>
      <header className="set-head">
        <h2>Settings</h2>
        <div role="tablist" aria-label="Settings sections" className="set-tabs">
          {sections.map(([id, label], index) => (
            <button key={id} type="button" role="tab" id={'settings-tab-'+id}
              ref={node => { tabs.current[index] = node }}
              aria-selected={section === id} aria-controls={'settings-page-'+id}
              tabIndex={section === id ? 0 : -1}
              onClick={() => select(id)} onKeyDown={event => moveTab(event, index)}>
              {label}
            </button>
          ))}
        </div>
      </header>
      {sections.map(([id]) => (
        <div key={id} role="tabpanel" id={'settings-page-'+id} hidden={section !== id}
          aria-labelledby={'settings-tab-'+id} className="set-page">
          {section === id && (
            <Folds.Provider value={{ isOpen: (title) => unfolded.includes(foldKey(id, title)), toggle: (title) => toggleFold(foldKey(id, title)) }}>{pages[id]}</Folds.Provider>
          )}
        </div>
      ))}
    </div>
  )
}
