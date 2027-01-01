# Development notes

Notes for working on Citizen-Navigator. If you only want to use the app, read the [README](../README.md).

## Run from source

Needs Windows 10/11 and Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

`launch.bat` does the same with a double-click.

## Test

The tests are separate scripts and need no game:

```bash
node scripts/test-navigation.mjs
node scripts/test-telemetry.mjs
node scripts/test-space-view.mjs
```

The other `scripts/test-*.mjs` files run the same way.

## Branches and versions

| Branch | What it holds |
| --- | --- |
| `main` | The released app. Each release is a tag here. |
| `develop` | Work for the next release. Changes are tried here first. |

Put a larger change on a short-lived branch from `develop`, merge it back and delete the branch. For a release, merge `develop` into `main`, then tag that commit.

Versions are `major.minor.patch`: a new feature raises the middle number, and a release with only fixes raises the last. The tag is always `v` plus the version in `package.json`, such as `v0.3.0`. The app's update check needs that exact form.

## Package a release

1. Set the version in `package.json` (`npm version 0.4.0 --no-git-tag-version`) and describe it in `CHANGELOG.md`.
2. Merge `develop` into `main`.
3. Tag that commit and push the tag: `git tag v0.4.0`, then `git push origin v0.4.0`.

GitHub then runs the tests, builds the app and publishes the release with the zip and the notes from `CHANGELOG.md` (`.github/workflows/release.yml`). It stops if the tag and `package.json` differ.

To build the same zip on your own computer, for example to try it first, run `npm run package`. It writes `release/Citizen-Navigator-v<version>-win-x64.zip`, which holds a folder with `Citizen-Navigator.exe` in it. Users don't need Node.js. The `release` folder is not committed.

- Installed copies look at the latest release and offer to update when its tag, such as `v0.2.0`, is higher than their own version. They only install a file with the exact name that `npm run package` gives it, and check it against the SHA-256 that GitHub lists. Drafts and pre-releases are ignored.
- An app run from source is never replaced. It links to the releases page instead.
- The icon is `public/app-icon.ico`. `npm run icon` draws it again from the app's mark, after a change to `.ark-brand-mark`.
- The exe is not code signed, so Windows SmartScreen warns about it.
- Settings are in `%APPDATA%\sc-nav-overlay`, shared with the development version. Bookmarks, notes, markers and display options are kept separately by each, because the development version runs from `localhost`.

## Project layout

```
electron/            Overlay window, hotkeys, clipboard, Game.log and telemetry readers
src/map/             Three.js / R3F map
src/nav/             Position, tracking and route calculations
src/data/            Map data loading
src/components/      Panels, flight card and settings
public/data/         Map and ore data that ships with the app
server/              Shared reports and ore finds: rules, service and database
scripts/             Data builders, tests and packaging
```

## Shared reports

PvP and griefing reports go to a small service on Cloudflare Workers with a D1 database, at `https://citizen-navigator-reports.citizen-navigator.workers.dev`. `server/rules.ts` holds the rules that the app and the service both use, and `server/api.ts` works with any SQLite-like database, which is how `node scripts/test-danger.mjs` tests it. An app run from source uses the live service too: set `VITE_REPORT_URL=` (empty) in a `.env` file to keep reports on your computer.

To change the service, sign in with `npx wrangler login` and run `npx wrangler deploy` in `server/`. `schema.sql` creates the tables. Released copies of the app have the address built in, so keep it, and keep answering `/v1`.

- **No names:** a report never holds the attacker's name, because RSI's terms don't allow spreading handles without permission. `readReport` drops one if it comes in. Names from the game log stay in the app's own storage, to warn that player only.
- **Copies up to 0.7.0** still send names. `/v1/name` answers them with the normal list and stores nothing. Keep it that way: after an error they would send the same report on every sync. They also expect `offenders` in each answer, which is now always empty.
- The table `kills` holds names from before that. Nothing reads it, and its rows go after 90 days.
- The free plan allows 100,000 requests a day, roughly 70 copies in play around the clock. After that, sharing stops until the next day, and reports wait on the player's computer.
- The app asks for the list once a minute in play and every five minutes otherwise, and the service gives everyone the same copy for 30 seconds.
- An installation can send 20 reports an hour, and can take back its own reports for 10 minutes. The ids are random and not tied to an account, so someone determined can still send false reports.
- `electron/services/deathLog.ts` reads the killer from `Game.log`. Its patterns come from published log samples and have not been checked against a log of a real player kill on the current game version.

### Shards

Reports and missions only go to players on the same shard. `src/store/shardStore.ts` holds the player's shard, and `scripts/test-danger.mjs` tests the separation.

- **Source:** the player types the name or confirms the one in the `<Join PU>` line of `Game.log`, for each shard anew. The telemetry fields with the shard must not be used for this: section 5 of the SDK license keeps telemetry on the player's device, and a scrambled value is still made from it.
- **Sent:** the first half of a SHA-256 of the name. It keeps the plain name out of the database, but names can be guessed, so treat the code as if it were the name. No answer of the service contains it.
- **Older copies** (0.6.0 and before) send no shard. Their reports are stored with an empty one, and only they get them.
- A new app that meets the old service works as before, without separation.

Before the first deploy with shards, update the live database once, then create the new tables, then deploy. In `server/`:

```bash
npx wrangler d1 execute citizen-navigator-reports --remote --file add-shards.sql
```

```bash
npx wrangler d1 execute citizen-navigator-reports --remote --file schema.sql
```

Release the app after the service, not before.

## Missions

`server/missions.ts` answers `/v1/missions`, and `node scripts/test-missions.mjs` tests it. A mission is `open`, `active` or `closed`.

- **Handles** are given out by `mine()` only while a mission is active, and only to those the player chose. Closing sets them to NULL, and leaving or calling off deletes the row.
- **Ratings** go back only to the player who gave them, for open missions of the same giver. No average is made or sent.
- The random number for missions is not the one for reports, so the two can't be linked.
- The free text of a mission is not checked by anyone. To take one down:

```bash
npx wrangler d1 execute citizen-navigator-reports --remote --command "DELETE FROM missions WHERE note LIKE '%...%'"
```

- The app looks once a minute while the tab is open or the player is in a mission. Everyone else causes no requests.
- Rows older than a week are deleted the next time anyone uses missions.

## Shared ore finds

The same service holds players' ore finds under `/v1/ores`, in `server/ores.ts` and its own tables. `node scripts/test-ore-sharing.mjs` tests it.

- **Cells:** a find belongs to a cell of about 6 km on a small moon and 25 km on Hurston. A player counts once in a cell for each ore and game version, so the numbers are players and not rocks.
- **Free plan:** the finished list is kept in one row of `ore_map`, made again at most every 30 minutes. The app fetches it only while an ore is on the map, at most every 30 minutes. That is up to 48 requests a day for each player, against 1,440 for the PvP reports.
- **Limits:** 100 finds an hour for each copy of the app, and 5,000 a day for everyone together, which leaves room in the database's daily limits for the PvP reports.
- **Game version:** read from `FileVersion` in `Game.log`, or else the version of the ore data. Finds from another version count half.
- **Worlds that don't turn on our map** (Nyx I and Fuego have no rotation data): finds are stored with the time they were measured and `turns = 0`, and only counted. Once a world's rotation is known, `x, y, z` can be turned back by its spin at `at`.
- **Wiki:** `npm run data:ores` takes shares from the wiki's rock data. Where it has none, as for Nyx I, it takes the ore names from the world's description and marks them `listed`.

To remove false finds, delete them and the finished list:

```bash
npx wrangler d1 execute citizen-navigator-reports --remote --command "DELETE FROM ore_finds WHERE reporter = '...'; DELETE FROM ore_map"
```

## Missing locations from players

The same service takes in places under `/v1/places`, in `server/places.ts` and the table `places`. `node scripts/test-places.mjs` tests it. A place has the state `waiting`, `live` or `refused`, and only live ones are ever given out.

Approving needs a key, because players have no accounts. The service holds it as the secret `REVIEW_KEY`, and without that secret nobody can approve anything. To set it up on the PC of the map's owner, start the app once, sign in with `npx wrangler login`, and run:

```bash
node scripts/review-key.mjs
```

The script makes a new key, gives it to Cloudflare and leaves it for the app, which encrypts it for the Windows account at its next start and deletes the plain copy. It never prints the key. The list to decide on is then under **Bookmarks → Locations to approve**. Run the script again if the key may have leaked: the old one stops working at once.

- The key stays in the app's main process (`electron/services/reviewKey.ts`), which only sends it to the service's fixed address.
- Names and notes are cut to one line of plain text on the server and shown as text. A copy of the app can send 10 places a day, and no more are taken while 500 are waiting.
- A place measured on a world without rotation data is stored as star coordinates with their time (`frame = 'unturned'`). It can be approved, and is shown, once that world has rotation data.
- Approved places are kept out of `getAllPlaces`, so a name from the game never matches a player's place by mistake.
- The app keeps the approved list on the computer and asks for a new one every six hours.

## Positions that may leave the computer

Only a `/showlocation` or a point picked on the map may go to the service or to other players. Section 5 of the [SDK license](https://github.com/cig-oss/starcitizen-sdk/blob/main/LICENSE) keeps telemetry on the player's own device. While telemetry runs, `useNavStore.player` is an estimate from it, so nothing that is shared may read that. Use `measuredBetween` in `src/store/measuredStore.ts`, which only holds `/showlocation` readings. PvP reports, ore finds and submitted places do. A personal marker can hold an estimate too, so check `fromTelemetry` before sharing the place of one.

Reports and finds saved by 0.3.0 without having been sent have no `from`, and places say `estimated`. They may hold a position from telemetry, so they stay on the computer. Copies of 0.3.0 itself can still send such positions until they are updated.

The app sends `from` with each report and find: `showlocation` or `map`. The service ignores it for now. With it, the service could refuse what older copies send.

## Operations

`server/ops.ts` holds the shape of a plan and checks every file that is opened. It copies only the fields it knows, so nothing else gets into an exported file. `src/store/opsStore.ts` keeps the plans in `localStorage`, and works out the alerts on the player's own computer. No service is involved. `node scripts/test-operations.mjs` tests it.

A live session runs between the players' own PCs. `node scripts/test-live-session.mjs` tests the connection and `node scripts/test-live-app.mjs` tests two copies of the app together, both on this PC only.

- `server/live.ts` holds the messages, checks them on both ends, and reads and writes invite codes. A code is the host's IPv4 address, a port and 10 random bytes.
- `electron/services/liveSession.ts` holds the host and the member. They talk over TLS 1.2 with `ECDHE-PSK-CHACHA20-POLY1305`. The shared key comes from the code's secret through scrypt, so there are no certificates, and each connection has its own keys.
- `electron/services/router.ts` asks the router for a port over UPnP, and only talks to addresses on the home network. It writes each port to `router-ports.json` in the app's data folder before asking, and removes it once the port is closed, so that the next start can close what a crash left open.
- `src/store/liveStore.ts` holds what the window shows. `shareable` decides which positions may leave the PC. It accepts `/showlocation` only.

- **Sectors** are boxes of latitude and longitude. `divide` cuts a world into bands and each band into equal parts, so all have the same area.
- **Routes** are lists of point ids, with the ids of the members who fly them. A plan with routes is written as file format 2, because 0.4.0 would drop the routes without saying so. Plans without routes stay format 1. In a live session a member with 0.4.0 sees the plan without its routes.
- **Drawing a route** happens in `src/map/routeDraw.tsx`. It takes `Shift` and left drag before the camera does, but only for the host or owner of an open plan. Meshes that stand for a place carry it in `userData.pick`, and labels in `data-place`. In empty space a new point goes on the level of the point it was drawn from, because the systems are flat. Close to a world, or seen from the side, it goes at the same distance from the camera.
- **On the map**, points and sectors have ids that start with `pin:op:`. They are found through `registerPersonalLookup`, like personal markers, so routes and the camera work with them.
- **Telemetry** must not go to other players: section 5 of the [Star Citizen Developer Terms](https://github.com/cig-oss/starcitizen-sdk/blob/main/LICENSE) keeps it on the player's device. Keep that in mind for anything that shares positions.

## Expeditions

In the code an expedition that players share is an **adventure**, because `src/nav/expedition.ts` already holds the journal's own objectives. The journal calls those **Goals**.

`src/nav/adventure.ts` holds the shape, the rules and the file format. `src/store/adventureStore.ts` saves, checks positions and gives the map its marks. The screens are `ExpeditionsPanel.tsx` (list and playing), `ExpeditionCreator.tsx` and `ExpeditionItems.tsx` (right-click menu). `node --test scripts/test-expeditions.mjs` tests it.

- **An `Adventure` can be shared, a `Run` can't.** A run says how far this player is, and comes partly from telemetry. It is never exported. `readAdventure` copies only the fields it knows, both on export and on import.
- **Places** come from the map or from `measuredBetween`. `refused` turns down markers that may hold an estimate from telemetry, and the positions of other players.
- **The file** is JSON with a name, an author, a summary and a `pack`: the rest as gzip in base64. That stops spoilers by accident and is not a secret. Sizes are limited while unpacking. Raise `FORMAT` when an older version would read a new file wrongly.
- **It always ends.** Ways lead only to a later stage or an ending. `problems` lists what the creator has to put right.
- **A planet or moon as a whole** is kept as its centre, and distances count from its ground (`isWhole`). That also works on worlds without rotation data. Other places on those worlds can't be checked, so players mark them done by hand.
- **On the map** the marks have ids that start with `pin:exp:`. Hidden destinations are never among them.
- **Storage** is IndexedDB `sc-nav-expeditions`, with photos in rows of their own.
- **The example** is `public/data/expeditions/the-lost-surveyor.expedition.json`. `npm run data:example` writes it. Its photo is a drawing, and its places come from the map data. Nobody has played it in the game yet.

## Route planner

`src/nav/routePlan.ts` works out one route for each preference and joins equal ones. It looks for the cheapest way (Dijkstra) between the quantum markers of the system. Each leg costs seconds, plus fuel, reported danger and people, weighted by the preference (`weightsOf`). Explorer and mining first add the stops that are worth most for the time they take. `src/store/routeStore.ts` holds the settings, watches the followed route for new reports, and learns the jump speed and range of each ship. `useNavStore.chosen` is the route being followed, and `qtPlan` is what is left of it.

`public/data/ships.json` has the stock drive of each ship. Lining up for a jump (12 s), flying by hand (60% of top speed) and refuelling (3 min) are guesses that nobody has timed in the game yet. `node --test scripts/test-routes.mjs` tests all of it.

## Map data

Live `starmap.space` API returned HTTP 500 during setup, so the app ships a converted dump from
[Valalol/Star-Citizen-Navigation `Database.json`](https://github.com/Valalol/Star-Citizen-Navigation)
(same lineage as Project Jericho / starmap.space).

```bash
npm run data:starmap # download the starmap.space data first (not stored in this repository)
npm run data:build   # rebuild public/data/systems/{stanton,pyro,nyx}.json from data/raw
npm run data:ships   # quantum drive figures of every ship, from the Star Citizen Wiki API
npm run data:nyx1    # then add the places on Nyx I, which starmap.space does not have
```

The Nyx I places, position and size come from `game_bodies.json` in [Quantum](https://github.com/Sammmy1036/Quantum), read from the game files of Alpha 5.0. Quantum's MIT License covers its code; it lists this data as the property of Cloud Imperium Games. Nyx I turns once in 2.48 hours, but no source gives its angle at a known time. Until that is measured, the app has no rotation for it, so directions from `/showlocation` to places on its surface are wrong.

The look of Nyx I comes from `public/data/surface/nyx-i.json`: land shapes drawn by hand to within a few degrees, looking at VMXEO's map, and checked against the 1,009 known places. All of them stand on land, and their heights fit the biome they are in. No part of that map is in this repository. Everything starts as water, and later shapes cover earlier ones. Corners are `[longitude, latitude]` in degrees, where longitude is `atan2(y, x)` of body-local kilometres, so 0 is OM-5 and 90 is OM-3. The readout in the app is 90 degrees lower. `src/map/surfaceLayers.ts` paints it, and adds ragged edges and grain that are only decoration. `node --test scripts/test-nyx1-surface.mjs` checks the file.

On a world with more than 300 places (only Nyx I for now), the map shows the quantum travel settlements until it is close enough to tell the smaller places apart. See `thinPlaces` in `src/map/detailRange.ts`.

Body coordinates are community data. Refresh them when a game patch moves something.

## Feature notes

- Transparent Electron overlay — drag the title bar, resize the window; position persists
- Game mode while flying (`Ctrl+Shift+N`): a small flight card with your position, heading, speed, height and distance. Clicks go to the game, and the 3D map stops drawing. Set its corner, size and screen under **Settings → Overlay → Game mode**, or choose **Move and resize card** there to drag it into place on the screen. **Camera → Map heading** sets which way is up on the card: **Lock map north** turns your icon, **Player north** turns the map and compass around you
- **Automatic modes**: the flight card's large readouts follow what you are doing. Flying over a world shows heading, speed and height. In space, landed, driving and quantum travel show fuel, hull or ETA. On foot, in a station or in EVA shows food, water and blood oxygen, which stay on this computer. The fourth readout is the distance whenever a destination is set
- **Space view**: with a destination set and no air or ground close by, the disc shows the sky along the ship's course with the waypoint on it (`src/nav/spaceNav.ts`, `src/components/SpaceView.tsx`). SDK sc-5.0.5 has a compass heading and climb rate near a world, and no pitch, roll or attitude anywhere. Near a world the course is heading plus climb rate, so it is the way the ship travels, not where the nose points. In open space it is the line between two fixes that agree with the distance flown, the line of the last jump, or the quantum target while calibration rises. The view from above returns at an air density of 0.002 kg/m³, or below 3% of the radius (30 km at most). On the way to a place on the ground of the world below, it stays up to the height of the orbital markers, because that place is usually behind the curve of the world. Where the game sends an altitude depends on the world: John's recordings have it 522 km over Crusader, and a screenshot of a tour shows it gone in vacuum over microTech, where John saw the switch at about 32 km. Without it there is no heading either, so the direction comes from the last climb, the line between two fixes or a jump (`wayHeading`). That density is a provisional figure, not yet checked in the game
- **Course held by g-force** (`SpaceCourse.step` in `src/nav/telemetry.ts`): in vacuum the g-force is the whole push on the ship, so what does not change its speed bends its path. Over 100 m/s and away from every world that is added up, and the course goes after 6°. Near a world the reading also holds the ship up against gravity, so there the 45 seconds stay. Checked against one recording near microTech, not yet in deep space
- **Position through a jump** (`Tracker.emerge` in `src/nav/telemetry.ts`): the start plus the distance covered along the line, always ESTIMATED. A jump from an unknown place to anything but a planet, moon or star gives that place. The spreads are provisional figures
- **Jump percentage** (`TripMeter` in `src/nav/jump.ts`): the share of the time, not the distance. It remembers how the ship got up to speed and takes braking to be the same in reverse. That matched the quantum fuel of a real 174 s jump in a 600i, where 99% of the distance was behind the ship 18 s before the end
- **Too close to point at** (`near` in `spaceNav`): when a destination is nearer than the position may be out, the card gives only the greatest possible distance. A marker there would follow rounding and the turning of the world below, not the ship
- **Landmarks** (`src/nav/landmarks.ts`): with no course, or one older than 45 seconds, the waypoint is described by two unhidden worlds, as a share of the way from left to right and an angle above their line. That needs a position but no attitude. Bodies over 0.1° in radius count as visible
- **Drop-outs** (`src/nav/dropOut.ts`): planned only for places without a quantum marker, when leaving a jump early leaves less than half the distance that any marker does. The 50,000 km of slack and 100,000 km of braking are provisional
- **Game.log places** (`src/data/gameCodes.ts`): codes such as `RR_ARC_LEO` or `LOC_RR_S2_L1` to map places. Unknown codes with `Stanton` in them give nothing, as they would otherwise match the star. The log has no coordinates
- **Routes set in the game** (`src/nav/gameRoute.ts`): telemetry names the quantum target only on a jump, and sometimes not even then. Game.log tells of it at once, but mostly as an entity number that differs per server. In order: the code itself, a number learned on an earlier jump, the world with that number (`Planet '…' (entity …)`), the place a route is led round a world to, and the fuel estimate. That estimate is a whole number of millionths for each metre: 22 in two ships and 21 in a third, checked on routes of 16 to 92 Gm. The app keeps what each ship uses after its first named jump. A match must be the only one within 2,000 km
- **Quantum destination**: with a quantum destination set in the game, the flight card names it in open space. During a jump, the destination and percentage sit at the centre of a moving star field. On arrival, the planet, moon or station zooms into the disc before the compass and markers fade in. The frame and telemetry stay visible throughout the jump. The card estimates speed from the distance left
- **Player marker**: the map and flight card mark you with a top-down icon that matches what you are flying, driving or walking. The Gladius, Avenger, Cutlass, Prospector, Constellation and Hercules have their own drawings, and other ships get one by size. Pick a fixed icon, the arrow or a colour under **Settings → Navigation → Player marker**. The icons are original fan art, not taken from game or website models
- **Easy on the graphics card**: the map draws at about 60 frames a second while the view moves and 30 while it rests, whatever the screen's refresh rate, and not at all in game mode
- **Compact card**: on foot at a space station or main city, the flight card folds into a small panel once the location title has faded. The panel settles at the top or bottom of the card's space, whichever is nearer the edge of the screen. It opens when you take control of a ship or vehicle, or leave the area. Turn it off with **Compact at stations** under **Settings → Overlay → Flight card behaviour**
- **Location titles**: in game mode a large title appears in the middle of the screen when you reach a new place, for about five seconds. It waits six seconds first, counted from the end of any jump, because the game names places a little early. Change that with **Title delay**. It takes no clicks. Turn both off under **Settings → Overlay → Arrival titles**, along with the card's transitions
- **Card readouts**: ship model, temperature, air quality, pressure and outside air density on any side of the flight card, set under **Settings → Overlay → Card readouts**. In a sealed ship the game reports cabin air, so readings are marked CABIN, INDOOR or OUTSIDE. The card's map also shows climb and sink rate, in red when the ground is less than eight seconds away. At a space station the globe gives way to a model of that kind of station with its name
- **Ore map**: search for an ore under **Filters → Ore map** and every planet and moon that has it gets a ring coloured by its share of the rocks there, on the map and on the flight card. Under the ore's name is its scanner signature, for one rock (Stileron: 3185) and for each size of cluster (two rocks: 6370). A planet or moon's info panel lists its ores. The ground itself is only coloured where the ore's areas are known. That is Arial and Hurston, for ores that never spawn on acidic ground, which is grey. Its edges are estimated from the surface colours (`scripts/build-ore-zones.mjs`). Zone facts from [Star Compendium](https://star-compendium.com), other data from the [Star Citizen Wiki API](https://api.star-citizen.wiki); refresh it with `npm run data:ores`
- **Send /showlocation**: `Ctrl+Alt+L`, the target button on the map or **Settings → Navigation** types it into the game's chat once (`electron/services/showLocationPrompt.ts`). Never call it from a timer or an event: section 4 of the [SDK license](https://github.com/cig-oss/starcitizen-sdk/blob/main/LICENSE) only allows commands the player starts. The game answers through the clipboard. Without an answer in 2.5 seconds the player is told that the chat may still be open, because the app can't see that. `scripts/test-send-location.mjs` runs the typing against a pretend game
- **Hotkeys in the game**: `globalShortcut` never fires while Star Citizen has the focus, because the game takes its keyboard input in a way that switches registered hotkeys off (`RIDEV_NOHOTKEYS`; seen by several other tools, not documented by the publisher). `electron/services/gameKeys.ts` runs a PowerShell helper that asks Windows (`GetAsyncKeyState`) for the app's own keys, only while the game is in front. No hook, nothing sent to the game. `onePress` drops the second report when both see a press. A window opened by such a press can't take the focus by itself, so `bringForward` lets the helper do it, after an empty mouse move. If the game runs as administrator and the app doesn't, Windows hides the keys, and the player is told. New hotkeys need nothing extra: `bind` in `main.ts` covers both ways. `scripts/test-game-keys.mjs` tests it
- **Mini map zoom** — Enable **Zoom by surface height** in **Settings > Overlay** to follow your position as you descend or climb. Radar height sets the visible ground radius (1.5 km plus four times your height, capped at the globe). Without a radar reading the usual destination and trail framing applies. The card shows the radius beside AGL or MAN. A cyan arrow marks a destination beyond the edge.
- **Manual zoom** — With a player fix in game mode, Ctrl+Alt+Page Up zooms in, Ctrl+Alt+Page Down zooms out, and Ctrl+Alt+Home resets the range to automatic framing. Each step changes magnification by 1.5x. A manual range lasts until reset, a world change or leaving game mode. Edit or clear the shortcuts in **Settings > Hotkeys**.
- **Nav trail**: a line along where you have been this session and a dot for every `/showlocation`, on the map and the card. Set its colour or turn either off under **Settings → Navigation → Nav trail**. Star Citizen must run in borderless or windowed mode
- Realistic Stanton 3D map with procedural body textures, orbits, Aaron Halo hint, starfield
- Stanton 40 bodies and 1,661 POIs, Pyro 40 and 683, Nyx 7 and 1,075, from the Jericho / starmap.space community data and Quantum (Nyx I)
- **Time of day**: local solar time, the sun's direction on the compass, and how long until dark or light on your current heading and speed. The card shades the night side, and surface locations show their local time and next sunrise or sunset. Turn it off under **Settings → Overlay → Daylight**. Method checked against [VerseTime](https://github.com/dydrmr/VerseTime), whose published game data also gives the position of Stanton's light. Times marked `~` (Yela, Adir, Vuur) are less certain, and worlds without rotation data (Nyx, Fuego) show none
- Search → set destination or **+ Leg** for multi-leg routes (reorder / remove)
- **QT marker hints** (amber dashed path): intermediate hops + closest QT for final approach

### Themes, separate pieces and ship setups

- `src/nav/themes.ts` has every theme as plain data, the ship a frame belongs to (`flownShip`) and the panel outlines. Status colours and the destination's cyan are left out on purpose. `scripts/test-themes.mjs` checks the contrast of each theme. Only Drake's colours come from a cockpit picture
- The key of a ship is its game code without paint and reward editions, because these share a cockpit. The code's exact form in telemetry has not been checked in the game, so the display name is the fallback
- `src/nav/dash.ts` places the pieces. Units are screen heights, with x from the middle of the screen, so a layout holds on an ultrawide. The arrangements in `LAYOUTS` are estimates
- `src/store/cockpitStore.ts` follows the ship and tells Electron (`overlay:fit-card`) the shape and whose place to use. The place of the rectangle and circle in each ship is in `settings.json` under `gameCard.ships`, and pieces, styles and themes are in local storage. A gap in telemetry changes nothing, and leaving the seat takes effect after three seconds
- The window covers the box round the pieces, and the whole screen only while they are being arranged

### Help texts

Explanations are tooltips, not lines on the page. Give `PanelSection` or a `Toggle` a `tip`, or wrap any words in `Tip` (`src/components/Tip.tsx`). It adds the i, opens on hover, keyboard focus and click, and can hold a link. Use `hint` only for a state that the player needs at every look. Errors and anything the player has to act on stay on the page. A tip about a live value shows the current value.

An icon button over the map is a `NameButton` (`src/components/NameButton.tsx`), which shows its name on mouse over. Don't give it a `title`, or two show.

For something that can't be undone, use `danger` on the section and ask with `ConfirmOver`, a popup over the panel that it belongs to.

### Windows over the map

`src/store/mapWindows.ts` holds the open windows, with the front one last. Add a window there, give it an icon in `MapSideBar.tsx`, and draw it in a `FloatingPanel` with the same id, which brings moving, resizing, the close button and the saved place. `placeBeside` (`floatingRect.ts`) chooses where a new one opens, so that the titles of the others stay in sight. Which windows are open is not saved.

### Navigating overlapping objects

From the system overview, double-click a cluster over a planet to frame that planet and its moons. Once zoomed in, double-click a moon, station or surface location to focus it directly. Single-click and right-click still act on the object under the pointer.

### Map labels

Stars, planets and belts provide orientation while you explore. Toggle those names with the T button or **Settings → Map → Overview labels**. Hover over a location, moon, jump gate or personal marker to reveal its name. The selected name stays in the upper-left corner even when you pan away or switch to HUD mode.

### Personal markers

- Use the pin on the map toolbar or **Bookmarks → Personal markers → Mark my position**. A new marker captures the position when the editor opens. For a precise recovery point run /showlocation first.
- Right-click a visible moon or planet and choose **Mark this surface point**, or right-click a mapped location and choose **Add marker at** that place. Surface points are fixed to the ground at the moment of the click. The menu shows how much ground one pixel covers, so zoom in before marking if you need a finer position. Globe picks use the smooth mean-radius sphere. Terrain height can differ.
- Choose a symbol and color, name the marker, and add notes such as ship type, shard, cargo or landmarks. Click a marker to edit it. **Save & route** replaces the active route. Use **+ Stop** to keep an existing destination.
- Search, hide, locate or edit markers in **Bookmarks**. Locate stops Follow and flies to the marker. Personal marker arrival is 50 m. Markers are local to this device and grouped by star system. They record locations and cannot follow a moving ship or confirm an object still exists.
- Surface points within 3% of a body's radius above or below sea level rotate with the body. Other points retain fixed global XYZ.
- Optional **Save last known position on death** uses a live telemetry death event and a clipboard or tracked planetary fix no older than 15 seconds. It skips missing, quantum and coarse location data. The recovery marker records the age and source of the position.

### Surface relief

**Surface relief** shades hills, ridges and craters from the installed surface maps, then adds finer ground detail as you zoom in. The map shows where the ground changes, but its colors are only a hint of height, and detail finer than the map is invented. Do not use it to judge terrain clearance. You can come down to 0.5% of a world's radius: 5 km over Hurston, below its clouds. Turn relief off under **Settings → Map → Planet surfaces** to save graphics power.

When you focus a place on the ground, the camera circles it freely and tilts from straight above to side-on. Double-click a planet once for its moons and again to go to the planet itself.

### Survey mode

- `src/map/surveyWatch.tsx` offers the switch while a world fills enough of the view. `SurveyView.tsx` draws the flat map with `src/map/flatMap.ts`, from the same pictures as the globe.
- The flat map is equirectangular, 2:1, with OM-1 at the top. The app shows longitude 0 at OM-3. The painted layers put OM-5 in the middle, so they use the shown longitude plus 90.
- Distances, areas and brushes are worked out on the sphere in `src/nav/survey.ts`, not on the flat picture.
- Edits are kept as brush strokes (path, radius, blend and what they do) and objects (kind, place, size and heading) in IndexedDB, database `sc-nav-survey`. Strokes from the first version are moved there from `localStorage`. A stroke of 40 points takes about 1 KB and an object about 150 bytes.
- Strokes have no resolution. They are drawn twice: into layers of 2048 by 1024 cells for the whole world (about 3 km a cell on a world with a radius of 1,000 km), and by `src/map/surveyDetail.ts` on the graphics card into a square of ground just larger than the view. Nothing of that square is stored. `brushShare` in `src/nav/survey.ts` and the shader there must stay the same sum.
- Suggestions for each world are in `src/data/worldGround.ts`, with how sure they are and why. The sizes and heights there are starting points for painting, not measurements.
- What painted ground looks like is in `src/map/groundMaterials.ts`. It is worked out from the place on the world, with no pictures, so it is sharp at every zoom and the same for everyone. `groundBumps` is written out in full by some shader compilers at every call, so keep the calls few: a dozen of them took most of a minute to compile.
- Each world paints in its own colors, from `src/data/worldTones.ts`. They are averages of ground that looks alike on the VerseGuide surface maps, and were measured from the 2K maps on 2026-12-29. The names of that ground are mostly guesses. On Arial, Ita and Magda they follow screenshots from the game, which show the same patches as the map. There is no map of Vuur: its colors are estimates from screenshots, and its globe is painted in them with made-up shapes. Strokes only store the kind of ground, so a map that was painted before gets the new colors too. A kind without a tone on a world keeps its usual color. `tonesOf` hands them to the shaders as `uTones`. A world with a `water` tone also has its own sea found on the map by that color (`groundSea`), so water painted into the sea leaves no outline. The tone therefore has to be the sea's real hue.
- `uBumps` (**Generated bumps**, off at the start) lets through every slope that the app makes up: the roughness of painted ground, crags on raised ground, and grain finer than the surface map. With it off, light comes from the map's own relief and the heights that were set.
- The map's own relief and the survey are one ground. The relief is guessed from the brightness of the surface picture, on the graphics card only. `surveyClimb` gives the slope of the heights that were set, the slope of the relief is added to it, and `surveyBend` and `surveyLit` shade the sum. A stroke with `wear` takes the relief away (1) or brings it back (-1). What is gone is kept in `worn` of `SurveyRaster` and in the second channel of the height textures, and there the picture is blurred too, as it has light and shadow of its own in it.
- A stroke with `form` is a landform: dabs that melt into one shape without a flat top or a crease (`formDab`, `formHeight`, `gullies`). The shaders in `surveyDetail.ts` have the same sums. Its ends taper, so it is painted again when the brush is lifted. Strokes from before this keep the old shape.
- `Blend` fades colors into each other. The painted layers hold the mixed colors (`rgba`) and, apart from that, the one kind of ground there is most of (`kinds`), which says what the ground is made of. `paintEdge` in `src/nav/survey.ts` splits the blend between the fade and a rough edge (`rough` on the stroke, 0.45 without it). Water keeps a shore and does not fade. `ragged` makes the edge rough, and the shader in `surveyDetail.ts` must stay the same sum. The `shift` layer has softer edges. It says how much water is near, which is where beaches and shallows come from.
- Paint can follow terrain. The stroke then keeps `land`, the change in height at each of its points at the time of painting, and `settleOf` in `groundMaterials.ts` says how each kind of ground settles. Only the player's own terrain counts, as the real heights are not known. Strokes without `land` look as they did, and copies of the app from before it ignore it.
- Shared maps, and a player's own painting when it is large, are painted in `src/nav/surveyRaster.worker.ts`, as the largest allowed one takes up to 45 seconds. A single stroke can take many seconds, so `paintAll` pauses between points and not between strokes. While a player's own painting is drawn, the old layer stays up and can be painted on. `settle` in `surveyStore.ts` swaps in the new one once the brush is lifted, and adds what was painted since. Steps that can be taken back quickly are limited by the cells they hold, not only by their number.
- The atlas export draws painted ground with the shaders of the app, in its worker. So `surveyGlsl.ts`, `surveyLook.ts` and `groundMaterials.ts` must not import anything that needs the page. Without a graphics card it falls back to plain colors.
- A painted biome can vary in color (`vary` on the stroke). `wobble` in `src/nav/survey.ts` works out the patches from the place on the ground alone, so everyone sees the same. The shader in `surveyDetail.ts` must stay the same sum. The shift in hue and brightness is kept beside the paint, not in it, so that the shaders can add it after the light and dark of the ground.
- On an integrated Radeon 890M, drawing 5,000 strokes of 40 points into that square takes about 0.2 seconds, spread over several frames. It is only done when the view leaves the square, or a stroke is taken back.
- The pictures of objects are drawn by `src/data/surveyObjects.ts`. They are our own, not game art.

#### Shared maps

- What a player sends in is a layer, and never changes. A version of a world's map is a list of layers in the order they are drawn. Approving, taking off a layer and going back to an older version each add a new version, so nothing is lost. `server/maps.ts` has the service and `src/store/sharedMaps.ts` the app's side.
- Approving uses the same key as submitted locations. The owner finds the list under **Look → Shared map** in survey mode, and has to look at a map before approving it.
- Layers are packed by `src/nav/surveyPack.ts`. Everything that comes in is checked there: its size once unpacked, each stroke and object, and how much work it is to draw.
- A map says which tools it needs (`needs`, up to `FORMAT` in `surveyPack.ts`). Raise `FORMAT` with every new tool or biome, and with anything that older copies would draw differently, like paint that follows the terrain (3) or landforms (4). 5 is for trash, strip mined ground, polluted coasts and a chosen edge roughness, and 6 for rock slabs and rock spires. An app that finds a higher number shows what it can, tells the player to update, and does not let the owner approve the map. Copies from before `needs` leave out shaped terrain strokes, which are sent without a `kind`, and show varied colors as plain ones.
- One layer holds up to 300,000 letters (`DATA_MAX` in `server/maps.ts`), about 1,700 short strokes of 40 points in the test, because the free plan gives a request 10 ms of computing. A larger map is sent in parts. When the service has a lower limit than the app, it answers 413 with its limit, and the app cuts the map to fit. A copy of the app can send 10 a day, at most 40 wait for approval, and all layers together stop at 300 MB, because the free plan's database holds 500 MB.
- The new tables are in `schema.sql`. Create them before deploying the service: `npx wrangler d1 execute citizen-navigator-reports --remote --file schema.sql`.
- To try it without touching the live service, copy `server/` elsewhere, put a made-up `REVIEW_KEY` in `.dev.vars` there, run `npx wrangler dev --local`, and start the app with `VITE_REPORT_URL` set to its address.

Run **node --test scripts/test-shared-maps.mjs** for the tests.
- Terrain edits are metres above or below the ground as mapped. They only change the shading, which exaggerates slopes. The globe stays a smooth sphere.
- PvP reports and ore shading are not drawn on the flat map.

### Weather

- **Live conditions** show the temperature, pressure and breathable air that the game reports where you are. They appear in the telemetry panel and HUD, and on the map label and details of the planet or moon you are on or near. They stay on your computer. Cabin and indoor air is recognised and not shown as a world's weather.
- **Clouds** are placeholder skies for every planet and moon, not live weather. The game does not share cloud cover, rain, wind or storms with other programs, so the clouds stay illustrative on the world you are visiting too. Up close they are 3D (**Volumetric clouds**), and their quality drops by itself when the map runs slowly. Turn either off under **Settings → Map → Planet surfaces**.
- **Mark weather here** in the right-click menu or telemetry panel records rain, a storm, snow, a sandstorm or fog that you saw. The marker shows its age and fades after the time you choose. Faded markers stay in **Bookmarks** until you remove them or choose **Seen again**.

Run **node scripts/test-markers.mjs** for offline marker tests.

## Position and telemetry notes

1. In Star Citizen, open **Options → Comms, FOIP, VR & Head Tracking**. Choose **Local Only** for Local Services Access and enable **Game Telemetry**. Leave Game Telemetry Actions off.
2. Launch the desktop overlay with **launch.bat**. Open **Settings → Telemetry → Game telemetry**, enter the **Game Telemetry Passphrase**, and select **Connect**. Once a connection works, the passphrase is saved on this computer, encrypted for your Windows account, and the overlay reconnects by itself at launch. If it changes, enter the new one. **Forget passphrase** deletes the saved copy.
3. Use **Live navigation fields** to check frame sequence, location IDs and flight instruments. Enable **Follow player** to focus the detected body. Optional automatic system switching clears the old route. **Sync game route** follows a mapped quantum destination when there are no explicit waypoint legs.
4. Run /showlocation for coordinates after spawning, while aligning for quantum travel and after arrival. `Ctrl+Alt+L` types it for you. Disconnecting restores your previous camera refresh settings.

The app reads TelemetryStream on 127.0.0.1 port 2942. The wire fields follow [SDK sc-5.0.4](https://github.com/cig-oss/starcitizen-sdk/tree/sc-5.0.4/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1). No separate SDK installation is needed. See [RSI setup](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/).

**FIXED** indicates a fresh coordinate. **TRACKING** and **ESTIMATED** use pilot speed, climb and heading in the rotating body frame. Strafing and drift introduce error. The translucent sphere and card ring show a heuristic for drift based on speed, turning, time and vertical discrepancies. They are uncalibrated. Moving estimates expire after 120 seconds or 50 km, on telemetry gaps, or on incompatible movement. Confirmed surface parking can retain the rotating coordinate until takeoff. Walking, EVA and free flight in space have no continuous XYZ source.

The flight card shows GPS confidence and elapsed time since the last measured fix. An estimate does not reset this clock. On telemetry loss the last known surface position stays attached to the rotating body without extrapolating the last velocity. Last-known markers expire after 90 seconds from the last position update. Quantum and approximate markers clear on disconnection.

During coupled flight the tracker compares successive clipboard fixes against its predictions after at least 500 metres of travel. It keeps a session-only error rate and the most recent correction in memory. Large misses raise the uncertainty that is shown. Manual coordinates, changes of world and discontinuities do not train this estimate. No flight recording is required.

### Navigation testing

Use **Settings → Telemetry → Recordings & history → Flight recorder** to start a local recording before obtaining a fresh fix. For validation, fly with several measured fixes at short intervals. Stop and replay to compare predictions with alternate withheld measurements. Check the unavailable count alongside mean, 95th percentile and maximum errors in metres. Replay doesn't change live navigation. Exports contain locations, coordinates, timestamps, ship and instruments. Keep them private. Recording stops on disconnect, map change or 36,000 frames. To replay a saved flight from the project folder, run:

    node scripts/replay-flight.mjs flight.json [grid.json]

### Saved flights

`src/nav/flight.ts` has the one format for saved flights. Landing approaches use it, and the discovery journal, flight replay and ship profiles are meant to.

- **Measured and estimated are separate lists.** `fixes` holds positions from /showlocation (or typed in), each once and at its own time. `samples` holds telemetry, with the app's own position under `est` and how far out it may be (`drift`). An estimate has no place in `fixes`, so it can't be shown as measured by mistake.
- **Telemetry stays on the PC.** Section 5 of the [SDK license](https://github.com/cig-oss/starcitizen-sdk/blob/main/LICENSE) forbids pooling it across players. Everything in `samples` and `events` is telemetry. Anything for other players starts from `measuredOnly(flight)`, which holds only the /showlocation positions.
- **Positions** (`Spot`) are in km with a `frame`, as for submitted places: `ground` turns with its world, `space` does not, and `unturned` is near a world whose rotation is unknown. `spotGlobal(spot, at)` gives star metres.
- **Reading a route:** `routeOf(flight)` joins fixes and estimates in order of time and bends each stretch of estimates to end at the next fix. `routeAt(flight, route, t)` gives a position, says whether it is a `fix` or an `estimate`, and gives null in a hole. `sampleAt(flight, t)` gives the instruments.
- **Events:** ship, place, takeoff, landing, jump start and end, and gaps in the telemetry.
- **Live:** `src/store/flightLog.ts` always writes the flight in progress to memory: a sample every quarter second low down or while speed or heading change, every second otherwise, and every ten seconds when parked or out of the ship. A flight ends on death or another reset, on a change of star system (`after` then names the flight before) or after five minutes of silence. `onFlightEnd` is called with it. Nothing is stored until `keepFlight()`, which writes to IndexedDB, database `sc-nav-flights` (`src/store/flightDb.ts`).
- `labFlight()` in `src/nav/flightLab.ts` turns a Flight Lab recording into a saved flight. The recording itself stays as it was, because it keeps whole frames for testing the tracker.
- **Force feedback** (`src/nav/feedbackTest.ts`) is recorded at full rate in its own test, because saved flights keep too few samples. The [SDK guide](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/) lists it as "Not filled yet". Its values have no sign. Don't show a pitch or roll from it unless a real flight proves that it works.
- Raise `FLIGHT_VERSION` only for a change that older copies would read wrongly. New optional fields don't need it.

Run **node --test scripts/test-saved-flights.mjs** for the tests.

### Landing approaches

- `src/nav/approach.ts` has the format, straight approaches, and `approachFromFlight`, which turns the last landing of a saved flight into gates. `src/nav/approachGuide.ts` follows a ship down one. `src/store/approachStore.ts` keeps them in `localStorage` (`sc-nav-approaches-v1`).
- Gates are metres east, north and up from the touchdown, along the curve of the ground. In open space they are on the axes of the map, and there is no compass heading.
- `own` holds everything from telemetry: altitude at the touchdown, speeds, clearance and ship. `shareable` drops it, along with every estimated gate. Keep it that way: see [sharing approaches](COMMUNITY_APPROACHES.md), which is built but not live yet.
- Saving a landing needs one /showlocation while parked. The way in is bent to end there, which takes out most of the drift near the pad.
- Height comes from the game's altitude when the landing was recorded, which does not drift. For a point clicked on the globe the height of the ground is unknown, so the radar height is used.
- The gates on the card are drawn with the horizon level and the ship's heading in the middle. Telemetry has no pitch or roll, so it is not the view from the cockpit.
- Clearance is the lowest radar height measured along that stretch on the player's own recorded landing. Readings below 40 m over the pad only count where the ground is higher than the pad, because every landing ends near the ground. Straight approaches always say that the terrain is unknown.
- **To my position** uses the last /showlocation while the ship has hardly moved since, so the spot counts as measured. A place from telemetry has `siteFrom: 'estimate'`: it can't be shared, and `fromTelemetry` keeps it out of reports.
- The slow-down cue, danger warnings and the offer of a safer route use small boxes (`CardSlot.tsx`) while an approach is on the card, so that they never cover its advice. The card also stays open at stations then.
- Provisional, not checked in the game: how wide the needles are (5% of the distance left to the side, 3% in height), the speeds of a straight approach, when to go around, and that 10 seconds without climbing 10 m ends a missed approach.

Run **node --test scripts/test-approaches.mjs** for the tests.

### Ship handling

`src/nav/shipProfile.ts` learns from live telemetry how each ship flies, and `src/store/shipStore.ts` keeps it in `localStorage` under `sc-nav-ships-v1`. Profiles are telemetry, so they must never be sent to other players or to the service (section 5 of the SDK license).

- **What the game gives:** ship name and class, speed, climb rate, altitude, height above ground, air density, hydrogen and quantum fuel as a share of a full tank, G, boost on or off, master mode, hull health and a warning lamp for the thrusters.
- **What it does not give** (SDK sc-5.0.5): thrust, mass, cargo, tank size, pitch or roll, direction of travel, damage to single thrusters. So a dive on the nose and a drop on the belly look the same, and a full hold only shows as runs that disagree.
- **Rates:** a run of steady braking or speeding up is split into speed bands. Each band keeps its last 12 rates, apart for space, thin air, thick air, boost, and straight up or down on each world. Runs with damage, hits, jumps or a change of master mode are left out.
- **Estimate:** `wayFor` adds up the bands from the speed down to zero with the upper quarter of the rates, because gentle braking is the pilot's choice. `most` uses the lower quarter, or a margin of 10, 25 or 50% if that is more. It gives null for fewer than two runs, or when less than 70% of the way was ever seen. The limits, margins and air bounds are guesses until checked in the game.
- **Cue on the flight card:** `brakeCue` needs a position that is known well enough, and a distance that really shrinks. It shows a range and the confidence, never a single exact figure.

Run **node --test scripts/test-ship-profiles.mjs** for the tests. They use simulated flights.

### Discovery journal

The journal records what the player did, from telemetry frames and `/showlocation` fixes. `src/nav/journal.ts` turns those into worlds, places, legs and totals, `src/store/journalStore.ts` saves them, and `src/components/Journal.tsx` shows them.

- **It never leaves the PC.** The game's terms keep telemetry on the player's device, so nothing here is sent or pooled. A place that is not on the map can be submitted, but only with a `/showlocation` position. The telemetry name is not filled in either: the player types it.
- Recording is on at first. Keeping whole flights for replay is a second switch, off at first. Those flights carry `auto: true`, and only the newest 20 are kept. Flights saved by hand are never removed.
- A start picked on the map, log positions, jumps, and approximate or last known positions are not recorded.
- Many places share a name. If a name fits several places and the world does not settle it, the place is left out. It is never called a discovery.
- Explored ground is a grid of 512 × 256 cells, one bit each, for every world (`src/nav/ground.ts`). Row 0 is the south pole, as on a three.js sphere. Worlds without rotation data (the Nyx worlds and Fuego) and worlds with a radius above 3000 km have no explored ground.
- The fog is painted in the ground's own shader (`fog` of `ReliefBall`), after light, relief and haze. A shell above the globe would let hills through and would be over the camera close to the ground. Ore zones are cut away under it, and clouds are not drawn.
- With the fog on, `useShown` (`src/map/known.ts`) leaves out places that the player has not discovered, on the map and in the details of a world. Places in space that the game's own map shows always stay. `src/nav/charted.ts` decides which those are. That is a judgement from the map data, so correct it there. The journal's `marks` hold what the player marked by hand, and what they visited with automatic discovery off. Search still finds them. Survey mode leaves out the same places, but shows its world without fog.
- Community ground in the fog comes from the shared survey maps, never from other players' journals.
- The data is in IndexedDB `sc-nav-journal`, which belongs to the origin. A development run and the installed app therefore have separate journals.

### Notes and mission notes

`src/components/NotesPanel.tsx` shows both kinds under **Journal → Notes**. Place notes and the groups are in `src/store/notesStore.ts`, mission notes in `src/store/missionNoteStore.ts`, and the rules without any state in `src/nav/missionNotes.ts`.

- **They never leave the PC.** Mission notes come partly from telemetry, so they may not be sent, shared or put in a file for others.
- **Two sources, neither complete.** `Game.log` (`electron/services/missionLog.ts`) names accepted missions, the objectives the game shows a notice for, finished objectives, and how a mission ended. Telemetry names only the tracked mission, its top objective and how many there are, but it follows the counts. They are matched by title, because the two contract ids in the log are not known to be the one in telemetry.
- An open note is found by the id of the accepted mission, then by contract, then by title. A completed note is never used again.
- The game's count can only raise the player's, and each count is applied once. A mission starts at 0 again when it is picked up again, and the player counts what they gathered while the game counts what was handed in.
- No tracked mission does not mean that it was dropped. Only the log's `EndMission` says so.
- The game announces open missions again after every `<Join PU>`, so the list is emptied there.
- A group that no longer exists counts as none, so deleting a group needs no change to its notes.

Run **node --test scripts/test-mission-notes.mjs** for the tests.

### Caves and interiors

`src/nav/cave.ts` is the model without any state: points, links, the solver, breadcrumbs, the way back, the diagram and the file format. `src/store/caveStore.ts` holds the maps, undo and the shortcuts, `src/store/caveDb.ts` keeps them in IndexedDB `sc-nav-caves`, and `src/components/CaveView.tsx`, `CavePanel.tsx` and `CaveWay.tsx` are the workspace.

- **Only `/showlocation` (`measuredBetween`) or the map's own data confirms a point.** Telemetry must not get in, because cave maps can be saved to files that players share. The way in is `toFix` and `confirmPlace`.
- A point is *measured* only when a chain of links with a distance and a direction leads to it from the first point or a confirmed one. A straight shaft needs no direction. Everything else is *sketched*, also when it is drawn neatly.
- Where measured ways round do not meet, the error is spread by least squares and also reported. The error shown for a measured point is a rule of thumb, 10% of the distance from the nearest start, and not a measurement.
- Map axes are x to the right, y to the top and z up, in metres. `north` is the direction of north on the map, known with a compass or from two confirmed points.
- Files leave out `here`, the point the player is at, and any picture the player did not choose. `parseFile` checks everything, since files come from strangers.

Run **node --test scripts/test-caves.mjs** for the tests.

### Field guide

`src/nav/guide.ts` has the entries, chapters, search and checks, `src/store/guideStore.ts` saves them, `src/components/FieldGuide.tsx` shows them, and `src/map/GuidePins.tsx` draws them on the map.

- **It never leaves the PC.** A position or an air reading in an entry can come from telemetry. Its marker then has a `source` that `fromTelemetry` knows, which keeps it out of reports and operations. Keep that when changing `markOf`.
- An entry belongs to one world, or to open space. Its `sightings` are the history, oldest first, and the first one is the discovery. Each has its own date, build, position and conditions.
- `spot.by` says where a position came from. `here()` gives none when the app would have to guess.
- The game build comes from `FileVersion` in Game.log. `standing` compares only the first two numbers, so a small update does not ask the player to check everything again.
- The data is in IndexedDB `sc-nav-guide`: entries, pictures up to 3840 px and small ones of 480 px, all JPEG. An entry and its pictures are written together, so neither is ever without the other.
- An entry that is being written is only in memory. It outlives the panel but not the app.
- A backup (`src/nav/guideFile.ts`) is JSON line by line, because one string can't hold a guide with many pictures.

Run **node --test scripts/test-field-guide.mjs** for the tests.

### Passenger flights

`src/nav/passengers.ts` has the rules of a flight, the ranks and the letters. `src/nav/passengerFlights.ts` makes up the flights from the map. `src/store/passengerStore.ts` runs them from telemetry and saves the career in `localStorage` under `sc-nav-passengers-v1`. `src/components/Passengers.tsx` shows them, and `src/map/passengerTraffic.tsx` draws the traffic glow.

- **It never leaves the PC.** Scores, ranks and flights come from telemetry (section 5 of the SDK license). Nothing here may be sent, shared or put in an exported file. Passengers are virtual, and no UEC can be paid or taken.
- **Balance and tracked contract** come as `wallet` beside the frame, never inside `Frame`. Recordings, the journal and saved flights are made from frames, so they can't contain them. Keep it that way.
- **Boards** depend only on the port and the half hour, so the map and the list agree. The ship and the rank then set the number of passengers. A flight to the player's own destination is added if there is none. Places hidden by the fog are left out before the flights are chosen, so a new pilot has a full list too.
- **Jump gates:** only one system's map is on screen. `loadOthers` loads the others beside it, and `inSystem(id, look)` swaps one in while `look` runs, so positions, obstacles and hostile places are worked out as usual. Anything cached from the map must be kept by `getDataVersion()`. `GATE_RANK` in `src/nav/passengers.ts` is the rank these flights need, and `GATE_PAY`, `GATE_S` and `TUNNEL_S` in `src/nav/passengerFlights.ts` set the pay and the time. `gateFor` and `stretchIn` tell where a flight goes next in the system the player is in.
- **Hostile territory** (`src/nav/hostile.ts`): `getPorts` and `safeTours` leave out every place that may shoot, or that is within `HOSTILE_M` of one, even if the player is on the way there. It goes by the kind of place and by a list, because the map data rarely says who is hostile. Add a place to `LISTED` when a player gets shot at there. `TOURS` keeps the sights and tours that are left out, with their recorded lines, so taking a place off the list brings them back.
- **Room** comes from `public/data/cabins.json` (`npm run data:cabins`), one number for each ship. John wants real seats: jump seats, troop bays and lounges, but never the crew's seats, beds or the floor of the hold. Seats in different rooms are never added up, because the same people use them: the largest room counts. The numbers are written by hand in `scripts/build-cabins.mjs`, counted ones in `SEATS` and guesses in `ESTIMATES`. Small ships with a cabin to walk into take one passenger (`SMALL`), so that a new pilot can start. The script also writes the ship list in the README's FAQ, with a star at every estimate. The high g limit goes by the ship's size class, not by its seats.
- **Tours** (`src/nav/tours.ts`): round trips past `sights`, for ships with `touring` in `cabins.json`. That is every ship with seats that the Star Citizen Wiki files under the career Exploration, where the luxury ships are too, without the starter ships. The ship last flown decides, so the tab stays while the player walks around. A sight is always a place id from the map data, never a position of its own. Its description needs a source: notes on starmap.space, the Wiki's Sightseeing and Travel Guide, or a player who was there. Don't take any from the Star Citizen Location Finder, whose terms forbid it. A tour ends where it began, so being at the port only counts once `nextSight` is -1. `useShown` hides undiscovered sights until the tour is taken. Ours to choose: `SIGHT_M`, `LOOK_S`, `skipCost`, the points, and the time for each sight. `test-passengers.mjs` checks that every sight exists.
- **What tours pay:** `tourPay` times `pointsFor`. John wants them to be worth a lot more than standard flights, and the factor is ours. `standard` keeps the points without it, and a failure is measured by that.
- **How long to stay:** `stayS` is `LOOK_S`, or longer while a line about the sight plays. `sightLine` in `attendantVoice.ts` gives the seconds left, and `step` keeps them in `needS`, so time away from the sight does not count even if the line plays on. With the voice off or no recording it is `LOOK_S`.
- **A world as a sight:** Pyro V has no ground and no single spot, so `worldsAround` counts it while the game names it as the world around the ship and the air is thicker than `CLOUD`, a guess, or while the radar height is below `LOW_M`. Crusader (for the stormwals), Nyx I and Fuego work the same way, the last two because their rotation is unknown. It asks for a speed only.
- **Recordings about sights:** John's scripts name no side, so the files are `sight-look.<name>.mp3` and `pickLine` takes one for the sight before the general `sight-port` or `sight-starboard`. `SCRIPTS` in `test-passengers.mjs` lists the names. Don't rename a sight or a tour so that a name fits no sight or two of them.
- **No clock on tours:** finding a landmark can take any time, so `etaS` of a tour only says about how long it takes at least. It costs no points and earns none. Instead `wayTo` gives the distance, the turn and the drift to the next sight, and `lookAtWay` asks for a `/showlocation` when the position is worse than `findable`, at most every two minutes. `holdWaypoints` keeps a sight on the route until it is seen, as a fix within 1.5 km would otherwise take it off.
- **Not before it is reached:** `approaching` compares the distance to each sight once a second, and `step` holds a sight open while that still shrinks. So a long approach does not use up the time.
- **Corrected places:** `CORRECTED` in `scripts/build-system-dumps.mjs` moves a place the sources have wrong. The Canyon River was measured with `/showlocation`. A reading holds system coordinates, and the ground of microTech moves 400 m a second, so it is worth nothing without its time. `course` holds the points along the river.
- **Rivers:** the map has one point for most of them. `wide` lets one count that far from it in `sightsAt`, but only for a ship that is low and slow, so the line about it does not play on the way there. Such a river asks for no side. `told` is the side its recording speaks of. With a few more points of its course, `to` would be better. Take those from the map or from `/showlocation`, never from telemetry.
- **In turn:** `step` only counts the sight that `nextSight` gives, and starts once the ship is down to `DOWN_TO` times its height. A later sight on the way, or the next one from high up, is left alone.
- **Fly-pasts:** `pass` on a sight is the height above ground, speed and side it asks for. `judge` in `passengers.ts` keeps the best `PASS_BEST_S` seconds of each part, and `partScore` leaves out what was measured for under 5 seconds. A map point can lie in a mountain or at one end of a river, so once a ship was within `SIGHT_M` it stays at the sight up to `STAY_M`, and after the sight is seen its result can still rise until the ship leaves. A sight with a `to` is a line between two map points. Within `SIDE_WRONG` degrees of the nose or the tail it is never on the wrong side. John measured The First River in the game: it leaves the map point at 284°, the line to the lake at 279.5°, and the ground there keeps a ship above 350 m for the first kilometer. A test flies that. Height is the game's `radar` and speed its own reading, so neither drifts. The game gives no position, so the side comes from `bearingsOf`: the tracker's position, its drift and the game's heading. It is null when the drift is over a fifth of the distance to the sight, which is always so after a quantum jump until the next `/showlocation`. Don't ask for a height where there is no ground, or for a side in space, where the heading is always 0. All targets, `PASS_MOST` and the tolerances are ours and not tried in the game.
- **Take-off and landing** follow the game's `landed`. A docked ship is never landed, so there the flight ends when the pilot leaves the seat at the destination while the ship stands still. A bounce within 20 seconds costs nothing.
- **Life support** is a flag that the game leaves out when it is off. It only counts in flight, and only once it was seen on in that flight. If the pilot leaves the seat, the last reading stands.
- **Death in flight** counts as losing the ship, because the game does not say whether the ship survived. So does death at the controls before take-off. Below `AWAY_M` flown since take-off a loss is free: a ship can hit something invisible a few meters up. The distance is the speed over time, so it needs no position and works anywhere. The letter waits for the respawn event, or for 20 seconds alive.
- **Expected time** (`expectedS`): time to leave and to land by kind of port (`LEAVE_S`, `LAND_S`, scaled with the ship's speed), plus the jump from `jumpS` in `routePlan.ts`, a second one if a world is in the way, and fuel stops. `timeScore` turns early or late into points: late ones come off during the flight, early ones are added on landing. The clock adds up the time between frames, so it waits while telemetry is away. Flights saved by an older version have no `etaS` and no clock.
- **Changing ships** (`lookAtSeat` in the store): the seat has to be another `shipClass` for 2 seconds. The trip remembers where its ship was last seen standing (`spot`), as an offset from the world on open ground, because worlds turn. Once the player has flown another ship (`left`), where they are says nothing about the passengers.
- **Our own guesses**, to adjust after flying them: the expected time and its points, rank thresholds and passenger limits (`RANKS`), what a failure costs (`FAILURE_COST`), points per flight, boarding times, the cost of missing life support, and the estimated ships in `scripts/build-cabins.mjs`.
- **Over the game:** `GameWindow` opens a window with `window.open` and draws into it with a React portal, so it shares the stores. `electron/services/passengerWindows.ts` gives it size and place. With separate pieces the bar is a visible block. The rectangle and the ring draw the sign and the button themselves (`CardPassengers.tsx`), and the bar is a clear pane over whatever has `data-pax` (`HotSpots`), because the card lets every click through. The rectangle gets a column on its left for them (`+pax` in `cardLayout`). The bar never takes the keyboard. It takes the mouse only on the ground, and only from a pointer that moves over it (`hover` in `cardPlacement.ts`), because the game hides the pointer without moving it away. The list takes the focus, which also frees the pointer. The classes of the page apply in these windows too, so don't give their `body` a class that is used elsewhere.
- **Seatbelt sign:** `BeltSign.tsx` is our own drawing.
- **Flight attendant:** `src/nav/attendant.ts` decides from the frames when to speak, and `attendantVoice.ts` plays the lines one after the other. The recordings are in `src/sounds/crew`, one folder for each attendant. Its README has the file names, how to add an attendant, and the license. An interdiction is a jump that ends with over a tenth of it left, so stopping it by hand counts too. Near a quantum marker it never is one. Hops too short for the line are not announced. People get off only once `disembark` starts (`doorsShut`), so a line before it does not eat their time. Our own guesses: a landing that averages over 12 m/s in its last half second is hard (`HARD_MS`; 8 at the peak was too strict in the game), and small talk comes on 6 of 10 flights.
- **Sounds:** both files in `src/sounds` itself are CC0 from Freesound, and the number in a name is the sound's number there. `785375` plays for the seatbelt sign and `245851` when everyone is aboard. If the first can't be played, the app makes its own chime. Only add sounds we may share, and credit them in the README.

Run **node --test scripts/test-passengers.mjs** for the tests.

### Flight replay

`src/replay/` plays saved flights. It stores nothing: flights come from `flightDb.ts` (kept by the journal or by hand), `currentFlight()` or a file. Open one from anywhere with `openReplay(flight, 'recap')`.

- **Everything follows from the flight and a time.** `poseAt(track, t)` (`track.ts`), `shotOf` (`cameras.ts`) and `filmAt` (`recap.ts`) never use the frame before, so scrubbing, slow motion and movies show the same. Keep it that way.
- **Measured and estimated stay apart.** `Pose.certainty` is `measured` only within 0.7 s of a fix. Everything else is `tracking`, `estimated`, `quantum` or `unknown`, with colours and names in `SURE` (`picture.ts`). The path is always dashed, fixes are solid diamonds, and the label is part of the picture, so it is in movies too.
- **A pause is not an unknown position.** `Track.pauses` holds the times when nothing was recorded. They come from the recorder's `gap` events, or from silences between readings when there is none. They are hatched on the timeline and graphs (`Bands`), and nothing else is. A span of kind `unknown` can also mean that the instruments ran without a position.
- **Pitch and bank are made up** from the climb rate and the turn rate, because the game sends neither.
- **One unit is a kilometre and the ship is at the middle** (`ReplayScene.tsx`), unlike the map. World rotation uses the recorded time, never `Date.now()`.
- **The ground** under the ship comes from the radar. The whole ball of the world is stretched a little so that its flat triangles pass there (`groundOf`, `facets.ts`). It follows the vertices of `THREE.SphereGeometry` at the size `ReliefBall` uses up close, so change both together.
- **Titles and readouts** are drawn on a canvas (`picture.ts`), so a movie shows what the player saw. The title timing copies `src/styles/title.css`.
- **Movies** are made picture by picture with WebCodecs (`exportFilm.ts`) and written by `webm.ts`, so no picture is dropped on a slow computer. A movie shows telemetry, so it is only ever saved as a file. Never upload one from the app.
- A flight from another system switches the map there. The system and route from before come back on closing.
- `demo.ts` makes the demonstration flight. It is labelled as made up wherever its name shows.

Run **node --test scripts/test-replay.mjs** for the tests.

### Photo planner

`src/nav/photo.ts` works out the light and the sky (no React, tested). `src/photo/` has the view, the globe, the drawing of the sky and the saved plans. Open it with `planHere(place, surface)` or `openPlan(plan)`.

- **One turn is all there is.** Worlds keep their places on our maps and only turn. So everything seen from one spot repeats after one turn, and `again()` gives the next time. If the map data ever gets orbits, `alignments()` and `again()` must change.
- Sunrise and sunset use the same horizon as `sunAt()`, so they agree with the info panel. Golden hour is the sun from -4° to 6° above the visible horizon, and blue hour from -6° to -4°.
- `turning(body)` returns null without a known rotation. `timed: false` means the pace is known but not the angle (Nyx I): then show lengths and local time, never a clock time.
- `gapsOf()` lists what is missing for a world. Add to it when a prediction gains a new assumption.
- No terrain heights exist, so the horizon is level. The player gives the subject's height.
- Suggested places and names go through `useShown()`, so explorer mode does not give away undiscovered ones.
- Plans are in local storage (`sc-nav-photo-plans-v1`) and are never sent.

Run **node --test scripts/test-photo.mjs** for the tests.

### Experimental decoupled flight

Load a regional elevation grid in the recorder panel before taking a fresh fix. Only load calibrated data for your current build. The overlay checks the system and world ID. It cannot verify the build, accuracy or altitude datum. Grids are held in memory until unloaded or the application closes. No measured terrain grid ships with the app. Visual relief is unsuitable.

JSON format example showing field order only:

    {"system":"stanton","body":"yela","build":"example","north":0.01,"west":-0.01,"stepDeg":0.01,"width":2,"height":2,"metres":[100,105,102,null]}

Use the body's internal map ID, degrees in the coordinate system used by latLonOf, and terrain elevation above game sea level in metres. The northwest sample is first, then east along each row, stepping south between rows. Missing heights are null. Use finely spaced samples with coverage around the entire flight. Files must be under 32 MB.

The matcher tests 72 constant courses from a measured anchor for up to 15 seconds. It compares sea-level altitude minus radar height against each simulated path. It needs at least 200 m of travel, 12 samples and 25 m of terrain variation. Flat, missing and competing profiles can leave the course unknown. The amber vector is estimated ground travel, independent of ship heading. Turns, buildings and coarse terrain can give incorrect results. Always verify against held-out measurements.

**QUANTUM** interpolates a plausible straight leg from an anchored start to a known target. Curved paths and arrival offsets can differ. The game supplies the remaining distance and ETA independently. **APPROXIMATE** uses location names, with a map marker only for matched sites. **LOST** means there is insufficient position data. Only confirmed or manual fixes advance waypoints.

The terrain warning projects the current descent over eight seconds. QT range uses measured travel and fuel loss on a long jump. Possible fuel stops are limited to four mapped Stanton ports with a 10% reserve on each leg. Confirm access and services in game. The overlay keeps up to 100 clipboard fixes locally during telemetry sessions. Clear them under **Local fixes**. Historical fixes never seed a live session.

Run **node scripts/test-telemetry.mjs** for offline tests and **npm run build** for the production build.
