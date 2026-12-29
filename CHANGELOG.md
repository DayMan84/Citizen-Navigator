# Changes

## Not released yet

- **Operations:** plan a group operation with roles, survey sectors, rally points, hazards and an area, and hand it out as a file.
- **Landing approaches:** make or record an approach to a landing place, and follow its gates, glide slope and go-around on the flight card. Flights can be saved and played back. Both stay on your PC.
- **Route planner:** compare ways to your destination by time, fuel and reported risk before you leave. Pick from fastest, efficient, cautious, daylight, explorer, mining, stealth or your own mix.
- **Safer way round:** when danger is reported on the route you are flying, the app offers a way round it.
- **Discovery journal:** the app keeps a record of the worlds and places you visit, first arrivals, distance, highest and lowest ground, longest flight, sunrises and sunsets, and places the map does not have yet. It stays on your PC and survives game wipes. Switch it off, back it up or delete it in the new **Journal** tab.
- **Fog of exploration:** a map layer that shows ground you explored, ground other players mapped, and places waiting for approval.
- **Expeditions:** set your own objectives and see your progress and what you gained at the end.
- **Flight replay:** watch a kept flight again in 3D with chase, orbit, ground and cockpit cameras, a timeline with events, slow motion and speed and altitude graphs. The app can cut a short recap by itself, and save any part as a movie. Measured and estimated positions always look different. Find it at the bottom of the **Journal** tab, with a demonstration flight to try.
- **Only `/showlocation` and map points are shared:** PvP reports, ore finds and submitted locations no longer use positions worked out from telemetry, to follow the game's terms. If there is no recent `/showlocation`, the app says what to do. Reports, finds and locations from 0.3.0 that were not sent yet and may use telemetry stay on your computer.
- **`/showlocation` is sent only when you press:** Auto /showlocation is gone. `Ctrl+Alt+L` or the new button on the map sends it once.
- The app now says when the game did not answer `/showlocation`, because its chat may then still be open and take all your keys. Press `Esc` in the game to close it.
- Fixed: a followed route could skip an extra stop when it used the same marker before and after it.
- Fixed: a planet right next to the start or end of a long jump was not seen as being in the way.
- **Ship handling:** with telemetry on, the app learns how each of your ships brakes, speeds up, lands and uses fuel. Once it has seen enough, the flight card says when to start slowing down, with a range and how sure it is. This stays on your computer. See **Settings → Telemetry → Ship handling**.
- **Live sessions:** host an operation from your own PC and invite your group with a code. Everything is encrypted, and your position stays private until you share it.

## 0.3.0 (2026-12-29)

**New**

- **Finding your way in space:** the flight card shows the waypoint ahead of your ship, which way to jump, and when to drop out.
- **PvP and griefing reports:** report an attack with `Ctrl+Alt+P` or `Ctrl+Alt+G`. Reported areas show in red for everyone who uses the app, with a warning as you get close.
- **Shared ore finds:** ores you log are shared, and the ore map shades where players found them.
- **Nyx I:** more than 1,000 places, and its land and sea.
- **Missing locations:** submit a place that is not on the map. It appears for everyone once it is approved.
- **Survey mode:** unroll a planet or moon into a flat map to measure, place locations, paint biomes, shape terrain and put down objects. You can share your map with all players after approval.
- **Cancel:** take back a report or ore find within 10 seconds with `Ctrl+Alt+N`.
- **Settings and filters:** settings are regrouped into seven tabs, and the filters panel can be moved and resized.

**Good to know**

- Reports and ore finds are shared unless you turn that off under **Settings → Reports**. Your name is never sent.
- Not tried in the game yet: this version passed its automatic tests and was started as a desktop app, but nobody has flown with it. Please [report problems](https://github.com/DayMan84/Citizen-Navigator/issues).
- Directions from `/showlocation` to places on the surface of Nyx I are wrong for now, because its rotation has not been measured.
- The exe is not code signed, so Windows SmartScreen may warn about it.

## 0.2.1 (2026-12-23)

- Larger zone icons at the top right of the minimap. This version had no download of its own.

## 0.2.0 (2026-12-23)

- New circular flight card
- Wormhole travel shown on the flight card
- Armistice and system control icons
- The app checks for updates and can install them
- Ore logging with `Ctrl+Alt+O`
