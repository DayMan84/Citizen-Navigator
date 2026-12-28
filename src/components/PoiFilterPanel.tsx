import { useMemo } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { getPois } from '@/data/stanton'
import { POI_FILTER_LABELS, poiFilterKey, type PoiFilterKey } from '@/map/poiFilters'
import { symbolUrl, type PoiIconType, type SymbolFrame } from '@/map/poiIcons'
import { useNavStore } from '@/store/navStore'
import { usePlaces } from '@/store/placeStore'

/** Symbol shown beside each filter, so the list doubles as a legend. */
const LEGEND: Partial<Record<PoiFilterKey, [PoiIconType, SymbolFrame]>> = {
  city: ['city', 'ground'],
  station: ['station', 'orbit'],
  comm: ['comm', 'orbit'],
  outpost: ['outpost', 'ground'],
  mining: ['mining', 'ground'],
  facility: ['facility', 'ground'],
  shelter: ['shelter', 'ground'],
  cave: ['cave', 'ground'],
  data: ['data', 'ground'],
  wreck: ['wreck', 'ground'],
  race: ['race', 'ground'],
  lagrange: ['lagrange', 'orbit'],
  qt: ['qt', 'orbit'],
  generic: ['generic', 'ground'],
}

const ORDER: PoiFilterKey[] = [
  'city',
  'station',
  'comm',
  'outpost',
  'mining',
  'facility',
  'shelter',
  'cave',
  'data',
  'wreck',
  'race',
  'mission',
  'lagrange',
  'qt',
  'orbital',
  'generic',
]

export function PoiFilterPanel() {
  const poiFilters = useNavStore((s) => s.poiFilters)
  const setPoiFilter = useNavStore((s) => s.setPoiFilter)
  const setAllPoiFilters = useNavStore((s) => s.setAllPoiFilters)
  const ready = useNavStore((s) => s.ready)

  const placesRev = usePlaces((s) => s.rev)
  const counts = useMemo(() => {
    const c = {} as Record<PoiFilterKey, number>
    if (!ready) return c
    for (const p of getPois()) {
      const k = poiFilterKey(p)
      c[k] = (c[k] ?? 0) + 1
    }
    return c
  }, [ready, placesRev])

  return (
    <div className="poi-filters panel-stack">
      <PanelSection
        title="POI filters"
        hint="What marker types appear on the map. Data from starmap.space community POIs."
        actions={
          <div className="panel-section-actions">
            <button type="button" className="ghost-btn" onClick={() => setAllPoiFilters(true)}>
              All
            </button>
            <button type="button" className="ghost-btn" onClick={() => setAllPoiFilters(false)}>
              None
            </button>
          </div>
        }
      >
        <ul className="poi-filter-list">
          {ORDER.map((key) => (
            <li key={key}>
              <label className="poi-filter-row">
                <input
                  type="checkbox"
                  checked={poiFilters[key]}
                  onChange={(e) => setPoiFilter(key, e.target.checked)}
                />
                {LEGEND[key] ? (
                  <img src={symbolUrl(...LEGEND[key])} width={18} height={18} alt="" />
                ) : (
                  <span style={{ width: 18 }} />
                )}
                <span>{POI_FILTER_LABELS[key]}</span>
                <span className="poi-filter-count">{counts[key] ?? 0}</span>
              </label>
            </li>
          ))}
        </ul>
      </PanelSection>
    </div>
  )
}
