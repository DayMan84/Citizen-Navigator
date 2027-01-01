/**
 * Builds per-system map dumps into public/data/systems/{stanton,pyro,nyx}.json.
 *
 * Stanton: Valalol/Star-Citizen-Navigation Database.json (Jericho lineage) for bodies, OMs and
 * rotation data, merged with the starmap.space community POI database.
 * Pyro / Nyx: bodies and POIs from the starmap.space container + POI tables.
 *
 * Output units are meters (global XYZ matches /showlocation); POIs keep body-local km.
 * Refresh raw data with `npm run data:starmap`, then `npm run data:build`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const valalolPath = path.join(root, 'data', 'raw', 'valalol-database.json')
const smPath = path.join(root, 'data', 'raw', 'starmap-space.json')
const outDir = path.join(root, 'public', 'data', 'systems')

const KM = 1000

function slug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function isTruthy(v) {
  return String(v).toUpperCase() === 'TRUE' || v === true || v === 1
}

const flag = (v) => v === '1' || v === 1
const num = (v) => (v == null || v === '' ? undefined : Number(v))
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** System-level rows mix units: "Space" rows are meters, "<System>" rows are km. */
function systemRowMeters(local) {
  const max = Math.max(...local.map(Math.abs))
  return max > 2e8 ? local : local.map((v) => v * KM)
}

function poiMeta(r) {
  const meta = {
    type: r.Type || undefined,
    subtype: r.POI_Subtype && r.POI_Subtype !== 'none' ? r.POI_Subtype : undefined,
    faction: r.POI_Faction || undefined,
    description: r.Description || undefined,
    nextQt: r.NextQTMarker || undefined,
    nextPoi: r.NextPOI || undefined,
    missions: r.Missions || undefined,
    npcs: r.POI_NPCs || undefined,
    defenses: r.POI_Defenses || undefined,
    entries: r.POI_Entries || undefined,
    landingPads: num(r.POI_LandingPads),
    vehiclePads: num(r.POI_VehiclePads),
    terminals: num(r.POI_Terminals),
    medBay: flag(r.POI_MedBay) || undefined,
    armistice: flag(r.ZONE_Armistice) || undefined,
    noFly: flag(r.ZONE_NoFly) || undefined,
    trespass: flag(r.ZONE_Trespassing) || undefined,
    atmosphere: flag(r.POI_Atmosphere) || undefined,
    tempMin: num(r.ZONE_Temperature_Min),
    tempMax: num(r.ZONE_Temperature_Max),
    loot: r.SpecialLoot || undefined,
    updated: r.LastChange || undefined,
  }
  for (const k of Object.keys(meta)) if (meta[k] === undefined || Number.isNaN(meta[k])) delete meta[k]
  return meta
}

/**
 * Merge starmap.space POI rows of one system into bodies/pois.
 * `resolve(row)` returns { container } for body-local rows, { global: true } for rows whose
 * coordinates are system-level, { offsetFrom } for rows relative to a non-body anchor
 * (asteroid-belt segments), or null to skip.
 */
function mergeStarmapPois(sm, system, pois, resolve) {
  const byContainer = new Map()
  for (const p of pois) {
    if (!p.containerId) continue
    if (!byContainer.has(p.containerId)) byContainer.set(p.containerId, [])
    byContainer.get(p.containerId).push(p)
  }
  const usedIds = new Set(pois.map((p) => p.id))
  const spaceNames = new Set(pois.filter((p) => !p.containerId).map((p) => norm(p.name)))
  let added = 0
  let updated = 0

  const pushSpace = (r, name, positionM, qt, meta) => {
    if (spaceNames.has(norm(name))) return
    // Same site already listed on a body (e.g. Levski as a "Space" row and on Delamar).
    const dupe = pois.some(
      (p) =>
        norm(p.name) === norm(name) &&
        Math.hypot(p.position[0] - positionM[0], p.position[1] - positionM[1], p.position[2] - positionM[2]) < 1e6,
    )
    if (dupe) return
    spaceNames.add(norm(name))
    let id = `space__${slug(name)}`
    if (usedIds.has(id)) id += `-${r.item_id}`
    usedIds.add(id)
    pois.push({
      id,
      name,
      kind: qt ? 'qt' : 'poi',
      position: positionM,
      qtMarker: qt || r.Type === 'AsteroidBase',
      visualRadius: 0.16,
      color: '#7ec8ff',
      poiType: r.Type || undefined,
      meta,
      tags: ['space', slug(r.Type || 'poi')],
    })
    added++
  }

  for (const r of sm.pois) {
    if (r.System !== system) continue
    const name = String(r.PoiName ?? '').replace(/\s+/g, ' ').trim()
    if (!name) continue
    const local = [Number(r.XCoord), Number(r.YCoord), Number(r.ZCoord)]
    if (!local.every(Number.isFinite)) continue
    const qt = flag(r.QTMarker)
    const meta = poiMeta(r)
    const target = resolve(r)
    if (!target) continue

    if (target.global) {
      if (local.every((v) => v === 0)) continue
      pushSpace(r, name, systemRowMeters(local), qt, meta)
      continue
    }
    if (target.offsetFrom) {
      const o = target.offsetFrom
      pushSpace(r, name, [o[0] + local[0] * KM, o[1] + local[1] * KM, o[2] + local[2] * KM], qt, meta)
      continue
    }

    const c = target.container
    const siblings = byContainer.get(c.id) ?? []
    const existing = siblings.find(
      (p) =>
        norm(p.name) === norm(name) ||
        (p.localKm &&
          Math.hypot(p.localKm[0] - local[0], p.localKm[1] - local[1], p.localKm[2] - local[2]) < 1.5 &&
          p.kind !== 'orbital-marker'),
    )
    const position = [c.position[0] + local[0] * KM, c.position[1] + local[1] * KM, c.position[2] + local[2] * KM]
    if (existing) {
      existing.localKm = local
      existing.position = position
      existing.qtMarker = existing.qtMarker || qt
      existing.poiType = r.Type || existing.poiType
      existing.meta = meta
      updated++
      continue
    }
    let id = `${c.id}__${slug(name)}`
    if (usedIds.has(id)) id += `-${r.item_id}`
    usedIds.add(id)
    const entry = {
      id,
      name,
      kind: qt ? 'qt' : 'poi',
      containerId: c.id,
      containerName: c.name,
      position,
      localKm: local,
      qtMarker: qt,
      visualRadius: qt ? 0.16 : 0.1,
      color: qt ? '#7ec8ff' : '#e8c46a',
      poiType: r.Type || undefined,
      meta,
      tags: [slug(r.Type || 'poi'), c.id, qt ? 'qt' : 'no-qt'],
    }
    pois.push(entry)
    siblings.push(entry)
    byContainer.set(c.id, siblings)
    added++
  }
  return { added, updated }
}

/** Synthesized orbital markers OM-1..6 for bodies that only have a radius. */
function orbitalMarkers(body) {
  const r = body.omRadiusKm
  if (!r) return []
  const axes = [
    ['OM-1', [0, 0, r]],
    ['OM-2', [0, 0, -r]],
    ['OM-3', [0, r, 0]],
    ['OM-4', [0, -r, 0]],
    ['OM-5', [r, 0, 0]],
    ['OM-6', [-r, 0, 0]],
  ]
  return axes.map(([name, local]) => ({
    id: `${body.id}__${slug(name)}`,
    name,
    kind: 'orbital-marker',
    containerId: body.id,
    containerName: body.name,
    position: [body.position[0] + local[0] * KM, body.position[1] + local[1] * KM, body.position[2] + local[2] * KM],
    localKm: local,
    qtMarker: true,
    visualRadius: 0.12,
    color: '#7ec8ff',
    tags: ['orbital-marker', body.id, 'qt'],
  }))
}

/**
 * Places the sources have off, in km from the middle of their world.
 * The Canyon River: its point was on a hill. This is /showlocation by DayMan84 between the canyon walls, 9 km further east.
 * The app noted when it was taken, and a fraction of a second late there is 100 m or so along the river.
 */
const CORRECTED = { 'microtech__river-2-the-canyon-river': [-677.816, 735.36, 20.787] }

function writeDump(id, name, bodies, pois, extra = {}) {
  for (const p of pois) {
    const localKm = CORRECTED[p.id], body = localKm && bodies.find((b) => b.id === p.containerId)
    if (body) Object.assign(p, { localKm, position: localKm.map((v, i) => Math.round(body.position[i] + v * KM)) })
  }
  const dump = {
    meta: {
      system: name,
      systemId: id,
      source:
        id === 'stanton'
          ? 'starmap.space community POI database + Valalol/Star-Citizen-Navigation Database.json (Jericho lineage)'
          : 'starmap.space community POI database',
      sourceUrl: 'https://starmap.space',
      starmapApiNote: 'POI data: starmap.space community database (credit: starmap.space contributors).',
      units: 'meters (global XYZ matches /showlocation)',
      generatedAt: new Date().toISOString(),
      bodyCount: bodies.length,
      poiCount: pois.length,
      qtCount: pois.filter((p) => p.qtMarker).length + bodies.filter((b) => b.qtMarker).length,
      ...extra,
    },
    bodies,
    pois,
  }
  fs.mkdirSync(outDir, { recursive: true })
  const out = path.join(outDir, `${id}.json`)
  fs.writeFileSync(out, JSON.stringify(dump))
  console.log(`${name.padEnd(8)} bodies=${bodies.length} pois=${pois.length} → ${path.relative(root, out)}`)
}

const sm = fs.existsSync(smPath) ? JSON.parse(fs.readFileSync(smPath, 'utf8')) : null
if (!sm) console.warn('data/raw/starmap-space.json missing — run `npm run data:starmap`; Pyro/Nyx skipped')

// ───────────────────────────── Stanton ─────────────────────────────

const STANTON_STYLE = {
  Hurston: { kind: 'planet', color: '#c4a574', atmosphere: '#d9b896', texture: 'arid' },
  Crusader: { kind: 'planet', color: '#6ea8d8', atmosphere: '#8ec4ef', texture: 'gas' },
  ArcCorp: { kind: 'planet', color: '#7a8fa8', atmosphere: '#9bb0c8', texture: 'city' },
  microTech: { kind: 'planet', color: '#dce8f2', atmosphere: '#c5d8ea', texture: 'ice' },
  Arial: { kind: 'moon', color: '#b89a7a', atmosphere: '#e8b84e', haze: 0.2, glow: 0.09, texture: 'rocky' },
  Aberdeen: { kind: 'moon', color: '#9a7b5a', texture: 'rocky' },
  Magda: { kind: 'moon', color: '#a88868', atmosphere: '#7fdbe0', haze: 0.045, glow: 0.08, texture: 'rocky' },
  Ita: { kind: 'moon', color: '#8f7a66', atmosphere: '#7be0c4', haze: 0.04, glow: 0.08, texture: 'rocky' },
  Cellin: { kind: 'moon', color: '#8aa8b8', texture: 'rocky' },
  Daymar: { kind: 'moon', color: '#c9a06a', texture: 'desert' },
  Yela: { kind: 'moon', color: '#d8e4ef', texture: 'ice' },
  Lyria: { kind: 'moon', color: '#a8c4d8', texture: 'ice' },
  Wala: { kind: 'moon', color: '#9aa8b0', texture: 'rocky' },
  Calliope: { kind: 'moon', color: '#c8d4e0', texture: 'ice' },
  Clio: { kind: 'moon', color: '#b8c8d8', texture: 'ice' },
  Euterpe: { kind: 'moon', color: '#aebfd0', texture: 'ice' },
}

const STANTON_PARENTS = {
  Arial: 'Hurston',
  Aberdeen: 'Hurston',
  Magda: 'Hurston',
  Ita: 'Hurston',
  Cellin: 'Crusader',
  Daymar: 'Crusader',
  Yela: 'Crusader',
  Lyria: 'ArcCorp',
  Wala: 'ArcCorp',
  Calliope: 'microTech',
  Clio: 'microTech',
  Euterpe: 'microTech',
}
const LAGRANGE_PARENT = { HUR: 'Hurston', CRU: 'Crusader', ARC: 'ArcCorp', MIC: 'microTech' }

function buildStanton() {
  const db = JSON.parse(fs.readFileSync(valalolPath, 'utf8'))
  const bodies = []
  const pois = []

  bodies.push({
    id: 'stanton-star',
    name: 'Stanton',
    kind: 'star',
    position: [0, 0, 0],
    visualRadius: 18,
    radiusKm: 696000,
    color: '#ffb347',
    emissive: '#ff8c1a',
    texture: 'star',
    qtMarker: true,
    tags: ['star', 'system'],
    description: 'Stanton system primary. Map origin matches /showlocation frame.',
  })

  for (const [name, c] of Object.entries(db.Containers)) {
    // Delamar is a Nyx body (Levski); it ships in the Nyx dump.
    if (name === 'Stanton' || name === 'Delamar') continue
    const lag = /^(HUR|CRU|ARC|MIC)-L[1-5]$/i.exec(name)
    const style = STANTON_STYLE[name] ?? {
      kind: lag ? 'lagrange' : 'station',
      color: '#9ab0c8',
      texture: 'station',
    }
    const parent = STANTON_PARENTS[name] ?? (lag ? LAGRANGE_PARENT[lag[1].toUpperCase()] : undefined)
    const body = {
      id: slug(name),
      name,
      kind: style.kind,
      parentId: parent ? slug(parent) : undefined,
      position: [c.X * KM, c.Y * KM, c.Z * KM],
      radiusKm: c['Body Radius'] || undefined,
      omRadiusKm: c['OM Radius'] || undefined,
      rotationSpeedHours: c['Rotation Speed'] || undefined,
      rotationAdjustDeg: c['Rotation Adjust'] || undefined,
      color: style.color,
      atmosphere: style.atmosphere || undefined,
      haze: style.haze,
      glow: style.glow,
      texture: style.texture || 'rocky',
      qtMarker: isTruthy(c.QTMarker),
      tags: [style.kind, parent?.toLowerCase()].filter(Boolean),
    }
    bodies.push(body)

    for (const [poiName, p] of Object.entries(c.POI || {})) {
      const qt = isTruthy(p.QTMarker)
      const kind = /^OM-\d$/i.test(poiName) ? 'orbital-marker' : qt ? 'qt' : 'poi'
      pois.push({
        id: `${body.id}__${slug(poiName)}`,
        name: poiName,
        kind,
        containerId: body.id,
        containerName: name,
        position: [(c.X + p.X) * KM, (c.Y + p.Y) * KM, (c.Z + p.Z) * KM],
        localKm: [p.X, p.Y, p.Z],
        qtMarker: qt,
        visualRadius: kind === 'orbital-marker' ? 0.12 : qt ? 0.16 : 0.1,
        color: qt ? '#7ec8ff' : '#e8c46a',
        tags: [kind, body.id, qt ? 'qt' : 'no-qt'],
      })
    }
  }

  let stats = { added: 0, updated: 0 }
  if (sm) {
    // Valalol Rotation Adjust values drift after each patch; prefer starmap.space
    // (Alpha 4.1+ calibrations) so /showlocation surface fixes land on the right POI.
    const byNameCi = new Map(bodies.map((b) => [b.name.toLowerCase(), b]))
    let rotSynced = 0
    for (const c of sm.containers.filter(
      (c) => c.System === 'Stanton' && (c.Type === 'Planet' || c.Type === 'Moon'),
    )) {
      const body = byNameCi.get(String(c.Planet).toLowerCase())
      if (!body) continue
      const speed = Number(c.RotationSpeedX)
      const adjust = Number(c.RotationAdjustmentX)
      if (Number.isFinite(speed) && speed > 0) body.rotationSpeedHours = speed
      if (Number.isFinite(adjust)) {
        body.rotationAdjustDeg = adjust
        rotSynced++
      }
    }
    console.log(`  Stanton rotation sync: ${rotSynced} bodies from starmap.space`)

    const JUMPS = {
      'Stanton-Pyro Jump Point': { id: 'jump-pyro', name: 'Pyro Jump Point', key: 'jumppoint_stanton_pyro', link: 'pyro' },
      'Jumppoint Terra': { id: 'jump-terra', name: 'Terra Jump Point', key: 'jumppoint_stanton_terra' },
      // In game this gate leads to Nyx. The source still uses its old name. The id stays so saved bookmarks resolve.
      'Jumppoint Magnus': { id: 'jump-magnus', name: 'Nyx Jump Point', key: 'jumppoint_stanton_magnus', link: 'nyx' },
    }
    const bySlug = new Map(bodies.map((b) => [b.id, b]))
    const jumpByKey = new Map()
    for (const c of sm.containers.filter((c) => c.System === 'Stanton' && c.Type === 'Jumppoint')) {
      const j = JUMPS[c.Planet]
      if (!j) continue
      const body = {
        id: j.id,
        name: j.name,
        kind: 'jumppoint',
        position: [Number(c.XCoord), Number(c.YCoord), Number(c.ZCoord)],
        visualRadius: 0.5,
        color: '#e8f2ff',
        qtMarker: true,
        linkSystem: j.link,
        tags: ['jumppoint'],
      }
      bodies.push(body)
      bySlug.set(j.id, body)
      jumpByKey.set(j.key, body)
    }
    stats = mergeStarmapPois(sm, 'Stanton', pois, (r) => {
      if (r.Planet === 'Stanton' || r.Planet === 'Space') return { global: true }
      const c = jumpByKey.get(r.Planet) ?? bySlug.get(slug(r.Planet.replace(/\s+L(\d)$/i, '-L$1')))
      return c ? { container: c } : null
    })
  }
  for (const p of pois) if (p.name === 'Nyx Gateway (Magnus)') p.name = 'Nyx Gateway'
  writeDump('stanton', 'Stanton', bodies, pois, { starmapAdded: stats.added, starmapUpdated: stats.updated })
}

// ───────────────────────── Pyro / Nyx (starmap.space) ─────────────────────────

/**
 * Per-system body table: starmap container name → our id / display name / style.
 * Bodies without an entry (asteroid-belt segments, clusters) act as offsets for deep-space POIs.
 */
const SYSTEMS = {
  pyro: {
    name: 'Pyro',
    star: { container: 'Pyro Star', id: 'pyro-star', name: 'Pyro', radiusKm: 570720, color: '#ff8a3a', emissive: '#ff5a1a' },
    bodies: {
      Pyro1: { id: 'pyro-i', name: 'Pyro I', kind: 'planet', texture: 'rocky', color: '#2f7fc4', atmosphere: '#35a4f5', haze: 0.72 },
      Monox: { id: 'monox', name: 'Monox', kind: 'planet', texture: 'rocky', color: '#9a8a78', atmosphere: '#c8b8a0' },
      Bloom: { id: 'bloom', name: 'Bloom', kind: 'planet', texture: 'arid', color: '#5b9cc8', atmosphere: '#58a6de', haze: 0.62 },
      Pyro4: { id: 'pyro-iv', name: 'Pyro IV', kind: 'planet', texture: 'rocky', color: '#7a6858' },
      Pyro5: { id: 'pyro-v', name: 'Pyro V', kind: 'planet', texture: 'gas', color: '#cfd685', atmosphere: '#dbe58a' },
      Terminus: { id: 'terminus', name: 'Terminus', kind: 'planet', texture: 'ice', color: '#a8b8c8', atmosphere: '#c8d8e8' },
      Ignis: { id: 'ignis', name: 'Ignis', kind: 'moon', parent: 'pyro-v', texture: 'rocky', color: '#9a6a4a' },
      Vatra: { id: 'vatra', name: 'Vatra', kind: 'moon', parent: 'pyro-v', texture: 'ice', color: '#a9b5ab', atmosphere: '#b4c2b6', haze: 0.6 },
      Adir: { id: 'adir', name: 'Adir', kind: 'moon', parent: 'pyro-v', texture: 'rocky', color: '#c99a6c', atmosphere: '#d9a06a', haze: 0.6 },
      Fairo: { id: 'fairo', name: 'Fairo', kind: 'moon', parent: 'pyro-v', texture: 'rocky', color: '#a08060' },
      Fuego: { id: 'fuego', name: 'Fuego', kind: 'moon', parent: 'pyro-v', texture: 'desert', color: '#c08050' },
      Vuur: { id: 'vuur', name: 'Vuur', kind: 'moon', parent: 'pyro-v', texture: 'rocky', color: '#7c7a6e', atmosphere: '#8f9b8f', haze: 0.15, glow: 0.1 },
    },
    lagrangeParents: { PYR1: 'pyro-i', PYR2: 'monox', PYR3: 'bloom', PYR4: 'pyro-iv', PYR5: 'pyro-v', PYR6: 'terminus' },
    jumps: {
      'Pyro-Stanton Jump Point': { id: 'jump-stanton', name: 'Stanton Jump Point', link: 'stanton' },
      'Pyro - Nyx Jump Point': { id: 'jump-nyx', name: 'Nyx Jump Point', link: 'nyx' },
    },
    /** Rows whose Planet names a body by an alias. */
    alias: { 'Pyro V': 'Pyro5' },
  },
  nyx: {
    name: 'Nyx',
    star: { container: 'Nyx Star', id: 'nyx-star', name: 'Nyx', radiusKm: 965325, color: '#f4faff', emissive: '#dff1ff', texture: 'white-star' },
    bodies: {
      // Rebuilt in Alpha 5.0. The source still has the old placeholder radius. Its new orbital marker radius is
      // not published, so this uses the ratio of other planets this size.
      Nyx1: { id: 'nyx-i', name: 'Nyx I', kind: 'planet', texture: 'lush', color: '#86a052', atmosphere: '#8fb8ff', radiusKm: 1000, omRadiusKm: 1440 },
      Nyx2: { id: 'nyx-ii', name: 'Nyx II', kind: 'planet', texture: 'arid', color: '#a08a6a' },
      Nyx3: { id: 'nyx-iii', name: 'Nyx III', kind: 'planet', texture: 'gas', color: '#7a8aa8', atmosphere: '#9aaac8' },
      Delamar: { id: 'delamar', name: 'Delamar', kind: 'planet', shape: 'asteroid', texture: 'rocky', color: '#7f8b9a', radiusKm: 75 },
    },
    lagrangeParents: {},
    jumps: {
      Jumppoint_Nyx_Pyro: { id: 'jump-pyro', name: 'Pyro Jump Point', link: 'pyro' },
      // In game this gate leads to Stanton. Same stale source name, same reason to keep the id.
      'Nyx - Castra Jump Point': { id: 'jump-castra', name: 'Stanton Jump Point', link: 'stanton' },
    },
    alias: { Glaciemring_Segment_Levski: 'Delamar' },
    belts: [
      { name: 'Glaciem Ring', radiusGm: 15 },
      { name: 'Keeger Belt', radiusGm: 48 },
    ],
  },
}

function buildStarmapSystem(id) {
  const cfg = SYSTEMS[id]
  const containers = sm.containers.filter((c) => c.System === cfg.name)
  const byName = new Map(containers.map((c) => [c.Planet, c]))
  const pos = (c) => [Number(c.XCoord) || 0, Number(c.YCoord) || 0, Number(c.ZCoord) || 0]
  const bodies = []
  const pois = []
  const bodyByContainer = new Map()

  const starRow = byName.get(cfg.star.container)
  bodies.push({
    id: cfg.star.id,
    name: cfg.star.name,
    kind: 'star',
    position: starRow ? pos(starRow) : [0, 0, 0],
    visualRadius: 18,
    radiusKm: cfg.star.radiusKm,
    color: cfg.star.color,
    emissive: cfg.star.emissive,
    texture: cfg.star.texture ?? 'star',
    qtMarker: true,
    tags: ['star', 'system'],
    description: `${cfg.name} system primary.`,
  })

  for (const [cname, b] of Object.entries(cfg.bodies)) {
    const c = byName.get(cname)
    if (!c) continue
    const radiusKm = b.radiusKm ?? (Number(c.BodyRadius) / KM || undefined)
    const omKm = b.omRadiusKm || Number(c.OrbitalMarkerRadius) / KM || (radiusKm ? radiusKm * 1.45 : undefined)
    const body = {
      id: b.id,
      name: b.name,
      kind: b.kind,
      shape: b.shape,
      parentId: b.parent,
      position: pos(c),
      radiusKm,
      omRadiusKm: omKm,
      rotationSpeedHours: Number(c.RotationSpeedX) || undefined,
      rotationAdjustDeg: Number(c.RotationAdjustmentX) || undefined,
      color: b.color,
      atmosphere: b.atmosphere,
      haze: b.haze,
      texture: b.texture,
      qtMarker: true,
      tags: [b.kind, b.parent].filter(Boolean),
    }
    bodies.push(body)
    bodyByContainer.set(cname, body)
    pois.push(...orbitalMarkers(body))
  }

  for (const c of containers.filter((c) => c.Type === 'Lagrange Point')) {
    const m = /^(\w+)\s+L(\d)$/.exec(c.Planet)
    if (!m) continue
    const body = {
      id: slug(`${m[1]}-L${m[2]}`),
      name: `${m[1]}-L${m[2]}`,
      kind: 'lagrange',
      parentId: cfg.lagrangeParents[m[1]],
      position: pos(c),
      color: '#9ab0c8',
      texture: 'station',
      qtMarker: true,
      tags: ['lagrange', cfg.lagrangeParents[m[1]]].filter(Boolean),
    }
    bodies.push(body)
    bodyByContainer.set(c.Planet, body)
  }

  for (const [cname, j] of Object.entries(cfg.jumps)) {
    const c = byName.get(cname)
    if (!c) continue
    const body = {
      id: j.id,
      name: j.name,
      kind: 'jumppoint',
      position: pos(c),
      visualRadius: 0.5,
      color: '#e8f2ff',
      qtMarker: true,
      linkSystem: j.link,
      tags: ['jumppoint'],
    }
    bodies.push(body)
    bodyByContainer.set(cname, body)
  }

  const stats = mergeStarmapPois(sm, cfg.name, pois, (r) => {
    if (r.Planet === cfg.name || r.Planet === 'Space') return { global: true }
    const body = bodyByContainer.get(cfg.alias?.[r.Planet] ?? r.Planet)
    if (body) return { container: body }
    const anchor = byName.get(r.Planet)
    return anchor ? { offsetFrom: pos(anchor) } : null
  })
  writeDump(id, cfg.name, bodies, pois, { starmapAdded: stats.added, belts: cfg.belts })
}

buildStanton()
if (sm) {
  buildStarmapSystem('pyro')
  buildStarmapSystem('nyx')
}
