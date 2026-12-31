import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { TitleExit } from '@/nav/arrival'
import type { MarkerChoice } from '@/map/shipIcons'

export type RenderStyle = 'textured' | 'wireframe' | 'outline' | 'color'

/** Compact destination readout placement (replaces the old corner panel by default). */
export type NavHudPlacement = 'top' | 'bottom' | 'side' | 'panel'

/** Which way is up on the flight card, and on the map while following. */
export type FollowHeading = 'free' | 'north' | 'player' | 'waypoint'


export type CardStyle = 'card' | 'ring' | 'dash'

export type OverlayDisplay = {
  /** ARK title bar, footer tabs, frame border and corner brackets. */
  showChrome: boolean
  /** How to move the map, in its top left corner. */
  showMapHelp: boolean
  /** Dark panel / space background behind the map (off = map floats over the game). */
  showBackground: boolean
  /**
   * Backdrop while the map background is on.
   * off — flat space, stars — point starfield, universe — Milky Way.
   */
  backdrop: 'off' | 'stars' | 'universe'
  /** Brightness of the point starfield and the universe map. 1 is the full image. */
  skyBrightness: number
  /** SPHEREx universe map. infrared includes dust and gas; night is stars only. */
  universeMap: 'infrared' | 'night'
  showOrbits: boolean
  /** Whole-overlay opacity while interactive. */
  opacity: number
  /** How solid the background of the in-game card is. Its text stays fully opaque. */
  gameCardOpacity: number
  /** The rectangular flight card, the round one with its readouts in a ring, or separate pieces over the cockpit. A ship can have its own. */
  cardStyle: CardStyle
  /** Look of the overlay in the game: 'auto' matches the ship, otherwise a theme's id. */
  theme: string
  renderStyle: RenderStyle
  /** Tint used by the outline / wireframe / color styles. */
  styleColor: string
  routeColor: string
  routeWidth: number
  /** What marks you on both maps: the arrow, an icon matching your ship, or one chosen icon. */
  marker: MarkerChoice
  markerColor: string
  /** Line along where you have been. */
  showTrail: boolean
  trailColor: string
  /** A dot on the trail for every /showlocation. */
  showFixMarkers: boolean
  /** With no destination on this world, zoom the flight card's map to the last ten minutes of trail. */
  zoomToTrail: boolean
  /** Centre on the pilot and scale by radar height above terrain. */
  zoomByHeight: boolean
  /** Local time, sun direction and time to dark or light. */
  showSun: boolean
  /** Extra readouts beside the flight card, and which side they are on. */
  infoSide: 'off' | 'top' | 'bottom' | 'left' | 'right'
  infoShip: boolean
  infoTemperature: boolean
  infoAir: boolean
  infoPressure: boolean
  infoDensity: boolean
  /** Climb and sink rate in the corner of the flight card's map. */
  showClimb: boolean
  /** Learn from telemetry how each ship speeds up, brakes and lands. Kept on this computer. */
  learnShips: boolean
  /** Say on the flight card when to start slowing down. */
  brakeCue: boolean
  /** Ask GitHub at startup whether there is a newer version. */
  checkUpdates: boolean
  /** Version the player chose not to be asked about. */
  skippedVersion: string
  /** Bullets on the flight card: green where weapons may be used, red and crossed out in an armistice zone. */
  showArmistice: boolean
  /** Emblem of whoever polices the place, or a skull where nobody does. */
  showLaw: boolean
  /** Show the station you are at on the flight card instead of the globe. */
  showStation: boolean
  /** Change the card's readouts to suit what the player is doing. */
  autoMode: boolean
  /** Fades and slides on the flight card. */
  cardMotion: boolean
  /** Fold the card into a small panel at stations and cities. */
  compactAtHubs: boolean
  /** Large title over the game on reaching a new place. */
  locationTitles: boolean
  titleExit: TitleExit
  /** Seconds to wait after the game reports a new place, or after a jump ends. */
  titleDelaySeconds: number
  /** Shade the night side of the flight card's globe. */
  showNightShade: boolean
  followPlayer: boolean
  /** Top-down follow camera (looks down on the player). */
  followTopDown: boolean
  /** Map orientation while following. */
  followHeading: FollowHeading
  /** Colour worlds by how common the chosen ore is. */
  oreMap: boolean
  /** Shade the areas where players reported PvP or griefing. */
  showDanger: boolean
  /** Warn on coming near one, and ask whether it is still there. */
  dangerAlerts: boolean
  /** Report the area when the game log says another player killed you. */
  reportDeaths: boolean
  /** Send your reports and answers to the shared service. */
  shareReports: boolean
  /** Send your ore finds to the shared service. */
  shareOres: boolean
  /** Shade the ore finds of other players too. */
  sharedOres: boolean
  ore: string
  /** Virtual passengers to fly between ports. Everything about them stays on this computer. */
  passengers: boolean
  /** The seatbelt sign and the flights button in a bar of their own over the game. */
  passengerBar: boolean
  /** The sound of the seatbelt sign. */
  passengerSound: boolean
  /** The flight attendant's announcements. */
  passengerVoice: boolean
  /** Shade the map by where passengers are waiting and which way they fly. */
  showTraffic: boolean
  showNavHud: boolean
  /** Folded away to a small tab by the player. */
  navHudFolded: boolean
  /** Where the destination / fix readout sits when enabled. */
  navHudPlacement: NavHudPlacement
  /** Where the boxed panel stands: the top center, or a corner. */
  hudCorner: 'tc' | 'tl' | 'tr' | 'bl' | 'br'
  /** Mirror in-game QT destinations parsed from game.log onto the overlay route. */
  syncGameRoute: boolean
  /** Change the map to the star system the game says the player is in. */
  autoSystem: boolean
  uiScale: number
  /** Survey: evenly lit bodies. Stellar: day/night from the star. */
  lighting: 'survey' | 'stellar'
  /** Stellar lighting: tint the night side with a teal scan glow. */
  nightScan: boolean
  showLabels: boolean
  showAtmosphere: boolean
  /** Illustrative cloud layers. The game does not report real cloud cover. */
  showClouds: boolean
  /** Ray-marched 3D clouds up close. Off draws a flat layer, which is much lighter. */
  volumetricClouds: boolean
  /** Hills and ridges shaded from the surface maps. Estimated, not measured height. */
  showRelief: boolean
  /** Open the info panel when zooming into a POI (off = only via the circled i). */
  autoInfoPanel: boolean
  /**
   * When on, a body uses the optional 8K albedo while the camera is close.
   * Overview and any body without an 8K file keep the default smaller map.
   */
  hiResTextures: boolean
  /** Object name colour. Default is the in-game starmap white. */
  labelColor: string
}

export const DEFAULT_OVERLAY_DISPLAY: OverlayDisplay = {
  showChrome: true,
  showMapHelp: false,
  showBackground: true,
  backdrop: 'universe',
  skyBrightness: 0.5,
  universeMap: 'infrared',
  showOrbits: true,
  opacity: 1,
  gameCardOpacity: 0.86,
  cardStyle: 'card',
  theme: 'auto',
  renderStyle: 'textured',
  styleColor: '#3dd6ff',
  routeColor: '#39ff9c',
  routeWidth: 2.4,
  marker: 'auto',
  markerColor: '#ffffff',
  showTrail: true,
  trailColor: '#ffb347',
  showFixMarkers: true,
  zoomToTrail: true,
  zoomByHeight: false,
  showSun: true,
  showNightShade: true,
  infoSide: 'bottom',
  infoShip: true,
  infoTemperature: true,
  infoAir: true,
  infoPressure: true,
  infoDensity: false,
  showClimb: true,
  learnShips: true,
  brakeCue: true,
  showArmistice: true,
  checkUpdates: true,
  skippedVersion: '',
  showLaw: true,
  showStation: true,
  autoMode: true,
  cardMotion: true,
  compactAtHubs: true,
  locationTitles: true,
  titleExit: 'fade',
  titleDelaySeconds: 6,
  followPlayer: false,
  followTopDown: true,
  followHeading: 'free',
  oreMap: false,
  showDanger: true,
  dangerAlerts: true,
  reportDeaths: true,
  shareReports: true,
  shareOres: true,
  sharedOres: true,
  ore: '',
  passengers: false,
  passengerBar: true,
  passengerSound: true,
  passengerVoice: true,
  showTraffic: true,
  showNavHud: true,
  navHudFolded: false,
  navHudPlacement: 'panel',
  hudCorner: 'tc',
  syncGameRoute: true,
  autoSystem: true,
  uiScale: 1,
  lighting: 'survey',
  nightScan: true,
  showLabels: true,
  showAtmosphere: true,
  showClouds: true,
  volumetricClouds: true,
  showRelief: true,
  autoInfoPanel: true,
  hiResTextures: false,
  labelColor: '#ffffff',
}

type OverlayState = OverlayDisplay & {
  set: (patch: Partial<OverlayDisplay>) => void
  toggle: (
    key:
      | 'showChrome'
      | 'showBackground'
      | 'followPlayer'
      | 'followTopDown'
      | 'showOrbits'
      | 'showLabels'
      | 'showNavHud'
      | 'syncGameRoute'
      | 'autoInfoPanel'
      | 'showTrail'
      | 'showAtmosphere'
      | 'nightScan',
  ) => void
  reset: () => void
}

export const useOverlayStore = create<OverlayState>()(
  persist(
    (set) => ({
      ...DEFAULT_OVERLAY_DISPLAY,
      set: (patch) => set(patch),
      toggle: (key) => set((s) => ({ [key]: !s[key] }) as Partial<OverlayDisplay>),
      // What a player agreed to send is not a display option, so a reset never turns sharing back on.
      reset: () => set(({ reportDeaths, shareReports, shareOres }) => ({ ...DEFAULT_OVERLAY_DISPLAY, reportDeaths, shareReports, shareOres })),
    }),
    {
      name: 'sc-nav-overlay-display',
      version: 11,
      partialize: ({ set: _s, toggle: _t, reset: _r, ...rest }) => rest,
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<OverlayDisplay> & Record<string, unknown>
        if (version < 2) {
          // Old installs only had a corner panel — keep it usable, default new layout to bottom text.
          if (!p.navHudPlacement) p.navHudPlacement = 'bottom'
          if (p.followTopDown == null) p.followTopDown = true
          if (!p.followHeading) p.followHeading = 'free'
        }
        // Route sync should be on unless the user explicitly turned it off.
        if (p.syncGameRoute == null) p.syncGameRoute = true
        // The app no longer sends /showlocation by itself.
        for (const old of ['autoShowLocation', 'followAutoShowLocation', 'gameAutoShowLocation', 'adaptiveFixes', 'followShowLocationSeconds']) delete p[old]
        // The map always shows real sizes and distances now.
        delete p.mapScaleMode
        // Click-through became game mode, which has its own card.
        delete p.hudWhenClickThrough
        delete p.clickThroughOpacity
        // The list of map controls was open for everyone before.
        if (version < 10) delete p.showMapHelp
        // The position block moved to the top center. A layout the player chose stays, apart from the top left, where the map controls are now.
        if (version < 11 && (p.navHudPlacement === 'bottom' || (p.navHudPlacement === 'panel' && (p.hudCorner ?? 'tl') === 'tl'))) {
          p.navHudPlacement = 'panel'
          p.hudCorner = 'tc'
        }
        if (!p.labelColor) p.labelColor = '#ffffff'
        if (version < 3 && !p.backdrop) {
          p.backdrop = p.showStars === false ? 'off' : 'universe'
        }
        delete p.showStars
        if (version < 4 && typeof p.skyBrightness !== 'number') p.skyBrightness = 0.5
        if (version < 5 && p.universeMap !== 'infrared' && p.universeMap !== 'night') p.universeMap = 'infrared'
        return { ...DEFAULT_OVERLAY_DISPLAY, ...p }
      },
    },
  ),
)
