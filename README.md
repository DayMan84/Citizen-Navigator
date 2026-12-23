# Citizen-Navigator
Star Citizen Navigation tool is used to assist pilots in knowing where they are in the verse and provides vital information, including user created waypoints and destinations for easy in game navigation and geographical awareness.

## SC Nav Overlay

EAC-safe Star Citizen navigation overlay for **Stanton**: a resizable always-on-top map with search, destinations, travel routes, and live position feedback.

Inspired by [RSI Starmap](https://robertsspaceindustries.com/en/starmap), [Valalol / Project Jericho](https://github.com/Valalol/Star-Citizen-Navigation), [SC Overlay](https://sc-overlay.subliminal.gg/), and the realistic Three.js look of [Lunia-UK/star-map](https://github.com/Lunia-UK/star-map).

## Safety model

This does **not** inject into Star Citizen, hook Easy Anti-Cheat, read process memory, or modify game files.

| Source | What it gives you |
| --- | --- |
| `/showlocation` → clipboard | Precise global XYZ (same approach as Jericho / Valalol) |
| RSI Game Telemetry | Location hierarchy, pilot instruments, quantum target, distance and ETA |
| `game.log` | Coarse location hints (zone / station names) |

## Features (v0.1+)

- Transparent Electron overlay — drag the title bar, resize the window; position persists
- Game mode while flying (`Ctrl+Shift+N`): a small flight card with your position, heading, speed, height and distance. Clicks go to the game, and the 3D map stops drawing. Set its corner, size and screen under **Settings → Mini Map → Game mode**, or choose **Move and resize card** there to drag it into place on the screen. **Camera → Map heading** sets which way is up on the card: **Lock map north** turns your icon, **Player north** turns the map and compass around you
- **Automatic modes**: the flight card's large readouts follow what you are doing. Flying over a world shows heading, speed and height. In space, landed, driving and quantum travel show fuel, hull or ETA. On foot, in a station or in EVA shows food, water and blood oxygen, which stay on this computer. The fourth readout is the distance whenever a destination is set
- **Quantum destination**: with a quantum destination set in the game, the flight card names it in open space. During a jump, the destination and percentage sit at the centre of a moving star field. On arrival, the planet, moon or station zooms into the disc before the compass and markers fade in. The frame and telemetry stay visible throughout the jump. The card estimates speed from the distance left
- **Player marker**: the map and flight card mark you with a top-down icon that matches what you are flying, driving or walking. The Gladius, Avenger, Cutlass, Prospector, Constellation and Hercules have their own drawings, and other ships get one by size. Pick a fixed icon, the arrow or a colour under **Settings → Navigation → Player marker**. The icons are original fan art, not taken from game or website models
- **Easy on the graphics card**: the map draws at about 60 frames a second while the view moves and 30 while it rests, whatever the screen's refresh rate, and not at all in game mode
- **Compact card**: on foot at a space station or main city, the flight card folds into a small panel once the location title has faded. The panel settles at the top or bottom of the card's space, whichever is nearer the edge of the screen. It opens when you take control of a ship or vehicle, or leave the area. Turn it off with **Compact at stations** under **Settings → Mini Map → Flight card behaviour**
- **Location titles**: in game mode a large title appears in the middle of the screen when you reach a new place, for about five seconds. It waits six seconds first, counted from the end of any jump, because the game names places a little early. Change that with **Title delay**. It takes no clicks. Turn both off under **Settings → Overlay → Arrival titles**, along with the card's transitions
- **Card readouts**: ship model, temperature, air quality, pressure and outside air density on any side of the flight card, set under **Settings → Mini Map → Card readouts**. In a sealed ship the game reports cabin air, so readings are marked CABIN, INDOOR or OUTSIDE. The card's map also shows climb and sink rate, in red when the ground is less than eight seconds away. At a space station the globe gives way to a model of that kind of station with its name
- **Ore map**: search for an ore under **Filters → Ore map** and every planet and moon that has it gets a ring coloured by its share of the rocks there, on the map and on the flight card. Under the ore's name is its scanner signature, for one rock (Stileron: 3185) and for each size of cluster (two rocks: 6370). A planet or moon's info panel lists its ores. The ground itself is only coloured where the ore's areas are known. That is Arial and Hurston, for ores that never spawn on acidic ground, which is grey. Its edges are estimated from the surface colours (`scripts/build-ore-zones.mjs`). Zone facts from [Star Compendium](https://star-compendium.com), other data from the [Star Citizen Wiki API](https://api.star-citizen.wiki); refresh it with `npm run data:ores`
- **Auto /showlocation**: turn it on under **Settings → Navigation → Auto /showlocation** to have the overlay type `/showlocation` on an adaptive or fixed schedule while Star Citizen is the active window, with or without telemetry. Pressing Enter in the game pauses it while you chat, and Enter again (or Esc) resumes it. It waits while any key is held. The card shows AUTO, PAUSED or WAITING. The overlay only looks for Enter and Esc, and never blocks or records keys
- **Mini map zoom** — Enable **Zoom by surface height** in **Settings > Mini Map** to follow your position as you descend or climb. Radar height sets the visible ground radius (1.5 km plus four times your height, capped at the globe). Without a radar reading the usual destination and trail framing applies. The card shows the radius beside AGL or MAN. A cyan arrow marks a destination beyond the edge.
- **Manual zoom** — With a player fix in game mode, Ctrl+Alt+Page Up zooms in, Ctrl+Alt+Page Down zooms out, and Ctrl+Alt+Home resets the range to automatic framing. Each step changes magnification by 1.5x. A manual range lasts until reset, a world change or leaving game mode. Edit or clear the shortcuts in **Settings > Overlay > Hotkeys**.
- **Nav trail**: a line along where you have been this session and a dot for every `/showlocation`, on the map and the card. Set its colour or turn either off under **Settings → Navigation → Nav trail** Star Citizen must run in borderless or windowed mode
- Realistic Stanton 3D map with procedural body textures, orbits, Aaron Halo hint, starfield
- **38 bodies** + **722 POIs** (366 QT) from the Jericho / starmap.space community dump
- **Time of day**: local solar time, the sun's direction on the compass, and how long until dark or light on your current heading and speed. The card shades the night side, and surface locations show their local time and next sunrise or sunset. Turn it off under **Settings → Mini Map → Daylight**. Method checked against [VerseTime](https://github.com/dydrmr/VerseTime), whose published game data also gives the position of Stanton's light. Times marked `~` (Yela, Adir, Vuur) are less certain, and worlds without rotation data (Nyx, Fuego) show none
- Search → set destination or **+ Leg** for multi-leg routes (reorder / remove)
- **QT marker hints** (amber dashed path): intermediate hops + closest QT for final approach
- Hotkey copies `/showlocation` for pasting in chat (`Ctrl+Alt+L`)

## Navigating overlapping objects

From the system overview, double-click a cluster over a planet to frame that planet and its moons. Once zoomed in, double-click a moon, station or surface location to focus it directly. Single-click and right-click still act on the object under the pointer.

## Map labels

Stars, planets and belts provide orientation while you explore. Toggle those names with the T button or **Settings → Map → Overview labels**. Hover over a location, moon, jump gate or personal marker to reveal its name. The selected name stays in the upper-left corner even when you pan away or switch to HUD mode.

## Personal markers

- Use the pin on the map toolbar or **Bookmarks → Personal markers → Mark my position**. A new marker captures the position when the editor opens. For a precise recovery point run /showlocation first.
- Right-click a visible moon or planet and choose **Mark this surface point**, or right-click a mapped location and choose **Add marker at** that place. Surface points are fixed to the ground at the moment of the click. The menu shows how much ground one pixel covers, so zoom in before marking if you need a finer position. Globe picks use the smooth mean-radius sphere. Terrain height can differ.
- Choose a symbol and color, name the marker, and add notes such as ship type, shard, cargo or landmarks. Click a marker to edit it. **Save & route** replaces the active route. Use **+ Stop** to keep an existing destination.
- Search, hide, locate or edit markers in **Bookmarks**. Locate stops Follow and flies to the marker. Personal marker arrival is 50 m. Markers are local to this device and grouped by star system. They record locations and cannot follow a moving ship or confirm an object still exists.
- Surface points within 3% of a body's radius above or below sea level rotate with the body. Other points retain fixed global XYZ.
- Optional **Save last known position on death** uses a live telemetry death event and a clipboard or tracked planetary fix no older than 15 seconds. It skips missing, quantum and coarse location data. The recovery marker records the age and source of the position.

### Surface relief

**Surface relief** shades hills, ridges and craters from the installed surface maps, then adds finer ground detail as you zoom in. The map shows where the ground changes, but its colors are only a hint of height, and detail finer than the map is invented. Do not use it to judge terrain clearance. You can come down to 0.5% of a world's radius: 5 km over Hurston, below its clouds. Turn relief off under **Settings → Map → Planet surfaces** to save graphics power.

When you focus a place on the ground, the camera circles it freely and tilts from straight above to side-on. Double-click a planet once for its moons and again to go to the planet itself.

### Weather

- **Live conditions** show the temperature, pressure and breathable air that the game reports where you are. They appear in the telemetry panel and HUD, and on the map label and details of the planet or moon you are on or near. They stay on your computer. Cabin and indoor air is recognised and not shown as a world's weather.
- **Clouds** are placeholder skies for every planet and moon, not live weather. The game does not share cloud cover, rain, wind or storms with other programs, so the clouds stay illustrative on the world you are visiting too. Up close they are 3D (**Volumetric clouds**), and their quality drops by itself when the map runs slowly. Turn either off under **Settings → Map → Planet surfaces**.
- **Mark weather here** in the right-click menu or telemetry panel records rain, a storm, snow, a sandstorm or fog that you saw. The marker shows its age and fades after the time you choose. Faded markers stay in **Bookmarks** until you remove them or choose **Seen again**.

Run **node scripts/test-markers.mjs** for offline marker tests.

## Map data

Live `starmap.space` API returned HTTP 500 during setup, so the app ships a converted dump from
[Valalol/Star-Citizen-Navigation `Database.json`](https://github.com/Valalol/Star-Citizen-Navigation)
(same lineage as Project Jericho / starmap.space).

```bash
npm run data:starmap # download the starmap.space data first (not stored in this repository)
npm run data:build   # rebuild public/data/systems/{stanton,pyro,nyx}.json from data/raw
```

## Run

```bash
npm install
npm run dev
```

Requires Windows 10/11, Node 20+, and Star Citizen in **borderless windowed** for the overlay to sit on top cleanly.

### Live GPS and telemetry

1. In Star Citizen, open **Options → Comms, FOIP, VR & Head Tracking**. Choose **Local Only** for Local Services Access and enable **Game Telemetry**. Leave Game Telemetry Actions off.
2. Launch the desktop overlay with **launch.bat**. Open **Settings → Telemetry → Game telemetry**, enter the **Game Telemetry Passphrase**, and select **Connect**. Once a connection works, the passphrase is saved on this computer, encrypted for your Windows account, and the overlay reconnects by itself at launch. If it changes, enter the new one. **Forget passphrase** deletes the saved copy.
3. Use **Live navigation fields** to check frame sequence, location IDs and flight instruments. Enable **Follow player** to focus the detected body. Optional automatic system switching clears the old route. **Sync game route** follows a mapped quantum destination when there are no explicit waypoint legs.
4. Run /showlocation for coordinates after spawning, while aligning for quantum travel and after arrival. **Auto /showlocation** can do this for you. Disconnecting restores your previous camera refresh settings.

The app reads TelemetryStream on 127.0.0.1 port 2942. The wire fields follow [SDK sc-5.0.4](https://github.com/cig-oss/starcitizen-sdk/tree/sc-5.0.4/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1). No separate SDK installation is needed. See [RSI setup](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/).

**FIXED** indicates a fresh coordinate. **TRACKING** and **ESTIMATED** use pilot speed, climb and heading in the rotating body frame. Strafing and drift introduce error. The translucent sphere and card ring show a heuristic for drift based on speed, turning, time and vertical discrepancies. They are uncalibrated. Moving estimates expire after 120 seconds or 50 km, on telemetry gaps, or on incompatible movement. Confirmed surface parking can retain the rotating coordinate until takeoff. Walking, EVA and free flight in space have no continuous XYZ source.

The flight card shows GPS confidence and elapsed time since the last measured fix. An estimate does not reset this clock. On telemetry loss the last known surface position stays attached to the rotating body without extrapolating the last velocity. Last-known markers expire after 90 seconds from the last position update. Quantum and approximate markers clear on disconnection.

During coupled flight the tracker compares successive clipboard fixes against its predictions after at least 500 metres of travel. It keeps a session-only error rate and the most recent correction in memory. Large misses increase the urgency of the next adaptive check. Manual coordinates, changes of world and discontinuities do not train this estimate. No flight recording is required.

### Navigation testing

Under **Settings → Navigation → Auto /showlocation**, adaptive fixes use the configured time as the shortest interval. With a healthy feed they pause in quantum travel, with no actor, and during confirmed parking. Steady coupled flight can wait up to 90 seconds. Turning, high uncertainty, final approach and missing telemetry restore the shorter interval. Disable adaptive fixes for fixed timing. Automatic chat remains opt-in.

Use **Settings → Telemetry → Recordings & history → Flight recorder** to start a local recording before obtaining a fresh fix. For validation, fly with several measured fixes at short intervals. Stop and replay to compare predictions with alternate withheld measurements. Check the unavailable count alongside mean, 95th percentile and maximum errors in metres. Replay doesn't change live navigation. Exports contain locations, coordinates, timestamps, ship and instruments. Keep them private. Recording stops on disconnect, map change or 36,000 frames. To replay a saved flight from the project folder, run:

    node scripts/replay-flight.mjs flight.json [grid.json]

### Experimental decoupled flight

Load a regional elevation grid in the recorder panel before taking a fresh fix. Only load calibrated data for your current build. The overlay checks the system and world ID. It cannot verify the build, accuracy or altitude datum. Grids are held in memory until unloaded or the application closes. No measured terrain grid ships with the app. Visual relief is unsuitable.

JSON format example showing field order only:

    {"system":"stanton","body":"yela","build":"example","north":0.01,"west":-0.01,"stepDeg":0.01,"width":2,"height":2,"metres":[100,105,102,null]}

Use the body's internal map ID, degrees in the coordinate system used by latLonOf, and terrain elevation above game sea level in metres. The northwest sample is first, then east along each row, stepping south between rows. Missing heights are null. Use finely spaced samples with coverage around the entire flight. Files must be under 32 MB.

The matcher tests 72 constant courses from a measured anchor for up to 15 seconds. It compares sea-level altitude minus radar height against each simulated path. It needs at least 200 m of travel, 12 samples and 25 m of terrain variation. Flat, missing and competing profiles can leave the course unknown. The amber vector is estimated ground travel, independent of ship heading. Turns, buildings and coarse terrain can give incorrect results. Always verify against held-out measurements.

**QUANTUM** interpolates a plausible straight leg from an anchored start to a known target. Curved paths and arrival offsets can differ. The game supplies the remaining distance and ETA independently. **APPROXIMATE** uses location names, with a map marker only for matched sites. **LOST** means there is insufficient position data. Only confirmed or manual fixes advance waypoints.

The terrain warning projects the current descent over eight seconds. QT range uses measured travel and fuel loss on a long jump. Possible fuel stops are limited to four mapped Stanton ports with a 10% reserve on each leg. Confirm access and services in game. The overlay keeps up to 100 clipboard fixes locally during telemetry sessions. Clear them under **Local fixes**. Historical fixes never seed a live session.

Run **node scripts/test-telemetry.mjs** for offline tests and **npm run build** for the production build.

### In-game position updates

1. Open chat (`Enter` by default)
2. Paste `/showlocation` and press Enter. `Ctrl+Alt+L` does both steps for you, using `Enter` to open chat
3. The overlay reads the clipboard and places you on the map

## Hotkeys

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+N` | Game mode on / off |
| `Ctrl+Shift+M` | Show / hide overlay |
| `Ctrl+Alt+L` | Copy `/showlocation` to clipboard |

## Project layout

```
electron/          Overlay shell, hotkeys, clipboard + game.log watchers
src/map/           Three.js / R3F Stanton scene
src/data/stanton.ts  Body & POI reference coordinates
src/components/    Search, nav feedback, chrome
```

## Notes

- Body coordinates are community approximations for navigation UX; refine against fresh Jericho / starmap.space dumps as patches shift orbits.
- Moon / station offsets are intentionally simplified for v1 readability.
- No multi-system map yet (Pyro etc.) — Stanton only by design for this milestone.
