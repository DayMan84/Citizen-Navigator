# Changes

## Not released yet

**New**

- **Passenger flights through jump gates:** from Second Officer on, people also want to fly between Stanton, Pyro and Nyx. The route leads to the gate, and after the jump on to the destination. The expected time includes the tunnel, and each gate adds half of the normal pay.
- **Tours through jump gates:** take guests from any system to the sights of another, or on **Three suns** to all three. Nyx has its first tour, **Free worlds of Nyx**, with Nyx I, Levski and a service station in the Keeger Belt.
- **More places on the tours:** **Cold frontier of microTech** is a new tour past Rayari Deltana, Point Wain and Calhoun Pass. Cutter's Rig, the stormwals of Crusader, Shady Glen Farms, Humboldt Mines, the great crater of Pyro IV, Fuego and the Glaciem Ring join the others. For stormwals you dive into the clouds of Crusader, and nobody can promise that you see one.
- **Several destinations at once:** your passenger flight, your own route and the destination set in the game no longer replace each other. One leads, and the others stay marked on the flight card in their own colour when they are on the same world. After a detour the way leads on to your flight. **Routes → Also under way** switches between them.

**Changed**

- **Passenger flights stay out of hostile territory:** no flight or tour leaves from, goes to or passes a place that may shoot at you. That leaves out underground facilities such as the MT DataCenters, Grim HEX, Ruin Station, the outposts of XenoThreat and the Headhunters, and settlements on Nyx I within 5 km of a fort, cache or security post. A flight you have already taken stays as it is.
- **Fewer tour stops for the same reason:** the Red Coast has a machine gun and sniper towers. Clouds of Crusader and Retreats of Bloom are gone, because fewer than two of their sights are safe. Crystals of Wala is now **Moons of ArcCorp**, and Arches of Pyro IV is **Broken world of Pyro IV**, both with new stops in place of the dangerous ones.
- **Tour sights are easier to get right:** the height, the speed and the side each count by your best 10 seconds at the sight, not by the average. So a waypoint inside a mountain no longer spoils it. You may be further off, and once you have been within 5 km, everything up to 10 km away still counts. The result can get better until you leave.
- **Rivers are long now:** flying low and slow along a river counts up to 20 km from its waypoint. The rivers of Hurston no longer ask for a side, because the map does not know their course, and neither does The Canyon River.
- **A tour sight is never over before you get there:** it waits while you are still getting closer.
- **The Canyon River on microTech** was marked on a hill. Its waypoint is now between the canyon walls, 9 km further east, and the whole river from below the hill to the lake counts, along its bends.
- **Tour sights count in turn:** only the next one on the list, and only once you have come down to twice the height it asks for. Before, flying high past a later sight used it up with a bad result.
- **A destination you set in the game's star map** takes the lead on the minimap at once. Your own route waits, and a passenger flight stays marked. Once you get there or clear it, the way leads on to them.
- **A lost ship costs less:** three times what the flight pays at best instead of five, and nothing at all if the ship has not flown 1 km yet. Points for ships you lost before this version are given back once, and those losses no longer count for your rating.

**Fixed**

- **The card says when to jump again:** with a stop on the way, it told you to fly the rest even when that was billions of metres.
- **A destination you set in the game shows on the minimap right away, not after the first jump:** the game's log often gives only a number for it. The app now works out the place from the worlds the log names, from the way the game routes round them, and from its fuel estimate, which tells how far it is. Sometimes none of these is enough. Then the card says **Set in the game** until the first jump gives the name.
- **Old destinations from the game no longer stay:** a new one replaces the last one even while its name is unknown, and once you have been there, the next jump takes it off.
- **A short freeze of the game during a jump** no longer turns the destination into **Unknown**, and the map keeps your position.
- **Low over one world with a destination on another,** the minimap points the way to it instead of to an orbital marker of the world below.
- **Places in Pyro from the game's log:** the app reads the codes of its worlds and stations, and no longer takes an outpost for the star.
- **Your course in deep space lasts as long as you fly straight:** it used to go after 45 seconds, and your position after two minutes. The app now uses the g-force to tell that you are still on the same line, and drops the course as soon as you turn. It needs 100 m/s or more.
- **A jump across the system shows its line** on arrival, also when the app did not know exactly where you started.
- **Nothing keeps you at the last place after a jump:** a position that came from the game's log, such as a base on a moon, could stay when the app did not know the place you jumped to.
- **Line up with your waypoint while hovering:** in the view of open space near a world, the blue diamond stood still below 5 m/s. It now moves as you turn, so you can bring it to the middle before you leave. In deep space the game sends no heading, so the diamond can't follow your turns there. It is dashed then, and the card says so.
- **After a jump to a place on the ground, the arrow points to it:** such a jump ends about 21 km short of the place. The app thought you were right above it, so flying on sent you back the other way. It now works out where you came out from your heading and height. Where the game gives neither, the card shows no arrow, only how far away the place is at most, and asks for `/showlocation`.
- **The box on the large map names the same stop as the flight card** while you are over the world of your destination.
- **The way back at the end of a tour leads to the port:** once the last sight was seen, the arrow on the minimap turned to an orbital marker, the first stop of a quantum jump, instead. Over the map it now always leads over the ground to a place on the same world. Climb into space and the card shows the jump. A route you picked in the planner is still followed stop by stop.
- **Orbital markers are where the game has them:** they turn with their world. The app kept them still, so the map, the distances to them and the quantum routes past them could be far off, depending on the time of day. The way to the far side of a world also goes past two markers now when one is not enough.
- **The flight card names the right stop while your position is unknown:** it showed the end of the route, such as the port a tour goes back to, and its name was half hidden. It now shows the next stop, and on a tour the distance to it for as long as that is known.
- **The planet map stays on in a low orbit:** on the way to a place on the ground, the flight card switched to the view of open space from a height of 30 km, often with no direction at all. It now keeps the map up to the height of the orbital markers. Where the game gives no heading, the arrow follows your climb, or the line between two `/showlocation` readings.
- **A new passenger flight shows up on the minimap by itself:** the destination of the last flight used to stay there and keep the new one off.
- **`/showlocation` sticks in the passenger flights window:** while flying decoupled or away from a world, the way to the next sight vanished again after a moment. The app now keeps your last position, counts how far you have flown since, and asks again only when that matters.
- **`/showlocation` while the game stutters** is no longer ignored.
- **Quantum jumps no longer sit at 99%:** the percentage on the flight card now shows how much of the time has passed, not of the distance. On a long jump the drive brakes through the last 1% for around 20 seconds. It also keeps its place when telemetry pauses for a moment.
- **The waypoint no longer jumps about after a jump to a station:** without `/showlocation` the app only knows roughly where you came out. While your destination is inside that area, the card says how far away it is at most, and points nowhere.
- **The seatbelt sign is centered:** on the circle it now sits exactly in the middle of the bottom.
- **A skull when your passengers die:** an animated skull shows large on the screen, on the flight card and in the letter. Before, there was only a small gray face.
- **Shorter quantum announcement:** the flight attendant only gives the full one at the first jump of a flight or tour, and a short line at later ones.

## 0.7.1 (2026-12-31)

**New**

- **Missions work now:** ask players on your shard for escort pilots and gunners, or fly for someone who asked. The shared service has been updated for it.
- **Reports for your shard only:** PvP and griefing reports now only reach players on the same shard. Confirm yours under **Filters** or **Missions**. The app offers the one your game log names.

**Changed**

- **No names in reports:** you can no longer say who attacked you, and the app no longer sends the name your game log gives. The service does not pass on names from older versions either.
- **Players who killed you:** the name from the game log stays on your own computer. The app only uses it to warn you when that player turns up in your log again.

**Good to know**

- Without a confirmed shard you get no reports from other players, and yours wait on your computer. The game moves you between shards, so confirm again after each change.
- Version 0.6.0 and older don’t know about shards, so they only get reports from each other. Please update.
- **Passenger flights** are the main new feature of 0.7. The [notes of 0.7.0](https://github.com/DayMan84/Citizen-Navigator/releases/tag/v0.7.0) describe them and everything else that is new.
- Missions have not been tried in the game yet.
- The exe is not code signed, so Windows SmartScreen may warn about it.

## 0.7.0 (2026-12-31)

**Passenger flights, the main new feature**

- **Passenger flights:** switch on **Passenger mode** under **Settings → Navigation**, land at a port and choose a flight from the list on the map. Virtual passengers board your ship, and how you fly decides their mood, your score and your rank, from Cadet to Captain.
- **Scenic tours:** a **Tours** tab in the passenger flights while you fly a luxury, touring or exploration ship with seats. Take guests on a round trip past rivers, canyons, wrecks and other sights of Stanton and Pyro. Each sight asks for a height, a speed and a side of the ship, and flying it well raises your score. Tours pay 3 to 4.5 times as much as standard flights. There is no time limit, and the app leads you to the next sight.
- **Seatbelt sign:** press `Ctrl+Alt+S` before take-off, landing and hard turns. The sign, the mood and the score stay in sight for the whole flight.
- **Passenger mood and arrival time:** a face beside the icons on the flight card shows how your passengers feel. Every flight has an expected flight time: arrive early for extra points, or lose some when you are late.
- **Flight attendant:** a voice in the cabin welcomes your passengers and comments on the flight, from the seatbelt sign to quantum travel, interdictions, hard turns, a sudden drop from NAV to SCM, hard landings, the sights of a tour and the way out. Switch it off with **Flight attendant** under **Settings → Navigation**.
- **Flight history:** the **History** tab of the passenger flights lists your last 20, with the route, ship, score, arrival, points and what went wrong.
- **Changing ships:** take the seat of another ship during a passenger flight, and the app asks whether to transfer the passengers. Boarding and leaving go on while you are out of your seat.
- **Flight list over the game:** the flight card has a large seatbelt sign and a button that opens the passenger flights in their own window. The rectangle and the ring have them built in, and with separate pieces they are a block of their own. `Ctrl+Alt+F` does the same.
- **Passenger traffic on the map:** a green glow shows where most virtual flights start and which way they go. A button in the tools at the left of the map switches it on and off.

**Also new**

- **Trace your own screenshots in survey mode:** import a picture, match three or more landmarks with the map, and the app lays it over the ground and says how exact that is. Pictures stay on your PC.
- **Trace coastlines, lakes, mountains and biome areas** as outlines, which become part of your map.
- **Maps of caves and interiors:** draw passages, shafts, levels and hazards under **Caves**, from your own measurements, sketches and photos.
- **Breadcrumbs:** press `Ctrl+Alt+B` as you walk through a cave and `Ctrl+Alt+V` when you go back one. The app draws every branch and lists the steps to the way out.
- **Confirmed, measured or sketched:** each point shows whether its position came from `/showlocation`, from your measurements or from a drawing.
- **Field guide:** a new page of the journal to describe what you find on every world, from rocks and plants to weather, wrecks and views. Entries hold photos, date, game build, coordinates, classification, environmental notes and a history of every time you came back. They show on the map, can be searched, and stay on your computer.
- **Expeditions:** a new tab to write adventures with stages, clues, photos, choices and endings, and hand them out as files. Players open one stage after the other, and hidden places stay hidden until they get there. **The Lost Surveyor** on Daymar is an example to try.
- **Goals:** the journal's own lists of objectives have this name now, so they are not mixed up with expeditions.
- **Photo planner:** plan pictures by golden hour, blue hour, sunsets behind a mountain, and planets and moons in the sky. It finds places to stand, and saves plans with a direction and an arrival time. Right-click the ground and choose **Plan a photo here**. It says which data is missing for each world.
- **Missions, not active yet:** a new window to ask players on your shard for escort pilots and gunners, with the length, the number of players and the expected pay in aUEC. You can start before every place is taken. Sharing your handle is optional: it shows once the mission starts and is deleted when it closes. After the mission, those who flew say whether they were paid and rate the mission giver. Only they see their own answer. It starts working once the shared service is updated, and says so when you confirm your shard until then.
- **Reports for your shard only, not active yet:** PvP and griefing reports will only reach players on the same shard once the shared service is updated. Until then they reach everyone who uses the app, as before. You don’t need a new version of the app for the change.
- **Themes:** the overlay in the game takes the colours and panel shapes of your ship's maker. There are 17 manufacturers and 21 ships with a look of their own. Choose **Match my ship**, one fixed theme or the standard look under **Settings → Overlay → Theme**.
- **Separate pieces:** a third overlay style that splits the flight card into its map and three panels, so you can spread them over the free parts of a dash. Drag and resize each one, or turn it off.
- **Ship setups:** give a ship its own place, style and theme. The overlay moves there by itself when you take the seat, and back when you change ships or get up.
- **Force feedback test:** under **Settings → Telemetry → Recordings & history**, to find out whether the game's force feedback can tell pitch and roll. The app shows neither.
- **Icon bar beside the map:** bookmarks, routes, operations, missions, expeditions, the journal and caves now open from icons at the right of the map. Point at an icon to see its name.
- **Several windows at once:** each icon of that bar switches its window on or off and stays lit while it is open. Drag a window by its title, resize it at any edge or corner, and close it with the × at its top right. A click brings it to the front, and the app remembers its place and size.
- **Bookmarks and Routes** are windows like the others now.
- **Passenger flights on the bar:** their button moved from the map to an icon, which shows while passenger mode is on and turns green where flights leave.
- **Tidier map page:** **Filters** is an icon at the bottom of the tools at the left, and **Settings** a cog beside the search bar. The Search button is gone, as the bar is always there.
- **Map controls:** an icon at the top left of the map opens a list of what the mouse does there. It is closed until you open it, and the app remembers your choice. The buttons to report PvP or griefing are there too.
- **Position block:** it now stands at the top center of the map, and **Nav status** at its bottom opens what was in Filters. The arrow at its top right hides the block, and leaves a small tab that brings it back. **Settings → Navigation** still has the other places. If you turn the block off, the nav status is there instead.
- **Names of the icons:** the tools at the left, the map controls and the settings show their names in the same way as the bar at the right.
- **Clearer Filters window:** the explanations are behind an i.
- **Notes in the journal:** your notes on places are now under **Journal → Notes**. All your notes are still there.
- **Note groups:** sort your notes into groups that fold open and closed, under **Journal → Notes**. The page now shows the notes of every star system, not only the one on the map.
- **Mission notes:** accept a mission in the game, and the app asks whether to keep a note with its requirements. Count what you have gathered, drop the mission, and pick it up again when you are ready: the same note goes on. The game does not name every requirement, so you can add and change them yourself. **New list** makes one without a mission. Turn it off, or only the question, under **Journal → Settings**.
- **Replays and Photos in the journal:** flight replays and photo plans each have their own page now, instead of standing under the journal.
- **App icon:** the taskbar, Alt+Tab and the exe show the app's blue diamond instead of the Electron icon.
- **Help on demand:** explanations in the settings, the journal and the other windows beside the map moved behind a small **i**. Point at it, click it or reach it with Tab. What needs you to act, such as a missing game log, stays on the page.
- **Settings that fold:** every block in the settings and in the journal’s settings is closed until you select its heading, and closed again the next time you open them. A block that needs you to act says so while it is closed.
- **Deleting the journal** is a red block now, and asks for confirmation in a popup over the journal.
- **Journal settings:** a cog in the journal opens one page with all its switches: explorer mode, discovering places, recording and keeping whole flights. Your choices stay as they were.

**Fixed**

- **Flight replay stood still:** without `/showlocation` a flight holds almost no positions, so the ship and camera did not move. The replay now works out a likely path from your stops, jumps, speed, heading and altitude, and marks it **Worked out afterwards**. This also works for flights you already saved.
- **Waiting in a replay:** long waits on a pad are skipped while it plays, and in space the camera stays behind the ship.
- **Shortcuts in the game:** they now work while Star Citizen is in front. The game switches off the shortcuts of other programs while you play, so the app now checks its own keys itself during that time.
- **Shortcuts that may not work** are named when the app starts and marked under **Settings → Hotkeys**. The app also says so when Star Citizen runs as administrator, which hides your keys from it.
- **Your route stays on the map** when another ship loads in nearby. The app took that for your own route being cleared, mostly on arrival at a busy port.
- The map no longer turns black without internet after you choose a moon. Only the name on the map is missing then.

**Good to know**

- **Passenger flights are off at first.** Switch on **Passenger mode** under **Settings → Navigation**. They need the game’s telemetry, and pay rank points, never UEC.
- **Tried in the game:** the first passenger flights were flown in Star Citizen. Scenic tours and most other new features have only been tried with simulated flights and made-up data, so expect rough edges. Please [report problems](https://github.com/DayMan84/Citizen-Navigator/issues).
- **Missions and reports by shard wait for the shared service.** Everything else works without it. When it is updated, you confirm your shard once for each change of server. Without that you get no reports from other players, and yours wait on your computer. Version 0.6.0 and older then only get reports from each other.
- With telemetry on, the overlay now matches your ship from the start. Choose **Standard** under **Settings → Overlay → Theme** to keep the old look.
- The starting arrangements of the separate pieces are estimates, so expect to move them.
- The exe is not code signed, so Windows SmartScreen may warn about it.

## 0.6.0 (2026-12-29)

**New**

- **Explorer mode is on from the start:** if you have never changed a setting of the journal, the fog of exploration is now on. A message at the start says so and offers to turn it off. You can stop it from showing again.
- **Places appear when you visit them:** on planets and moons they stay hidden until you have been there. Stations, Lagrange points and jump points now always show.
- **Discover places yourself:** switch off automatic discovery in the **Journal** tab to add places to your map by hand.
- **Ore in the fog:** finds of other players show only on ground you have explored. The ore box says how many the fog hides.
- **Survey mode in explorer mode:** places you have not discovered are hidden there too. Its map has no fog.

**Fixed**

- Clicking a switch far down in a panel no longer pushes the map up and out of its frame.

**Good to know**

- **To turn the fog off,** choose **Turn it off** in the message at the start, or **Hide fog** in the fog's legend on the map. You can switch it back on in the **Journal** tab.
- **If you don't see the fog after updating,** an earlier version saved it as off when you changed another journal setting. Turn it on in the **Journal** tab.
- None of this has been tried in the game yet, and neither have the new features of 0.4.0 and 0.5.0. They were tested with simulated flights and made-up data. Please [report problems](https://github.com/DayMan84/Citizen-Navigator/issues).
- Live sessions have never been tried between two PCs or through a real router.
- The exe is not code signed, so Windows SmartScreen may warn about it.

## 0.5.0 (2026-12-29)

**New**

- **Draw routes for an operation:** hold `Shift` and drag with the left mouse button from one point on the map to another. Where there is no point yet, you get a new destination.
- **Several people on one route:** assign as many members as you like to each route. They see it in green and can follow it, also in live sessions. Version 0.4.0 can't open operation files that have routes.
- **Darker fog of exploration:** ground you have not explored is now covered completely, and places you have not discovered are hidden. Turn on **Known places** in the fog's legend to show them.
- **Pauses in a flight replay:** the timeline and graphs now show clearly where the recording paused, and for how long. Quantum travel has its own purple mark in the graphs.

**Good to know**

- None of this has been tried in the game yet, and neither have the new features of 0.4.0. They were tested with simulated flights. Pauses were checked with the demonstration flight only. Please [report problems](https://github.com/DayMan84/Citizen-Navigator/issues).
- Live sessions, with or without routes, have never been tried between two PCs or through a real router.
- The exe is not code signed, so Windows SmartScreen may warn about it.

## 0.4.0 (2026-12-29)

**New**

- **Route planner:** compare ways to your destination by time, fuel and reported risk. When danger is reported on your route, the app offers a way round it.
- **Landing approaches:** make or record an approach to a landing place, and follow its gates, glide slope and go-around on the flight card. They stay on your PC.
- **Ship handling:** with telemetry on, the app learns how each of your ships brakes and says when to start slowing down. This stays on your PC.
- **Operations:** plan a group operation with roles, survey sectors, rally points and hazards, and hand it out as a file.
- **Live sessions:** host an operation from your own PC and invite your group with a code. Everything is encrypted, and your position stays private until you share it. The host can see the IP addresses of members.
- **Discovery journal:** a record of the worlds and places you visit, with first arrivals, distances and expeditions of your own. It stays on your PC. Switch it off or delete it in the **Journal** tab.
- **Fog of exploration:** a map layer that shows what you and other players have explored.
- **Flight replay:** watch a kept flight again in 3D, get a short recap, and save it as a movie. There is a demonstration flight at the bottom of the **Journal** tab.
- **Skies and worlds:** air and haze that reach down to the ground, new looks for Ita, Magda, Arial and Vuur, and rock slabs and spires in survey mode.

**Changed**

- **`/showlocation` is sent only when you press:** Auto /showlocation is gone. `Ctrl+Alt+L` or the new button on the map sends it once. The app says when the game did not answer, because its chat may then still be open and take your keys. Press `Esc` in the game to close it.
- **Only `/showlocation` and map points are shared:** PvP reports, ore finds and submitted locations no longer use positions worked out from telemetry, to follow the game's terms. Unsent ones from 0.3.0 that may use telemetry stay on your PC.
- Fixed: a route could skip an extra stop at a marker used twice, and miss a planet in the way right next to the start or end of a long jump.

**Good to know**

- None of the new features has been tried in the game yet. They were tested with simulated flights, so check braking and landing cues against what you see. Please [report problems](https://github.com/DayMan84/Citizen-Navigator/issues).
- Live sessions have only been tested on one PC, never between two PCs or through a real router. They may not connect for some groups.
- Version 0.3.0 can't read survey maps that use the new rock objects.
- The exe is not code signed, so Windows SmartScreen may warn about it.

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
