import { useEffect, useState, type CSSProperties } from 'react'
import { useMarkers } from '@/store/markerStore'
import { MarkerEditor } from '@/components/PersonalMarkers'
import { BookmarksPanel } from '@/components/BookmarksPanel'
import { FloatingPanel } from '@/components/FloatingPanel'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { MapContextMenu } from '@/components/MapContextMenu'
import { MapToolbar } from '@/components/MapToolbar'
import { InfoPanel } from '@/components/InfoPanel'
import { LoadingSplash } from '@/components/LoadingSplash'
import { NavFeedback } from '@/components/NavFeedback'
import { NavHud } from '@/components/NavHud'
import { NotesPanel } from '@/components/NotesPanel'
import { OverlaySettingsPanel, type SettingsSection } from '@/components/OverlaySettingsPanel'
import { TextureJobBar } from '@/components/TextureJobBar'
import { PoiFilterPanel } from '@/components/PoiFilterPanel'
import { OreFinder, OreLegend } from '@/components/OreFinder'
import { SearchBar } from '@/components/SearchBar'
import { TitleBar } from '@/components/TitleBar'
import { MapReroute } from '@/components/RoutePlanner'
import { startRouting } from '@/store/routeStore'
import { WaypointPanel } from '@/components/WaypointPanel'
import { ApproachPanel } from '@/components/ApproachPanel'
import { SharedApproaches } from '@/components/SharedApproaches'
import { useTelemetryBridge } from '@/hooks/useTelemetry'
import { useArrivalTitles } from '@/hooks/useArrivalTitles'
import { useNativeBridge } from '@/hooks/useNativeBridge'
import { useStantonData } from '@/hooks/useStantonData'
import { getBody } from '@/data/stanton'
import { isSiteZoomable } from '@/map/poiFilters'
import { StantonMap } from '@/map/StantonMap'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useWindowStore } from '@/store/windowStore'
import { startTrail } from '@/store/trailStore'
import { startOreFinds } from '@/store/oreFindStore'
import { startSharedOres } from '@/store/sharedOreStore'
import { startDanger } from '@/store/dangerStore'
import { startPlaces } from '@/store/placeStore'
import { startSharedMaps } from '@/store/sharedMaps'
import { startApproaches } from '@/store/approachStore'
import { startSharedApproaches } from '@/store/sharedApproachStore'
import { startJournal } from '@/store/journalStore'
import { FogLegend, JournalPanel } from '@/components/Journal'
import { ExplorerNotice } from '@/components/ExplorerNotice'
import { PlaceEditor } from '@/components/MissingPlaces'
import { OperationsPanel } from '@/components/OperationsPanel'
import { MissionEnd, MissionsPanel } from '@/components/MissionsPanel'
import { startMissions } from '@/store/missionStore'
import { startOps } from '@/store/opsStore'
import { FieldGuide } from '@/components/FieldGuide'
import { startGuide, useGuide } from '@/store/guideStore'
import { ExpeditionsPanel } from '@/components/ExpeditionsPanel'
import { startAdventures } from '@/store/adventureStore'
import { startLive } from '@/store/liveStore'
import { DangerPanel } from '@/components/DangerPanel'
import { MapDanger, MapHolds } from '@/components/DangerAlert'
import { useSystemStore } from '@/store/systemStore'
import { systemName } from '@/data/systems'
import { GalaxyMap } from '@/components/GalaxyMap'
import { GameCard } from '@/components/GameCard'
import { SurveyView } from '@/components/SurveyView'
import { MapDrawingBar } from '@/components/SharedMap'
import { ReplayView, useReplaying } from '@/replay/ReplayView'
import { ReplayLibrary } from '@/replay/ReplayLibrary'
import { CavesPanel } from '@/components/CavesPanel'
import { CaveView } from '@/components/CaveView'
import { startCaves, useCaves } from '@/store/caveStore'
import { PhotoView } from '@/photo/PhotoView'
import { PhotoLibrary } from '@/photo/PhotoLibrary'
import { usePhoto } from '@/photo/photoStore'
import { SurveySwitch } from '@/components/SurveyPanel'
import { useSurvey } from '@/store/surveyStore'
import { CardPlacer } from '@/components/CardPlacer'
import { MapPassengers, PassengerLeave, PassengerLetter, TrafficLegend } from '@/components/Passengers'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { startCockpit, useDress } from '@/store/cockpitStore'

type ArkTab = 'search' | 'bookmarks' | 'notes' | 'routes' | 'ops' | 'missions' | 'expeditions' | 'journal' | 'guide' | 'caves' | 'display' | 'overlay'

/** Floating controls shown when the frame is hidden (HUD mode). */
function BareToolbar() {
  const interactive = useNavStore((s) => s.interactive)
  const focusRequest = useNavStore((s) => s.focusRequest)
  const clearFocus = useNavStore((s) => s.clearFocus)
  const setInteractive = useNavStore((s) => s.setInteractive)
  const toggle = useOverlayStore((s) => s.toggle)
  if (!interactive) return null
  return (
    <div className="bare-toolbar">
      <span className="bare-drag" title="Drag to move" />
      <button type="button" title="Show frame" onClick={() => toggle('showChrome')}>
        ▣
      </button>
      {focusRequest && (
        <button type="button" title="Back" onClick={() => clearFocus()}>
          ‹
        </button>
      )}
      <button
        type="button"
        title="Game mode: flight card over the game"
        onClick={() => {
          setInteractive(false)
          void window.scNav?.setInteractive?.(false)
        }}
      >
        ⇱
      </button>
    </div>
  )
}

export default function App() {
  useStantonData()
  useNativeBridge()
  useTelemetryBridge()
  useArrivalTitles()
  useEffect(startTrail, [])
  useEffect(startOreFinds, [])
  useEffect(startSharedOres, [])
  useEffect(startDanger, [])
  useEffect(startPlaces, [])
  useEffect(startOps, [])
  useEffect(startRouting, [])
  useEffect(startLive, [])
  useEffect(startMissions, [])
  useEffect(startSharedMaps, [])
  useEffect(startApproaches, [])
  useEffect(startSharedApproaches, [])
  useEffect(startJournal, [])
  useEffect(startCaves, [])
  useEffect(() => void startGuide(), [])
  useEffect(startAdventures, [])
  const interactive = useNavStore((s) => s.interactive)
  const selectedBodyId = useNavStore((s) => s.selectedBodyId)
  const focusRequest = useNavStore((s) => s.focusRequest)
  const destination = useNavStore((s) => s.destination)
  const clearFocus = useNavStore((s) => s.clearFocus)
  const requestFocus = useNavStore((s) => s.requestFocus)
  const showChrome = useOverlayStore((s) => s.showChrome)
  const showBackground = useOverlayStore((s) => s.showBackground)
  const opacity = useOverlayStore((s) => s.opacity)
  const uiScale = useOverlayStore((s) => s.uiScale)
  const showNavHud = useOverlayStore((s) => s.showNavHud)
  const systemId = useSystemStore((s) => s.systemId)
  const [section, setSection] = useState<SettingsSection>('map')
  const [tab, setTab] = useState<ArkTab>('search')
  const guideAsked = useGuide((s) => s.asked)
  useEffect(() => { if (guideAsked) setTab('guide') }, [guideAsked])
  const selectedPin = useMarkers(s => selectedBodyId?.startsWith('pin:') ? s.pins.find(p => p.system === systemId && p.id === selectedBodyId) : undefined)
  const selected = selectedPin ?? (selectedBodyId ? getBody(selectedBodyId) : null)
  const focusName = selected?.name ?? destination?.name
  const inLocalView = Boolean(focusRequest)
  const canEnterOrbit =
    selected &&
    (selected.kind === 'planet' || selected.kind === 'moon' || isSiteZoomable(selected)) &&
    focusRequest?.id !== selected.id
  const chrome = showChrome
  // Game mode swaps the whole map for the flight card.
  const inGame = !interactive
  const surveying = useSurvey((s) => s.bodyId !== null)
  const replaying = useReplaying()
  const planning = usePhoto((s) => s.open !== null)
  const caving = useCaves((s) => s.openId !== null)
  // Both lie over the map, so its own controls have nothing to work on.
  const covered = surveying || caving
  const placing = useWindowStore((s) => s.placing) && inGame
  // Also sizes the window for the card's shape and the readouts beside it.
  useEffect(startCockpit, [])
  const spread = useDress().style === 'dash'
  const [mapHotkey, setMapHotkey] = useState('Ctrl+Shift+N')
  useEffect(() => {
    if (!inGame) return
    void window.scNav?.getSettings?.().then((s) => setMapHotkey(s.hotkeys.toggleInteractive.replace('CommandOrControl', 'Ctrl')))
  }, [inGame])

  // Frameless HUD: main swaps to HUD bounds and floats the window on top.
  useEffect(() => {
    void window.scNav?.setHudMode?.(!chrome).then((s) => s && useWindowStore.getState().apply(s))
  }, [chrome])

  const shellStyle = {
    opacity: inGame ? 1 : opacity,
    '--ui-scale': uiScale,
  } as CSSProperties

  return (
    <div
      className={`shell ${inGame ? 'in-game' : 'interactive'} ${chrome ? '' : 'bare'} ${
        showBackground ? '' : 'no-bg'
      }`}
      style={shellStyle}
    >
      {inGame && <GameCard hotkey={placing ? '' : mapHotkey} placing={placing} />}
      {placing && !spread && <CardPlacer />}
      <div className="panel ark" aria-hidden={inGame}>
        <div className="ark-head">
          {chrome && <TitleBar />}
          <TextureJobBar />
          <MapDrawingBar />
        </div>

        <div className="map-wrap">
          {chrome && (
            <>
              <div className="ark-corner tl" />
              <div className="ark-corner tr" />
              <div className="ark-corner bl" />
              <div className="ark-corner br" />
            </>
          )}
          <ErrorBoundary label="Map">
            <StantonMap paused={inGame || surveying || replaying || planning || caving} />
          </ErrorBoundary>
          {surveying && <ErrorBoundary label="Survey"><SurveyView paused={inGame || caving} /></ErrorBoundary>}
          {replaying && <ErrorBoundary label="Replay"><ReplayView paused={inGame || caving} /></ErrorBoundary>}
          {planning && <ErrorBoundary label="Photo planner"><PhotoView paused={inGame || caving} /></ErrorBoundary>}
          {caving && <ErrorBoundary label="Cave map"><CaveView paused={inGame} /></ErrorBoundary>}
          {interactive && !caving && <SurveySwitch />}
          {showBackground && !covered && <div className="map-vignette" />}
          {!covered && (chrome || selected) && focusName && <div className="map-focus-chip">{focusName}</div>}
          {!chrome && <BareToolbar />}
          {chrome && interactive && !covered && <MapToolbar />}
          {interactive && <MapContextMenu />}
          {interactive && !caving && tab !== 'display' && <OreLegend />}
          {interactive && !covered && <FogLegend />}
          {interactive && <MapDanger />}
          {interactive && <MapReroute />}
          {interactive && <MapHolds />}
          {interactive && !caving && <TrafficLegend />}
          <MapPassengers covered={covered} />
          {interactive && <MissionEnd />}
          {showNavHud && !caving && <NavHud />}
          {selected && !selected.id.startsWith('pin:') && interactive && <InfoPanel />}
          {interactive && !covered && canEnterOrbit && (
            <button
              type="button"
              className="map-system-btn"
              onClick={() => requestFocus(selected.id)}
            >
              Fly to
            </button>
          )}
          {interactive && !covered && inLocalView && (
            <button type="button" className="map-system-btn" onClick={() => clearFocus()}>
              System view
            </button>
          )}
          {chrome && !covered && (
            <div className="map-hint">
              {inLocalView
                ? 'Scroll to zoom · drag to orbit · System view returns to the star'
                : `${systemName(systemId)} · scroll to zoom · double-click to fly to an object`}
            </div>
          )}

          <div id="ark-float-root" className="ark-float-root" />
          {interactive && <GalaxyMap />}

          {chrome && tab === 'bookmarks' && (
            <div className="ark-float-panel ark-overlay-panel ark-display-panel">
              <BookmarksPanel onLocate={() => setTab('search')} />
            </div>
          )}
          {chrome && tab === 'notes' && (
            <div className="ark-float-panel ark-overlay-panel ark-display-panel">
              <NotesPanel />
            </div>
          )}
          {chrome && tab === 'routes' && (
            <div className="ark-float-panel ark-overlay-panel ark-display-panel">
              <div>
                <WaypointPanel />
                <div className="waypoint-panel"><ApproachPanel /><SharedApproaches onLocate={() => setTab('search')} /></div>
              </div>
            </div>
          )}
          {chrome && tab === 'ops' && (
            <FloatingPanel title="Operations" storageKey="sc-nav-ops-panel" onClose={() => setTab('search')}>
              <OperationsPanel />
            </FloatingPanel>
          )}
          {chrome && tab === 'missions' && (
            <FloatingPanel title="Missions" storageKey="sc-nav-missions-panel" onClose={() => setTab('search')}>
              <MissionsPanel />
            </FloatingPanel>
          )}
          {chrome && tab === 'expeditions' && (
            <FloatingPanel title="Expeditions" storageKey="sc-nav-expeditions-panel" onClose={() => setTab('search')}>
              <ExpeditionsPanel />
            </FloatingPanel>
          )}
          {chrome && tab === 'journal' && (
            <FloatingPanel title="Journal" storageKey="sc-nav-journal-panel" onClose={() => setTab('search')}>
              <JournalPanel />
              <ReplayLibrary />
              <PhotoLibrary />
            </FloatingPanel>
          )}
          {chrome && tab === 'guide' && (
            <FloatingPanel title="Field guide" storageKey="sc-nav-guide-panel" wide={500} onClose={() => setTab('search')}>
              <FieldGuide />
            </FloatingPanel>
          )}
          {chrome && tab === 'caves' && !caving && (
            <FloatingPanel title="Caves and interiors" storageKey="sc-nav-caves-panel" onClose={() => setTab('search')}>
              <CavesPanel />
            </FloatingPanel>
          )}
          {chrome && tab === 'display' && (
            <FloatingPanel title="Filters" storageKey="sc-nav-filters-panel" onClose={() => setTab('search')}>
              <DangerPanel onSettings={() => { setSection('reports'); setTab('overlay') }} />
              <OreFinder />
              <PoiFilterPanel />
              <NavFeedback />
            </FloatingPanel>
          )}
          {chrome && tab === 'overlay' && (
            <div className="ark-float-panel ark-overlay-panel ark-display-panel ark-settings-panel">
              <OverlaySettingsPanel section={section} onSection={setSection} />
            </div>
          )}
        </div>

        {chrome && (
          <footer className="ark-footer">
            <div className="ark-footer-left">
              <div className="ark-brand">
                <div className="ark-brand-mark" aria-hidden />
                <div>
                  <div className="ark-brand-name">SC NAV</div>
                  <div className="ark-brand-sub">STARMAP OVERLAY</div>
                </div>
              </div>
            </div>

            <div className="ark-footer-right">
              <div className="ark-tabs">
                {(
                  [
                    ['search', 'SEARCH'],
                    ['bookmarks', 'BOOKMARKS'],
                    ['notes', 'NOTES'],
                    ['routes', 'ROUTES'],
                    ['ops', 'OPERATIONS'],
                    ['missions', 'MISSIONS'],
                    ['expeditions', 'EXPEDITIONS'],
                    ['journal', 'JOURNAL'],
                    ['guide', 'FIELD GUIDE'],
                    ['caves', 'CAVES'],
                    ['display', 'FILTERS'],
                    ['overlay', 'SETTINGS'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`ark-tab ${tab === id ? 'active' : ''}`}
                    onClick={() => setTab(tab === id && id !== 'search' ? 'search' : id)}
                  >
                    <span className="ark-tab-label">{label}</span>
                  </button>
                ))}
              </div>

              {/* ARK: thin search field lives in the footer; results float over the map. */}
              <div className="ark-footer-search active">
                <SearchBar compact floatingResults />
              </div>
            </div>
          </footer>
        )}
      </div>
      {interactive && <MarkerEditor />}
      {interactive && <PlaceEditor />}
      <LoadingSplash />
      <ExplorerNotice />
      <UpdatePrompt />
      <PassengerLetter />
      <PassengerLeave />
    </div>
  )
}
