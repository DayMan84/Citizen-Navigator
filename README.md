# Citizen-Navigator

**A live map and flight card for Star Citizen that shows where you are, where you are going and how to get there.**

Citizen-Navigator is a free Windows app that sits on top of the game. It has a 3D map of the Stanton, Pyro and Nyx systems with more than 2,400 locations, and a small flight card you can keep on screen while you fly.

[![Video: a passenger flight with Citizen-Navigator](https://img.youtube.com/vi/daX-qWV1fCM/maxresdefault.jpg)](https://youtu.be/daX-qWV1fCM)

**[▶ Watch a passenger flight on YouTube](https://youtu.be/daX-qWV1fCM)**

![The Stanton system on the map](docs/images/map-overview.png)

## New in 0.7: passenger flights

![Passenger flights leaving from Port Tressler, beside microTech](docs/images/passengers.jpg)

**Turn your ship into an airliner.** Pick up virtual passengers at a port, switch on the seatbelt sign and fly them where they want to go. A flight attendant speaks to them along the way, their mood shows on your flight card, and good flights take you from Cadet to Captain. In a luxury, touring or exploration ship you can also take guests on **scenic tours** past the rivers, canyons and wrecks of Stanton and Pyro.

[How passenger flights work](#passenger-flights) · [Everything new in this version](CHANGELOG.md)

---

[Get started](#get-started) · [Passenger flights](#passenger-flights) · [Features](#features) · [How your position is calculated](#how-your-position-is-calculated) · [Safety and privacy](#safety-and-privacy) · [FAQ](#faq) · [Help](#help)

## What it does

- **Gives you passengers to fly:** virtual [passenger flights](#passenger-flights) and [scenic tours](#scenic-tours) with moods, scores, pilot ranks and a flight attendant.
- **Finds places** and [guides you there](#destinations-and-routes), with distance, bearing, arrival time and quantum jumps.
- **Shows your position** on the map, with latitude, longitude, height and local time, and follows you between star systems.
- **Stays out of the way.** [Game mode](#the-flight-card) shrinks the map to a flight card, and your clicks go to the game. The card can take the [colors of your ship](#separate-pieces-themes-and-ship-setups).
- **Warns you** about [reported attacks](#pvp-and-griefing-reports) and [zones where weapons are allowed](#zone-icons).
- **Compares routes** by [time, fuel and reported risk](#route-planner).
- **Talks you down to the pad** with [gates and a glide slope](#landing-approaches).
- **Finds ores** with a [heat map of what players found](#ore-finds).
- **Plans group [operations](#operations)** with routes, roles and live sessions.
- **Finds you escorts and gunners** through [missions](#missions) for players on your shard.
- **Lets you write [expeditions](#expeditions)** with stages, clues and photos for other players, and play theirs.
- **Records your flights** to [watch again in 3D](#flight-recording-and-replay), and keeps a [journal](#discovery-journal) of where you have been, a [field guide](#field-guide) of what you found there, and [notes](#notes-and-mission-notes) on places and missions.
- **Plans your photos** by [golden hour, sunsets and worlds in the sky](#photo-planner).
- **Lets you add to the map** with [markers](#markers), [missing places](#missing-locations), [painted ground](#survey-mode) and [maps of caves](#caves-and-interiors).

## Get started

You need Windows 10 or 11 (64-bit), and Star Citizen set to **borderless** or **windowed** mode.

1. Download the latest `Citizen-Navigator-…-win-x64.zip` from the [Releases page](https://github.com/DayMan84/Citizen-Navigator/releases).
2. Right-click the zip, choose **Extract All**, and open the extracted folder.
3. Run **Citizen-Navigator.exe**. Keep it in its folder, because it needs the files beside it.

Windows may say it protected your PC, because the app is not code signed. If you downloaded it from the page above and want to run it, choose **More info → Run anyway**.

### Show your position

1. In Star Citizen, press `Enter` to open chat.
2. Type `/showlocation` and press `Enter`. The game copies your coordinates.
3. Citizen-Navigator reads them and puts you on the map.

`Ctrl+Alt+L` does all of this for you. The position is a snapshot, so do it again after you move, or connect telemetry below.

### Follow your flight (recommended)

With game telemetry the app follows you between snapshots, and shows heading, speed, height and fuel.

1. In Star Citizen, open **Options → Comms, FOIP, VR & Head Tracking**.
2. Set Local Services Access to **Local Only** and turn on **Game Telemetry**. Leave Game Telemetry Actions off.
3. In Citizen-Navigator, open **Settings → Telemetry**, enter the **Game Telemetry Passphrase** from the game, and select **Connect**.
4. Use `/showlocation` once, so the app knows where to start from.

The app then reconnects by itself each time it starts.

## Features

[Passenger flights](#passenger-flights) · [The map](#the-map-and-routes) · [Flight card](#the-flight-card) · [Reports and ores](#reports-from-other-players) · [Missions](#missions) · [Operations](#group-operations) · [Expeditions](#expeditions) · [Journal, field guide and replay](#your-flights-and-travels) · [Survey mode](#adding-to-the-map) · [Settings and shortcuts](#settings-and-shortcuts)

Pictures of the app without the game behind it show **made-up example data**. The players, reports, ore finds, flights and routes in them are not real.

**Expect rough edges.** The first passenger flights were flown in the game. Scenic tours, and most of what came with 0.4.0 to 0.7.1, have only been tested with simulated flights and made-up data. Live sessions have not been tried between two PCs.

## Passenger flights

Carry virtual passengers between ports and work your way up from Cadet to Captain. A flight attendant looks after them, and how you fly decides how they feel, your score and your rank. The app makes the passengers up, so they are never other players. You need the game's telemetry.

### Fly your first passengers

1. Switch on **Passenger mode** under **Settings → Navigation → Passenger flights**.
2. Land at a city, station, rest stop or outpost, and press the flights button on the flight card or the passenger icon at the right of the map, or `Ctrl+Alt+F`. The list shows destinations, passengers, boarding time, the expected flight time and the most points a flight can pay. Flights to your destination, or to a place your tracked contract names, come first.
3. **Accept** a flight and keep the ship on the ground until everyone is aboard.
4. Press `Ctrl+Alt+S` for the seatbelt sign, take off, and fly them there. Keep the ship on the ground until they have left.

### During the flight

<img src="docs/images/card-passengers.jpg" width="560" alt="The flight card with the seatbelt sign, the passengers' mood, the score and the time left">

In game mode, the seatbelt sign, how the flight is going and the button for the list are part of the flight card: a column on the left of the rectangle, or the foot of the ring. With separate pieces they are a block of their own, which you can drag by its dotted edge. The game hides the mouse pointer while you play, so `Ctrl+Alt+F` is the quickest way: it opens the list and gives you the pointer. `Esc` closes the list, and a click on the game takes you back. While you fly, clicks go through to the game and only the hotkeys work.

You can leave your seat while people board or leave. They carry on as long as the ship stays where it is and the game and the app are running.

Bigger ships and higher ranks bring more passengers, longer boarding and more points. Outposts only have small flights. **Flights and tours stay out of places that may be hostile**, such as underground facilities with turrets, Grim HEX, Ruin Station and the outposts of XenoThreat and the Headhunters, and anywhere within 5 km of a place like that. Nobody can rule out pirates or other players on the way. Ships without seats for passengers get none. The FAQ has [the limit of every ship](#how-many-passengers-can-my-ship-carry).

### Through the jump gates

From **Second Officer** on (1,000 points), the list also has flights to the other star systems, such as from Orbituary in Pyro to Port Tressler in Stanton, or on to Nyx. Ships with seats for guests also get tours of the systems behind the gates, and **Three suns**, which passes one sight each in Stanton, Pyro and Nyx.

- **The way:** your route leads to the jump point first. Once you are through, it leads on to your destination or the next sight. If you come out in another system, it leads to the gate from there.
- **Time and pay:** the expected flight time includes about two minutes to enter the gate and a minute and a half in the tunnel. Each gate adds half of the normal pay.
- **In the tunnel** the game's g-force reading sticks, so it never counts as a hard turn.
- These flights only go to cities, stations and rest stops. Your ship needs a quantum drive.

### Score, mood and rank

Every flight starts with a score of 100:

| What happens | Cost |
| --- | --- |
| Taking off without the seatbelt sign | 10 |
| Landing without the seatbelt sign | 10 |
| Over 7 g for 2.5 seconds without the sign | 5 each time |
| Life support off in flight | about 12 a minute |
| Moving everyone to another ship | 5 |
| Arriving late | 1 for each percent past the on-time window, up to 20 |

The limit is 8 g in small ships like the C8 Pisces, and 6 g in the largest, from the Reclaimer to the Idris. The game does not say which way the force pushes, so climbing, diving and braking count alike. Dropping from NAV to SCM at speed brakes the ship hard: without the seatbelt sign the flight attendant says so at once, but it costs nothing unless it also passes the limit.

Every flight has an expected flight time, which fits the distance and your ship. It includes a minute to speed up and slow down gently, or two on flights of ten minutes or more. The clock runs from take-off until you land at the destination, stops on the way included. Within 10 percent of the time is on time. Arriving earlier than that adds 1 point for each percent, up to 10, so a perfect flight can score 110 and pay a tenth more. Being late never fails a flight by itself.

The score decides the mood on your flight card, which also has a face for it beside the icons at the top right: happy from 90, uncomfortable from 70, agitated from 50, unhappy from 30 and angry from 10. If your passengers die, an animated skull takes its place, and also shows large on the screen and in the letter. A flight fails, and you get a letter from corporate, if:

- the score falls below 10,
- life support stays off for five minutes, which no passenger survives,
- you die in flight, or at the controls before take-off, which counts as losing the ship, or
- you give it up, or turn off passenger mode, after take-off. The app asks first. Before take-off both are free.

A failed flight takes rank points off your total: twice what the flight pays for a score of 100, for complaints or a cancelled flight, and three times for lost passengers or a lost ship. A ship you lose before it has flown 1 km costs nothing and does not count for your rating, but you still get the letter. Your rank follows your total, so it only drops when you fall below the minimum of your rank. The total never goes below zero.

### Flight attendant

A flight attendant welcomes your passengers and speaks up along the way: before take-off, when the seatbelt sign goes off, for quantum travel, after a jump into Pyro, on the approach, on landing and at a few moments of their own. About one in four flights with four or more people carries a party group, and from your third flight in a row the drinks may run low. If quantum travel stops well before its end, they announce an interdiction, also when you stopped it yourself, because the game does not say which it was. Switch the voice off with **Flight attendant** under **Settings → Navigation**.

### Scenic tours

![A tour of the rivers of microTech under way, with the next sight and the height, speed and side it asks for](docs/images/tours.jpg)

In a luxury, touring or exploration ship with seats, such as the 890 Jump, 600i, Constellation Phoenix, 400i, Carrack or Zeus ES, the window has a **Tours** tab. A tour is a round trip past two to four sights in Stanton, Pyro or Nyx. Fly within 5 km of each, or into the clouds of Pyro V or Crusader, the air of Nyx I or low over Fuego, and stay within 10 km for 30 seconds (a river whose course is unknown counts for 20 km when you fly low and slow along it), or until your flight attendant has told all about it, then land where you started. A sight only counts when it is next on the list, and once you have come down towards its height, so you can fly past a later one without losing it. The app puts the stops on your route. A tour pays 3 to 4 times as much as a standard flight of the same length with as many passengers, and more with each sight and each [jump gate](#through-the-jump-gates). Failing one costs no more than failing that flight. Nobody on a tour is in a hurry, so the clock costs and earns nothing, and the time in the list is only about the least it takes. The app shows how far the next sight is and how far to turn, and tells you when your position is too old to find it. Skipping a sight costs its share of the score, for one that you can't reach. With explorer mode on, the list only says how many places you have not discovered yet. Taking the tour shows them on your map.

Each sight also asks for a height above ground, a speed and a side of the ship, such as 250 m, 80 m/s and starboard. How well you keep to them while everyone looks changes your score, by up to 20 points either way over the whole tour. Height and speed come straight from the game. The side needs your exact position, so send `/showlocation` a few kilometers before the sight. What the app can't measure costs nothing. In space only the speed counts, and over Crusader the speed and the side.

### Changing ships

If you take the pilot seat of another ship during a flight, the app asks whether to transfer your passengers. Both ships have to stand at the same port, or within 1 km of each other on open ground, and the new one needs enough seats. Moving costs 5 points of the score, leaves everyone in a lower mood for 3 minutes, and takes the full boarding time. Before take-off the flight gets a new expected time for the new ship. After take-off the expected arrival stays. If you leave them, they wait in the first ship, and after take-off the clock keeps running. The game does not tell two ships of the same model apart, so for those the app does not ask.

### History and the map

![The Stanton system with a green glow where most virtual flights start](docs/images/passenger-traffic.jpg)

The **History** tab lists your last 20 flights, with the route, ship, score, arrival, points and what went wrong. Flights that you cancel before take-off are not in it.

Flights pay rank points, never UEC. Your record stays on your computer and is never sent. The green glow on the map shows these virtual flights only. You can switch it on and off with its button in the tools at the left of the map, or under **Settings → Navigation**.

## The map and routes

### The map

![A station in Pyro on the full map, with the tools at the left and the windows' icons at the right](docs/images/station-map.jpg)

The full map opens over the game. Zoom from the whole system down to a single station.

The icons at the right open windows, and you can have several open at once. Drag a window by its title and resize it at an edge or corner. The app remembers where you put it.

| To do this | Do this |
| --- | --- |
| Zoom | Scroll |
| Rotate the map | Hold the left mouse button and drag |
| Move the map sideways | Hold the right mouse button and drag |
| Select something | Click it |
| Fly to something | Double-click it |
| Go back to the whole system | Select **SYS** |
| Change star system | Select **GLX** |
| See more options for a place | Right-click it |
| Measure a distance | Select the ruler, then two objects |
| Open bookmarks, routes, the journal and more | Select an icon at the right of the map. Point at it to see its name |
| Choose what the map shows | Select **Filters**, the funnel at the bottom of the tools at the left |
| Open the settings | Select the cog beside the search bar |
| See the mouse controls, or report an attack | Select the mouse icon at the top left of the map |
| See the nav status | Select **Nav status** on the position block at the top of the map |
| Hide or show the position block | Select the arrow at its top right, or the small tab it leaves at the edge of the map |

### Destinations and routes

![Searching for a place](docs/images/search.png)

Type a name in the search bar and select a result to see its details. **Start route** there makes it your destination. **+ WP** adds a place as a stop. Change the order of your stops under **Routes**. The app suggests quantum jumps along the way.

Several destinations can be under way at once. One route leads, in cyan, and the others stay marked on the flight card when they are on the same world: your passenger flight in green, your own route in white, and the destination set in the game in violet.

- **A passenger flight** you accept takes the lead. Your own route waits and comes back when the flight is over.
- **For a detour**, start a route to any place. Once you get there or clear it, the way leads on to the flight's next stop.
- **A destination you set in the game's star map** takes the lead too. Your own route waits, and a passenger flight stays marked. Once you get there or clear it, the way leads on to them. Places your route passes anyway change nothing. If the card says **Set in the game**, the game has not said yet which place it is. The first jump tells.

**Routes → Also under way** lists them, and **Lead here** switches.

### Route planner

With a destination set, **Routes → Route planner** compares ways to get there before you leave, with the time, quantum fuel and reported risk of each. Pick what matters to you:

| Preference | What it does |
| --- | --- |
| Fastest | Shortest estimated time |
| Efficient | Least quantum fuel |
| Cautious | Keeps away from areas with recent PvP or griefing reports |
| Daylight | Tells you when to leave to land in daylight |
| Explorer | Adds up to two stops at wrecks, abandoned outposts and other sights |
| Mining | Adds a stop where the rocks are good, or where your chosen ore is |
| Stealth | Keeps away from cities, stations and rest stops |
| Custom | Your own mix, with a slider for each |

![The route planner with four routes, their time, jump distance and reported risk](docs/images/route-planner.jpg)

In this example the straight route passes a reported attack, and the cautious one goes round it for 18 seconds more.

Press **Follow** and the map and flight card lead you along that route, through your own stops too. If the tank won't last, the planner adds a stop for fuel. To have every new destination planned your way, turn on **Use this preference for every new destination**.

When players report danger on the route you are flying, the app looks for a safer way and offers it: `Ctrl+Alt+Y` takes it and `Ctrl+Alt+N` keeps your route. You can also let it change the route by itself, or turn this off. In the middle of a jump, the new route starts where that jump ends.

Times and fuel are estimates. With telemetry on, they use your ship's stock quantum drive, and then the speed and range measured in your own jumps. Otherwise they are for a typical small ship. Risk only counts what players reported, so "None" does not mean safe.

## The flight card

### Game mode and the minimap

Press `Ctrl+Shift+N` to swap the map for the flight card, and again to go back. Change the card's size, place and readouts under **Settings → Overlay**.

<img src="docs/images/card-route.jpg" width="520" alt="The flight card with a dotted line from the ship to an aid shelter">

The disc is a small map of the world below you. The dotted line leads to your destination, the ship points the way you are heading, and the orange trail shows where you have been.

### Rectangle or circle

![The circular flight card in a cockpit](docs/images/circle-card.jpg)

The circle shows the same information in a ring that fits a round cockpit display. At stations and cities it opens into a thin line. Choose the style under **Settings → Overlay → Overlay style**.

### Separate pieces, themes and ship setups

![The overlay's pieces in six ships, over a drawn cockpit](docs/images/ship-layouts.jpg)

The third style, **Separate pieces**, splits the card into its map, two pairs of readouts and a panel for the ship and the air. Choose **Arrange pieces** to drag each one to a free part of the dash, resize it at a corner or turn it off. The starting arrangements are estimates, so expect to move them.

The overlay takes the colors of the ship you fly. Under **Settings → Overlay → Theme** you can choose a manufacturer or ship yourself, or go back to the standard look. Warnings and your destination keep their colors in every theme.

**A place for each ship:** open **Move and resize card** or **Arrange pieces** while you fly, and choose whether the new place is for that ship only or for every ship. The overlay then moves by itself when you change ships. Under **Ship setups** you can do the same without flying, and give a ship its own style and theme. This needs game telemetry, and stays on your computer.

### Quantum travel

![The rectangular flight card during a quantum jump](docs/images/quantum.jpg)

The card names your destination and shows how far along you are, with the time left, distance, speed and fuel.

### Inside a wormhole

![The circular flight card inside a wormhole to Stanton](docs/images/wormhole.jpg)

Fly through a jump point and the card changes to a tunnel, with the system you are heading for and your time inside. The arrival title waits until you are out.

### In orbit

![The flight card showing a planet from orbit](docs/images/orbit.jpg)

The disc shows the planet or moon you are at, with its day and night sides. You can put the extra ship and cabin readouts on any side of the card.

### At a station

![The flight card showing a station while landed](docs/images/station.jpg)

Landed at a station, the disc shows the station, and the readouts change to hull, fuel and shields.

### On foot

![The compact bar while on foot](docs/images/on-foot.jpg)

At stations and cities the card can fold into a small bar. On foot it shows food, water, blood oxygen and the air around you.

### Zone icons

![Green bullets, red crossed-out bullets, seven emblems and a grey skull](docs/images/zone-icons.svg)

Two icons at the top right of the flight card tell you about the space you are in. They need game telemetry.

- **Bullets** are green where weapons can be used. They turn red with a line through them in an armistice zone.
- **System control** shows an emblem for whoever polices the place: the UEE, Hurston, Crusader, ArcCorp, microTech or another group. A grey skull means uncontrolled space, where nobody enforces the law and any player may attack.

If the game does not say what zone you are in, no icon is shown. Turn them on or off under **Settings → Overlay → Card readouts**.

### Finding your way in space

![The flight card in space, with a blue diamond over the waypoint](docs/images/space.jpg)

With a destination set, the disc shows the sky ahead of you while you fly in space. The middle is where you are going, and the blue diamond is your waypoint. Steer until the diamond is in the middle and you will reach it. When it is behind you, an arrow at the edge shows the shorter way round. Once you enter the air of a planet, or come close to the ground of a moon, the card changes back to the view from above.

How closely it follows you depends on what the game shares:

- **Near a planet or moon, with telemetry,** the diamond moves as you turn, climb and dive. While you hover it follows your turns, but not your nose going up or down. Up is away from the ground, so fly with your wings level.
- **In open space** the game shares your speed but not where your nose points. The app works out your course from what it does share, and the card says which it used and how old it is:
  - **Lining up a jump.** The quantum drive only calibrates while your nose is on its target, so that shows where you point.
  - **Leaving a jump.** You come out flying along the line of the jump. The app also keeps your position through it, marked as estimated. When it did not know where you started, it can still place you after a jump to a station or Lagrange point, to within about 20 km.
  - **Two `/showlocation` readings** while flying straight. [Press `Ctrl+Alt+L`](#update-your-position-with-one-press) for each one.
- **While you fly straight at 100 m/s or more** away from every world, the course stays on the card. The game does share the g-force, which shows that nothing has pushed you off your line. Once you turn by about 6°, the card stops showing it, because the g-force doesn't say which way you turned. Take two new readings.
- **After 45 seconds** of slower flight without anything new, your nose could be anywhere, so the card stops guessing and shows you where to look instead.
- **Your roll is never shared.** In open space, up on the card is the north of the star system. If you are rolled another way, go by the number of degrees off course: turn, and see whether it falls.

#### Finding it by two planets or moons

While your course is unknown, the card puts the waypoint in the middle of a small star chart, with worlds you can see from where you are. Turn your ship until the sky looks the same. In words it says something like **CELLIN LEFT, CRUSADER RIGHT, 64% ACROSS, 18° ABOVE**: with Cellin on your left and Crusader on your right, look 64% of the way from one to the other, then 18 degrees up. This works however you are rolled. A hollow circle is a world too far away to see without its quantum marker.

It needs to know roughly where you are. The circles show direction, not true size.

#### Which way to jump

For a waypoint further than 100,000 km, the card names the quantum marker to jump to. If your waypoint is in open space with no marker near it, the card looks for a jump that passes close by. It tells you how far before the end to drop out, and counts down to it during the jump. Quantum speeds are so high that a second's delay can be hundreds of thousands of kilometres, so expect to end up in the area and not on the spot.

#### Without telemetry

The app also reads place names from the game's log. Arriving at a station or rest stop by quantum travel, or opening your inventory at one, places you there.

### Landing approaches

An approach leads you down to a landing spot through a row of gates on the flight card, like an instrument landing. You find them under **Routes → Landing approaches**.

<img src="docs/images/card-approach.jpg" width="520" alt="The flight card on an approach: gate 2 of 5, on the path, with glide slope and course markers">

The diamond at the right shows whether you are above or below the glide slope, and the one at the bottom whether you are left or right of the path. The top line gives the heading and speed to fly.

- **Save a landing you flew:** land with telemetry connected, run `/showlocation` while still parked in the ship, and press **Save my last landing**. Run it once on the way in too if you want to share the approach.
- **Set one up:** select a place on the map, or stand where you want to land, and choose the heading, glide slope, length, hover height and speed.
- **Fly it:** press **Fly** and go to game mode. The card leads you to the first gate, and then down to touchdown. Over the pad it changes to a view from above.
- **Going around:** close to the ground and too far off the path, the card says **GO AROUND**. When you climb away it gives the height and heading you saved, then leads you back to the first gate.
- **Pass one on:** **Export** saves a file for other players, without anything from the game's telemetry.

![Setting up an approach with its heading, glide slope, length, hover height and speed](docs/images/approach-setup.jpg)

The app has no terrain heights. It says **TERRAIN UNKNOWN**, unless you are on a landing of your own, where it shows the clearance your ship measured. Keep looking outside. When the card says **POSITION ROUGH**, run `/showlocation`.

### When to slow down

<img src="docs/images/card-braking.jpg" width="520" alt="The flight card saying BEGIN DECELERATION, with the stopping distance and the distance to go">

With telemetry on, the app learns how each of your ships brakes. Fly to a place you set as destination, and once the app has seen that ship brake hard at least twice from about the same speed, the card says **BEGIN DECELERATION** in time. It shows a range, such as **Stop 4.8 km–5.3 km · to go 5.2 km**, and whether it is a good, fair or rough estimate. On a straight drop it does the same for the ground.

The game does not tell the app your thrust, mass or cargo, so a loaded ship can need more room than the card says. The cue stays off while your ship is damaged, when your position is too vague, and in air or at speeds this ship has not been seen braking in. Keep watching the ship's own instruments.

**Settings → Telemetry → Ship handling** lists what was learned about each ship: stopping distances, speeding up, touchdown speed and fuel use. You can turn learning off or make the app forget a ship. All of it stays on your computer.

## Reports from other players

### PvP and griefing reports

![Red and yellow areas on Daymar, with a warning that PvP was reported 28 km away](docs/images/pvp-map.jpg)

Press `Ctrl+Alt+P` to report PvP where you are, or `Ctrl+Alt+G` for griefing. The report uses your last `/showlocation` from the past two minutes. If there is none, or you have moved far since, the app asks you to send it. The 50 km around the spot turns red on the map and the flight card. You can also right-click a place or the ground on the map to report it there, or use the report buttons under the mouse icon at the top left of the map.

**To cancel**, choose **Cancel** on the map or press `Ctrl+Alt+N` within 10 seconds. The report is only sent after that, so nobody else sees a cancelled one. This works the same for ore finds and for reports the app makes from the game log.

When you come within 75 km of a reported area, a warning flashes red. Inside the area it asks whether the trouble is still there. Answer with `Ctrl+Alt+Y` for yes or `Ctrl+Alt+N` for no:

- One **no** turns the area yellow.
- A **no** from a second player removes it.
- A **yes** makes it red again. Without any news, an area goes after 24 hours.

<img src="docs/images/card-pvp.jpg" width="520" alt="The flight card with a red ring and the warning PVP REPORTED HERE">

**No names:** a report never says who did it. You can't add a name, and the app never sends one.

When the game log says another player killed you, the app reports the area for you, without the name. It uses your last `/showlocation` from the two minutes before. If there is none, right-click the map where it happened within 10 minutes and choose **Report PvP**. The name stays on your own computer, under **Players who killed you**, and the app uses it only to warn you when that player turns up in your log again.

**What it can't do:** the game does not tell other programs which players are near you, so the app cannot warn you every time a player who killed you is around. The log also does not always name your killer, above all on foot where there is no law. You can still report those attacks with the shortcut.

**Reports are shared with players on your shard.** Confirm your shard under **Filters → PvP and griefing** first. The app offers the one your game log names, or you can type it: the console command `r_displayinfo 2` shows it in the game. Without it you get no reports from others, and yours wait on your computer. When you join another shard, the app asks again. Nobody is told which shard a report is from. Players with version 0.6.0 or older only get reports from each other.

Reports hold the place, the time and the kind of attack. No player's name is ever sent, neither yours nor anyone else's. Turn off **Share my reports with other players** to keep yours on your computer.

The reports are under **Filters → PvP and griefing**. To turn off the heatmap, the warnings or the sharing, each on its own, open **Settings → Reports**. An agreed fight counts too, so use **Undo last report** to take that report back.

### Ore finds

![Quartz finds on Daymar as patches from blue to red](docs/images/ore-map.jpg)

Choose an ore under **Filters → Ore map**. When you find it, press `Ctrl+Alt+O` to log it where you are. `Ctrl+Alt+I` changes to the next ore. The app needs a `/showlocation` from the last 20 seconds, near the ground, and waits a minute for you to send one. To add a find somewhere else, right-click the ground on the map and choose **Add ore find here**.

The map keeps two sources apart:

- **Rings and percentages** come from the Star Citizen Wiki. They say that a world has the ore, but not where.
- **Shaded patches** come from players, from blue for one find to red for several close together. White dots are your finds and pink dots are other players'. Finds from an earlier game version are fainter, and shared finds end after 180 days.

Patches show where people have looked as much as where the ore is, so a world with few patches can still have plenty.

**On Nyx I**, the app can't place other players' finds yet, because it doesn't know how that planet turns. It collects them and shows how many there are.

**The finds you log are shared with everyone who uses the app.** They hold the ore, the place, the time and the game version, but not your name. Turn off **Share the finds I log** to keep new ones on your computer. **Undo last** and **Clear** also take shared finds back. Finds you logged before sharing existed are never sent.

## Missions

![The Missions window with a mission of your own and two from other players](docs/images/missions.jpg)

Ask other players on your shard for escort pilots and gunners, or fly for someone who asked. Open **Missions** and confirm your shard.

1. **Ask:** say how many escort pilots and gunners you need, for how long, and the expected pay for each player in aUEC. A mission can stay up for a week at most.
2. **Accept:** choose a place in a mission. The app asks whether you want to share your in-game handle. Type it to share it, or accept without one.
3. **Start:** the mission giver starts it, also before every place is taken. Only now can they see the handles that were shared, to send invites in the game. The others see your handle only if you allowed that too.
4. **Close:** the handles are deleted. Everyone who flew is asked whether they were paid, and to rate the mission giver.

Nobody else sees your rating. The app shows it to you when the same player asks for help again. If nobody shares a handle, the mission works the same, and you find each other in the game.

Pay is in-game money only, and you pay it in the game. RSI's terms forbid in-game work for real money. The app can't check who a player is or that anyone pays.

## Group operations

### Operations

![An operation on Daymar with three colored routes, and the callsigns assigned to each](docs/images/operation-routes.jpg)

Plan something with a group under **Operations → New operation**. Give it a name, a start time and a briefing, then:

- **People:** add callsigns, roles (commander, scout, escort, miner, hauler, medic, surveyor) and tasks.
- **Points:** right-click the map and choose **Add to** your operation for a rally point, destination, hazard or note.
- **Routes:** hold `Shift` and drag with the left mouse button from one point on the map to another. Places on the map work as points too. Where you let go on empty ground or in space, you get a new destination. Drag on from the last stop to make the route longer, or press **Adding stops** first to start a separate one. `Esc` cancels. Click the callsigns under the route to assign as many people as you like.
- **Survey sectors:** split a planet or moon into parts of exactly the same size, and give each to someone.
- **Area and formation:** draw the area of the operation around a point on the map, and note how far apart ships should fly.

**Export file** saves the plan for your group, and **Copy as text** gives you a briefing to paste in a chat. Members choose **Open a file**, then who they are. **Follow route** leads them along its stops. The map marks their own sectors and routes in green, and the app says when they come close to a point, enter their sector or leave the area.

The file holds only what you see in the plan.

**Live sessions.** One player hosts the operation from their own PC with **Host this operation**, and sends the invite code to the group. The others paste it under **Join a live session**, and the host lets each of them in. The group then sees changes to the plan, statuses, calls for help, and hazards or deposits that members add from the right-click menu.

- **Your position is private** until you tick **Share my position with the group**. Then each `/showlocation` goes to the group and is forgotten after 15 minutes. Positions from telemetry are never sent, because the game's terms keep telemetry on your own PC.
- **Everything is encrypted**, and no server is involved. The host sees the IP address of everyone who joins, and they see the host's. The invite code contains the host's address, so only send it to people you trust.
- **Reaching the host:** the app can ask the host's router to open a port (UPnP). You can also open a TCP port by hand, or use the same network or a private network app. The app closes the port when the session ends. If the PC crashes first, it closes it the next time you start the app. Windows may ask the host to allow the app. Some internet providers share one address between customers, and then someone else has to host.
- **The session ends** when the host ends it, 2 minutes after the host is gone, or after 12 hours. Everyone keeps the plan.

## Expeditions

![The first stage of the example expedition, with its goal marked on the map](docs/images/expeditions.jpg)

An expedition is an adventure that one player writes and others play in the game: go somewhere, recognize a rock from a photo, work out coordinates, find a cave. Players see each stage only once they completed the one before it. Everything happens inside Citizen-Navigator. The game gets no input from it.

Open **Expeditions** and choose **Try the example** to play "The Lost Surveyor" on Daymar. It has five stages, an optional visit at night and two endings.

### Play one

Choose **Open a file**, then **Start the expedition**. Some begin at a starting location, which the map shows.

- **Stages you have to reach** complete by themselves when you are there. That works with game telemetry, or with a `/showlocation` on the spot.
- **Hidden destinations** are not on the map. You get a search area, or only the story and its clues.
- **Coordinates:** type the latitude and longitude, or right-click the ground and choose **This is the place**.
- **Clues** come one at a time, when you ask for them. The result at the end counts them.
- **It doesn't register** marks a stage done by hand, for example on worlds whose rotation is not known yet. The result counts that too.

### Create your own

Choose **Create an expedition**. Then add:

- **An introduction and one or more endings.**
- **Starting locations,** if it should begin somewhere.
- **Stages,** in order. For each one you choose what completes it: reach a place, work out coordinates, answer a question, do something the [journal](#discovery-journal) counts, or let the player mark it done.
- **Conditions,** such as only at night, only on foot, or a time limit. You can also describe hazards in your own words.
- **Clues and photos.** Photos are made smaller, and details such as the date or your camera are removed.
- **Optional stages,** which open together with the stage above them. You can ask for a number of them before the ending.
- **Choices,** which lead to different stages or endings.

To set a place, choose **Pick on the map** and right-click it, or use your last `/showlocation`. **Test it** plays the expedition as others will see it. **Export file** saves it, so you can send it to other players.

The file holds your story, your photos and the places you chose. It never holds telemetry or your progress. Its contents are packed so that nobody spoils the story by accident, but someone who really wants to can still unpack them.

## Your flights and travels

### Discovery journal

![Daymar with only the explored ground showing and the rest covered by dark fog, beside the journal with its totals and explored worlds](docs/images/journal.jpg)

The **Journal** keeps a record of your travels: worlds and places you visited, first arrivals, distance, highest and lowest ground, longest flight, landings, sunrises and sunsets. It also lists places you were at that the map does not have yet. A wipe of the game does not touch it.

- **Explorer mode** is on from the start. Fog covers ground you have not explored, so nothing of the land shows. Ground that other players put on a shared map is covered in dark teal, and your own places waiting for approval are yellow dots. Places on planets and moons appear once you have been there, and ore zones show only on explored ground. Stations, Lagrange points, jump points and other places in space that the game's own map shows are always visible, and so is what you selected, bookmarked or put on your route. Turn on **Known places** to show the rest, or **Hide fog** to switch explorer mode off. Worlds whose rotation is not known yet, such as Nyx I, stay in fog.
- **Settings:** the cog in the journal opens a page with all its switches.
- **Discover places yourself:** in the journal’s settings, switch off **Discover places automatically when I visit them**. Then you add places to the map with **Mark as discovered** in their details or right-click menu, or with **Add the place where I am**. What you discovered before stays.
- **Goals:** set objectives for yourself, such as worlds to land on, a distance to travel or something of your own. The journal ticks them off as you play and shows what you gained.
- **Your data:** the same page switches recording off, saves a backup, restores one, or deletes everything. You can also choose to keep your last 20 flights for replay. That is off until you turn it on.

The journal stays on your computer and is never sent. Distances, heights, landings and flights need the game's telemetry. Without it, `/showlocation` still records worlds, nearby places and explored ground.

### Notes and mission notes

![The notes page of the journal, with a mission note that counts what was gathered](docs/images/notes.jpg)

**Journal → Notes** keeps your notes on places and missions.

- **Places:** write a note under **Notes** in the details of any place. The list takes you there or sets a route.
- **Groups:** **New group** makes a group that folds open and closed. Choose it on a note to move the note there.
- **Mission notes:** when you accept a mission in the game, the app asks on the map whether to keep a note for it. The note holds the requirements the game names and your progress, also after you drop the mission or close the game. Pick the mission up again, and the same note goes on.
- **Counting:** count by hand what you gather, because the game only counts what you hand in. Add what the game does not name under **Edit**.
- **Your own lists:** **New list** makes a list without a mission.

**Journal → Settings** has a switch for all mission notes, and one for the question.

### Field guide

![The field guide of Daymar, with its entries marked on the globe](docs/images/field-guide.jpg)

The journal records where you have been. **Journal → Field guide** is for what you found there. Every world gets its own guide, with chapters for geological formations, flora, fauna, weather, atmospheric conditions, minerals, unusual phenomena, archaeological sites, derelict structures and scenic locations.

- **Write an entry:** press **New entry**, or right-click the ground or a place on the map and choose **Describe in my field guide**. The app fills in the date, the game build and where you are, as far as it knows them. You can change all of it.
- **Add photos:** choose, drop or paste up to 24 screenshots for each entry. The app keeps its own copies, so you can move or delete the originals.
- **Give it a position:** use your last `/showlocation`, a place, or a point you pick on the map. Each entry says where its position came from.
- **Keep its history:** press **Seen again** or **No longer there** when you come back. After a new version of the game, the entry says that you have not checked it there yet.
- **Find it again:** search everything you wrote, show one category, open an entry from its marker on the map, or set a route to it.
- **See what is left:** each world shows its empty chapters and the places from your journal that you have not described.
- **Backup** saves one file with all entries and photos. Restoring adds to your guide and keeps the newer version of an entry that is in both.

The field guide stays on your computer and is never sent.

### Flight recording and replay

![A replay of a flight over Daymar, with a timeline and graphs of speed and altitude that show where the recording paused](docs/images/flight-replay.jpg)

Watch a flight again in 3D. Open **Journal → Replays**. There is a demonstration flight, so you can try it before you have flown.

To record a flight, press **Save this flight so far** under **Settings → Telemetry → Recordings & history**. Recordings stay on your computer.

<img src="docs/images/saved-flights.jpg" width="560" alt="A list of flights in the journal, with Replay and Recap beside each">

- **Flights to watch:** the flight you are on, flights you saved, and your last 20 flights if you turn on **Keep whole flights for replay** in the journal’s settings. Flights need the game's telemetry.
- **Where you were:** the game gives an exact position only through `/showlocation`. For the rest, the replay works out a likely path from the places you stood at, your jumps, and your speed, heading and altitude. It is marked **Worked out afterwards**, with how far out it may be.
- **Waiting:** long waits on a pad are skipped while a flight plays. Move the time by hand to see them.
- **Cameras:** chase, orbit, ground and cockpit (keys `1` to `4`). Drag to turn and scroll to move closer or away.
- **Time:** drag along the timeline or a graph, press `Space` to pause, use the arrow keys for 5 seconds (1 with `Shift`), and pick a speed from ¼× to 60×. For a closer look at a crash, set **Timeline** to 30 seconds.
- **Recap:** the app picks the takeoff, landings, quantum travel, arrivals, damage and top speed, and cuts them into a short film with titles, as in the picture below.
- **Save movie** makes a WebM video of the recap or of your view. It is made on your computer and goes to your downloads. Nothing is sent.

![The recap of a flight arriving at Hurston](docs/images/replay-recap.jpg)

Green diamonds are positions the game gave you through `/showlocation`. The dashed line between them is worked out from the instruments, and the picture says how far out it may be. Where the recording paused, for example because the game or the app was closed, the timeline and graphs are hatched and say for how long. Playback skips most of a pause. Quantum travel is purple in the graphs, because speed and height mean little there. The game sends no pitch or roll, so the ship's tilt is worked out from its path. The ground shows little detail up close, so a grid shows how fast you move over it.

### Photo planner

![The photo planner on Daymar: the light on the globe, the view with the sun behind a mountain, and the time slider](docs/images/photo-planner.jpg)

Plan a picture by its light. Right-click the ground on the map and choose **Plan a photo here**, or select a planet or moon and choose **Journal → Photos → New plan**.

- **Time slider:** drag it, or press play, and watch the light move over the globe. Golden and blue hour are colored.
- **Where to stand:** choose a subject, and the app finds places with the sun behind it, beside it or behind you. Give its height to time the sun at the top.
- **View from the camera:** shows the sun, the planets and moons, and your subject. Drag it to turn. Directions and sizes are true, but colors are not.
- **In the sky:** when planets and moons rise and set, and when they or the sun line up with your view.
- **Save plan** keeps the place, the direction and when to be there. The list shows when the light returns next. Plans stay on your computer.

The planner lists what is not certain. It has no terrain heights, so hills can hide the sun sooner than it says. On the map the worlds turn but don't move around their star, so the same sky returns every turn. For Nyx I it can't give clock times, and for Nyx II, Nyx III, Delamar and Fuego it predicts nothing, because their rotation is not known. The times have not been checked in the game yet.

## Adding to the map

### Markers

Select the pin on the map to mark where you are, or right-click the ground to mark that point. Your markers are under **Bookmarks**.

### Missing locations

Found a place that is not on the map? Stand there, send `/showlocation`, and choose **Bookmarks → Missing locations → Submit my position**. Give it a name and say what it is. You can also right-click the ground on the map, which is less exact.

The place is checked before anyone else sees it. Once it is approved, it appears on everyone's map, usually within six hours. The same list shows whether yours is waiting, on the map or not added. You can send 10 places a day.

On a world where the app does not know yet how it turns, such as Nyx I, a place you measured with `/showlocation` has to wait until it does.

### Caves and interiors

![A cave with measured and sketched passages, and the way back to the entrance](docs/images/cave.jpg)

The map ends at a cave's entrance. Under **Caves** you can draw the inside yourself: passages, tunnels, crawlspaces, climbs and shafts on as many levels as you need, with entrances, exits, intersections and hazards. You can also right-click a cave or building on the map and choose **Map the inside**. These maps stay on your computer.

- **Breadcrumbs:** in the game, press `Ctrl+Alt+B` at each spot you want to remember, and `Ctrl+Alt+V` each time you go back one. The next breadcrumb after that starts a new branch. The app only knows where you are from these presses, so it can't follow you by itself.
- **Way back:** the steps to the nearest way out, with the distances, turns and hazards you recorded. Mark a drop as **One way only** and it never leads you back up it. The route diagram shows every branch.
- **Measurements:** give a passage a distance, a direction and how far it goes up or down. You can also enter the direction as a turn, such as 3 o'clock, from the way you came in.
- **Sketches and photos:** draw walls and water by hand, put a sketch or screenshot under the map to draw over, and add photos to a point. Set a picture's size from two spots you know the distance between.
- **Side view** shows the shafts and how deep each point is.

Every point shows how sure it is, by its shape as well as its color:

| Mark | Meaning |
| --- | --- |
| **Confirmed**, green diamond | You used `/showlocation` there, or it is an entrance the map has a position for |
| **Measured**, blue, solid line | Worked out from the distances and directions you entered, with a guess of how far off it may be |
| **Sketched**, yellow, dashed line | Drawn by hand, only roughly right |

A point only becomes measured when an unbroken chain of measurements leads to it. If you measured a way round that does not meet, the app says by how much. Two confirmed points show where north is on your map.

**Save as a file to share** gives other players your map with its confirmed positions, but never the spot you are at. Your pictures are left out unless you choose to add them.

### Survey mode

![A flat map of part of Daymar with a painted ridge, crater, river and scrubland](docs/images/survey.jpg)

Go to a planet or moon and turn on **Survey mode** at the top of the map. The world unrolls into a flat map with its latitude, longitude and orbital markers. Turn it off to go back to the globe, which then faces the same ground. In explorer mode the flat map has no fog, but places you have not discovered stay hidden here too.

- **Place** puts a location on the map: click the ground, type a latitude and longitude, use your last `/showlocation`, or give the distances the game shows to three orbital markers. Save it as your own marker, move one of your markers there, or submit it for everyone's map.
- **Measure** gives distances, headings and areas over the ground.
- **Picture** lays your own screenshot over the map, so that you can trace it. See [below](#trace-your-own-screenshots).
- **Trace** turns outlines into ground: a **Coastline** with sea on one side, a **Lake**, **Mountains** along a crest, or a **Biome area**. Click the points or hold the mouse button and draw, then press `Enter`. It also works without a picture.
- **Biome** paints 31 kinds of ground, starting with the ones of the world you are on, in the colors of its surface map. Hurston has its six biomes: Acidic, Desert, Trash, Strip Mined, Savannah and Polluted Coast. Each has its own surface, such as tree crowns, dunes or cracked ice, and it replaces the ground that was there. Water gets shallows and a beach, and steep ground shows bare rock. **Blend** sets how far the colors fade into the ground next to it, and **Edge roughness** makes that border more broken and less faded. Water keeps a shore. With **Follow the terrain** on, water stays low, plants stop at high ridges and snow stays high. It follows terrain that is already shaped, so shape the land first and paint after. **Hue variation**, **Brightness variation** and **Patch size** keep large areas from looking flat. Every player sees the same patches.
- **Terrain** raises, lowers, smooths and shapes the ground. The buttons at the top, such as **Mountains** or **Canyon**, set up a brush for the land of that world. The brushes reshape the relief that the map already has, and light and shadow come from the result. **Raise**, **Lower**, **Ridge** and **Escarpment** leave soft slopes that run out into the land, and **Gullies** sets how deep the furrows down their sides are. **Escarpment** also sinks the ground on one side of the stroke, for one half of a crater rim or a cliff above a basin. **Level to**, **Smooth**, **Flatten** and **Erode** wear the map's own relief down, and **Restore** brings it back. That relief is worked out from the surface picture and is not measured. Contour lines are under **Terrain view**.
- **Generated bumps**, in the survey panel, is off at the start. Turn it on to also shade fine roughness that the app makes up. They are not measured. It also changes surveyed worlds on the globe and the flight card, and the Nyx I atlas.
- The suggestions come from the Star Citizen Wiki and the Alpha 5.0 patch notes. The panel says when a world's ground is only partly confirmed or not confirmed. You can use every biome and brush on every world.
- **Objects** puts down landing pads, buildings, wrecks, rocks, rock slabs, rock spires and trees, drawn from above and to scale. Drag rocks, slabs, spires and trees to leave a trail of them. Click an object to move, turn or resize it.

Zoom in to paint with a brush as small as 1 m. What you paint stays sharp at every zoom.

Details you draw line up with each other to a few centimeters. A position from `/showlocation` is less exact, because worlds turn: on Hurston, one second of difference between your PC's clock and the game moves it by up to 700 m.

What you paint also shows on the globe and the flight card. It stays on your computer until you share it. **Export** saves it as a file that another player can **Import**.

**Share with all players** sends your edits in. They are checked first, and then become part of the map everyone sees. No name is sent. Under **Look → Shared map** you can hide the players' map or pick an older version of it.

#### Trace your own screenshots

1. Under **Picture**, choose **Import a screenshot**. Use the whole picture, not cut off.
2. Click something in the picture that you can also find on the map, such as a crater or an outpost. Then click the same place on the map, or choose it from the list. Do this for at least three landmarks, spread over the picture.
3. The app works out where the picture was taken from and lays it over the ground. It says how far off it may be. Three landmarks always fit, so only a fourth one can check them. If a landmark looks wrong, the list says which.
4. Set the **Opacity**, or slide **Compare with the map** to see the map with and without the picture.
5. Choose **Trace it**, draw the outlines and select **Add to my map**.

The app has to know how wide the camera sees. If you don't know the field of view of your screenshot, mark five landmarks and turn on **Work it out**. You can line up several pictures of one world.

Pictures stay on your PC. They are not part of exported or shared maps, which hold only what you drew. Pictures bent by a lens are not straightened, and several pictures are not joined into one.

## Settings and shortcuts

Every block in the settings starts closed. Select its heading to open it, and point at the small **i** for an explanation.

### Update your position with one press

Press `Ctrl+Alt+L`, or the target button at the left of the map, and the app types `/showlocation` in the game's chat for you. One press sends it once. The app never sends it by itself, because the game's terms only allow commands that you start.

- Let go of all other keys, and close any chat message you are typing first.
- If the game does not answer, the app tells you. The game's chat may then still be open and take every key you press. Press `Esc` in the game to close it.

### Sharper planets

The app draws simple planets at first. Under **Settings → Map → Optional downloads** you can install detailed surface maps made by [VerseGuide](https://verseguide.com/tools/textures).

### App updates

![The app asking whether to update](docs/images/update.png)

The app looks for a newer version on GitHub when it starts, and asks before installing it. If you say yes, it downloads the new version, checks that the file is intact, closes, replaces its own files and opens again. Your settings and markers are kept. If something goes wrong, the old version is put back.

To check at any time, or to turn this off, open **Settings → App → App updates**.

### Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+N` | Game mode on or off |
| `Ctrl+Shift+M` | Show or hide the app |
| `Ctrl+Alt+L` | Send `/showlocation` in chat |
| `Ctrl+Shift+J` | Follow your position |
| `Ctrl+Shift+T` | Keep the window on top |
| `Ctrl+Shift+H` | Window frame on or off |
| `Ctrl+Shift+B` | Map background on or off |
| `Ctrl+Alt+Page Up` / `Page Down` | Zoom the flight card's map |
| `Ctrl+Alt+Home` | Reset that zoom |
| `Ctrl+Alt+O` | Save the chosen ore where you are |
| `Ctrl+Alt+I` | Choose the next ore |
| `Ctrl+Alt+P` | Report PvP where you are |
| `Ctrl+Alt+G` | Report griefing where you are |
| `Ctrl+Alt+Y` / `Ctrl+Alt+N` | Answer whether an attack is still going on |
| `Ctrl+Alt+N` | Cancel the report or ore find you just made |
| `Ctrl+Alt+B` | Drop a breadcrumb in your cave map |
| `Ctrl+Alt+V` | Go back one breadcrumb |
| `Ctrl+Alt+S` | Switch the seatbelt sign for passengers |
| `Ctrl+Alt+F` | Open or close the list of passenger flights |

Change them under **Settings → Hotkeys**. While Star Citizen is in front, the app checks only whether these keys are down. It keeps no record of what you type and changes nothing in the game.

## How your position is calculated

Your position starts from the coordinates the game gives you with `/showlocation`. The app does not guess them. It converts them to a place on a turning planet, and estimates your movement until the next reading.

### 1. Find the planet or moon

The game gives a point $P = (x, y, z)$ in metres, measured from the centre of the star system. You are near a planet or moon with centre $C$ when

```math
\lVert P - C \rVert \le 3\,R_{OM}
```

where $R_{OM}$ is the distance of its orbital markers from its centre. If several match, the smallest is used, so a moon wins over its planet.

### 2. Allow for its rotation

Planets and moons turn, so a fixed place on the ground has changing coordinates. With a day of $H$ hours, the angle turned at time $t$ is

```math
\theta(t) = \left( \theta_0 + \frac{360^\circ}{3600\,H}\,(t - t_0) \right) \bmod 360^\circ
```

where $t$ is in seconds, $t_0$ is 1 January 2020 00:00 UTC, and $\theta_0$ is the known angle of that world at $t_0$. Turning your point back by that angle gives your position on the ground, in kilometres:

```math
L = \frac{1}{1000}
\begin{bmatrix} \cos\theta & \sin\theta & 0 \\ -\sin\theta & \cos\theta & 0 \\ 0 & 0 & 1 \end{bmatrix}
(P - C)
```

### 3. Latitude, longitude and height

With $L = (L_x, L_y, L_z)$, $r = \lVert L \rVert$ and the world's mean radius $R$:

```math
\text{lat} = \arcsin\frac{L_z}{r} \qquad
\text{lon} = -\mathrm{atan2}(L_x, L_y) \qquad
\text{height} = r - R
```

### 4. Distance and bearing

The straight distance to a target $T$ is $d = \lVert T - P \rVert$. Over the ground, from latitude $\varphi_1$ to $\varphi_2$ with longitude difference $\Delta\lambda$, the distance $s$ and compass bearing $\beta$ are

```math
s = 2R \arcsin\sqrt{ \sin^2\frac{\varphi_2 - \varphi_1}{2} + \cos\varphi_1 \cos\varphi_2 \sin^2\frac{\Delta\lambda}{2} }
```

```math
\beta = \mathrm{atan2}\left( \sin\Delta\lambda\,\cos\varphi_2,\; \cos\varphi_1 \sin\varphi_2 - \sin\varphi_1 \cos\varphi_2 \cos\Delta\lambda \right)
```

### 5. Follow you between readings

With telemetry, the app moves your last position along the curve of the world, using your speed $v$, climb rate $c$ and compass heading $h$. For a short time $\Delta t$, with $\hat u = L / r$ pointing up and $\hat n$ and $\hat e$ pointing north and east:

```math
\alpha = \frac{\sqrt{v^2 - c^2}\;\Delta t}{1000\,r}
```

```math
\hat u' = \hat u \cos\alpha + (\hat n \cos h + \hat e \sin h)\sin\alpha
\qquad
L' = r'\,\hat u'
```

In a turn, $h$ is the heading halfway between the last two readings. The new distance from the centre, $r'$, combines the climb rate with the change in the game's altitude reading. Steps 2 and 1 in reverse then turn $L'$ back into map coordinates:

```math
P' = C + 1000
\begin{bmatrix} \cos\theta & -\sin\theta & 0 \\ \sin\theta & \cos\theta & 0 \\ 0 & 0 & 1 \end{bmatrix}
L'
```

### 6. Quantum travel

During a jump of total length $D$ from $S$ to $E$, the game reports the distance $d_{left}$ still to go:

```math
P = S + (E - S)\left(1 - \frac{d_{left}}{D}\right)
```

This assumes a straight jump, so it is an estimate until you arrive.

### Worked example

For the reading `x:-18930375930 y:-2610052233 z:221490` at 1 January 2026 00:00 UTC, the app finds:

| Step | Result |
| --- | --- |
| Nearest world | Daymar, radius 295 km, day 2.48 hours |
| Rotation $\theta$ | 82.58° |
| Position on Daymar | (126.764, −148.487, 221.490) km |
| Latitude, longitude | 48.605°, −139.512° |
| Height above mean radius | 0.254 km |
| To Bountiful Harvest Hydroponics | 503.7 km straight, 603.2 km over the ground, bearing 183.5° |

That point is Shubin Mining Facility SCD-1 in the map data.

### How accurate is it?

- **Right after `/showlocation`**, your position is the game's own coordinates, not an estimate.
- **The conversion adds almost no error.** Converting all 2,113 mapped places on or around planets and moons to game coordinates and back moved none by more than 0.00001 metres. This checks the maths, not the map data.
- **The rotation agrees with another tool.** For four cities and outposts, the sun's direction is within 1° and local time within 0.05 hours of the results from [VerseTime](https://github.com/dydrmr/VerseTime)'s formulas and data.
- **Between readings, it is an estimate.** Sideways drift and sharp turns add error, which grows until the next `/showlocation`. The app shows a circle for how far off it may be. That circle is a guide, not a guarantee.
- **Nothing here has been measured across many real flights**, so there is no typical error to quote. You can test it on your own flights with **Settings → Telemetry → Flight recorder**, which compares estimates with real readings.

Place locations come from community data, and a game patch can move things.

The app tells you how it knows your position:

| Label | Meaning |
| --- | --- |
| **FIXED** | Fresh coordinates from the game |
| **TRACKING** | Followed by telemetry since the last coordinates |
| **ESTIMATED** | The same, with more possible error |
| **QUANTUM** | Worked out from the distance left in a jump |
| **APPROXIMATE** | Only the name of the place is known |
| **LAST KNOWN** | An older position, no longer updated |
| **LOST** | Not enough information. Use `/showlocation` |

The code is in [frames.ts](src/nav/frames.ts), [telemetry.ts](src/nav/telemetry.ts) and [liveNav.ts](src/nav/liveNav.ts).

## Safety and privacy

Citizen-Navigator does not change game files, read the game's memory, or inject anything into the game. It uses:

| Source | Used for |
| --- | --- |
| The clipboard, after `/showlocation` | Your coordinates |
| Star Citizen's own game telemetry, on your computer only | Flight readings and place names |
| The game's log file, `Game.log` | Place names, your quantum route, your shard, and who killed you |

`Ctrl+Alt+L` presses keys in the game's chat as you would, once for each press. If you prefer not to use that, type the command yourself.

Your position, markers, notes and progress in [expeditions](#expeditions) stay on your computer. An expedition you export holds only what you wrote and the places you chose for it. What you share uses only positions from `/showlocation` and points you pick on the map. Positions worked out from telemetry are never sent, because the game's terms keep telemetry on your own computer. [PvP and griefing reports](#pvp-and-griefing-reports) are shared unless you turn that off: when you report an attack, or answer whether one is still going on, the app sends that place and a random number that stands for your copy of the app, but no player's name. It also fetches the latest reports while it is open. To match you with players on your [shard](#pvp-and-griefing-reports), it sends a scrambled form of the shard's name, once you have confirmed it. Shard names follow a pattern, so someone with access to the service could work out which one it is. [Missions](#missions) use another random number. The service keeps what you wrote and, if you typed it, your handle until the mission closes, and nothing about a mission for longer than a week. Ratings stay for a year. [Ore finds](#ore-finds) work the same way, with their own switch and a different random number. If you share a [landing approach](#landing-approaches), the app sends its name, your notes, the ship size, the landing spot, the gates and the day, with another random number and nothing from telemetry. Votes on approaches use the same number. If you submit a [missing location](#missing-locations), the app sends its name, your notes, the position and the time, with another random number. The app also goes online to check GitHub for a newer version, to look up a place you select on the [Star Citizen Wiki](https://starcitizen.tools), and to download planet maps if you ask for them. Your telemetry passphrase is saved encrypted for your Windows account.

## FAQ

### How many passengers can my ship carry?

This is about the virtual [passenger flights](#passenger-flights). Three things count, and the lowest one decides:

- **Your ship:** one passenger for each real seat, in a troop bay, on a jump seat or in the lounge. The crew's seats, beds and the floor of the hold don't count. When a ship has several rooms with seats, only the largest counts, because the same people use them all. Small ships with a cabin to walk into, like most starter ships, take 1 passenger.
- **Your rank:** Cadet 4, Trainee 6, Second Officer 10, First Officer 20, Senior First Officer 40 and Captain 56, which fills every ship.
- **Outposts:** flights to or from one take 6 people at most.

Some common ships:

| Ship | Most passengers |
| --- | --- |
| Avenger Titan | 1\* |
| Cutter | 1\* |
| C8 Pisces | 2 |
| Corsair | 4\* |
| Cutlass Black | 4\* |
| Constellation Mk IV Taurus | 5\* |
| Constellation Mk V Centaurus | 5 |
| Carrack | 6\* |
| C2 Hercules Starlifter | 6\* |
| Freelancer | 6\* |
| MPUV Personnel | 8 |
| M2 Hercules Starlifter | 12 |
| Zeus Mk II CL | 15\* |
| 600i (both kinds) | 17\* |
| Valkyrie | 20 |
| Ironclad | 40\* |
| 890 Jump | 56 |

<details>
<summary><b>All ships with room for passengers</b></summary>

<!-- ship list -->

| Maker | Ships and the most passengers they carry |
| --- | --- |
| Aegis | Avenger Stalker **1**\* · Avenger Titan **1**\* · Avenger Titan Renegade **1**\* · Avenger Warlock **1**\* · Hammerhead **8**\* · Idris-M **24**\* · Idris-P **24**\* · Javelin **40**\* · Reclaimer **6**\* · Redeemer **2**\* · Retaliator **2**\* · Tiburon **8**\* · Vanguard Harbinger **1**\* · Vanguard Hoplite **8** · Vanguard Sentinel **1**\* · Vanguard Warden **1**\* |
| Anvil | Asgard **16**\* · C8 Pisces **2** · C8X Pisces Expedition **2** · Carrack **6**\* · Liberator **16** · Paladin **2**\* · Terrapin **1**\* · Terrapin Medic **1**\* · Valkyrie **20** |
| Argo | MOLE **2**\* · MOTH **2**\* · MPUV Personnel **8** · RAFT **2**\* · SRV **2**\* |
| Consolidated Outland | Mustang Beta **1**\* · Nomad **1**\* |
| Crusader | A1 Spirit **1**\* · A2 Hercules Starlifter **4**\* · C1 Spirit **2**\* · C2 Hercules Starlifter **6**\* · Intrepid **1**\* · M2 Hercules Starlifter **12** · Mercury Star Runner **6**\* |
| Drake | Caterpillar **4**\* · Clipper **1**\* · Command Module **10** · Corsair **4**\* · Cutlass Black **4**\* · Cutlass Blue **2**\* · Cutlass Red **2**\* · Cutlass Steel **18** · Cutter **1**\* · Cutter Rambler **1**\* · Cutter Scout **1**\* · Herald **1**\* · Ironclad **40**\* · Ironclad Assault **24** · Vulture **1**\* |
| Esperia | Prowler **16** · Prowler Utility **3** |
| Gatac | Hyun **1**\* · Railen **4**\* · Syulen **1**\* · Tyilui **4**\* |
| Grey's Market | Shiv **1**\* |
| MISC | Fortune **1**\* · Freelancer **6**\* · Freelancer DUR **6**\* · Freelancer MAX **6**\* · Freelancer MIS **6**\* · Hull A **1**\* · Hull B **1**\* · Hull C **4**\* · Prospector **1**\* · Reliant Kore **1**\* · Reliant Mako **1**\* · Reliant Sen **1**\* · Reliant Tana **1**\* · Starfarer **6**\* · Starfarer Gemini **6**\* · Starlancer MAX **8**\* · Starlancer TAC **8** |
| Origin | 100i **1**\* · 125a **1**\* · 135c **1**\* · 300i **1**\* · 315p **1**\* · 325a **1**\* · 350r **1**\* · 400i **6**\* · 600i **17**\* · 600i Touring **17** · 890 Jump **56** |
| RSI | Apollo Medivac **4**\* · Apollo Triage **4**\* · Aurora Mk I CL **1**\* · Aurora Mk I ES **1**\* · Aurora Mk I LN **1**\* · Aurora Mk I LX **1**\* · Aurora Mk I MR **1**\* · Aurora Mk I SE **1**\* · Aurora Mk II **1**\* · Constellation Mk IV Andromeda **5**\* · Constellation Mk IV Aquila **5**\* · Constellation Mk IV Phoenix **6** · Constellation Mk IV Taurus **5**\* · Constellation Mk V Centaurus **5** · Galaxy **6**\* · Galaxy (cargo module) **6**\* · Galaxy (medical module) **6**\* · Hermes **4**\* · Perseus **6**\* · Polaris **12**\* · Zeus Mk II CL **15**\* · Zeus Mk II ES **10**\* |
| Vanduul | Mauler Destroyer **8**\* |

<!-- end of ship list -->

Numbers with a \* are our own estimates, because we found no count of the seats. Ships that are not in the list carry nobody. Special editions carry as many as the normal ship. The other numbers come from the ships' descriptions, the Star Citizen Wiki and players. Have you counted the seats in your ship? [Tell us](https://github.com/DayMan84/Citizen-Navigator/issues).

</details>

## Help

| Problem | Try this |
| --- | --- |
| The app is hidden behind the game | Set the game to borderless or windowed mode |
| Your keys do nothing in the game after `/showlocation` | The game's chat is still open. Press `Esc` in the game |
| You are not on the map | Send `/showlocation` again, and check that the right star system is open |
| You can't click the flight card | That is how game mode works. Press `Ctrl+Shift+N` to go back to the map |
| A shortcut does nothing | Another program may use it. Change it under **Settings → Hotkeys** |
| No shortcut works in the game | If the RSI Launcher runs as administrator, start Citizen-Navigator as administrator too, or start the launcher without it |
| The map is slow | Turn off **Volumetric clouds** and **Surface relief** under **Settings → Map** |
| There are no zone icons | They need game telemetry. Connect it under **Settings → Telemetry** |
| An update won't install | Windows may not let the app change its folder. Move the folder to Documents, or download the new version yourself |
| Telemetry won't connect | Check that Game Telemetry is on in the game, and enter the passphrase again |

Still stuck? [Open an issue](https://github.com/DayMan84/Citizen-Navigator/issues).

## Credits

Map data from [starmap.space](https://starmap.space) and [Valalol / Project Jericho](https://github.com/Valalol/Star-Citizen-Navigation). Places on Nyx I from [Quantum](https://github.com/Sammmy1036/Quantum). The land on Nyx I is our own drawing, with VMXEO's map of the planet as the visual reference. Ship and quantum drive data from the [Star Citizen Wiki API](https://api.star-citizen.wiki). Ore data from [Star Compendium](https://star-compendium.com) and the [Star Citizen Wiki API](https://api.star-citizen.wiki). Sun position data from [VerseTime](https://github.com/dydrmr/VerseTime). Optional planet maps from [VerseGuide](https://verseguide.com/tools/textures). Sky images: NASA/JPL-Caltech (SPHEREx). Cabin sounds from Freesound, both CC0: [A320 tri-tone chime](https://freesound.org/people/Blizzard_An225/sounds/785375/) by Blizzard_An225 and [chime](https://freesound.org/people/Shamrock132/sounds/245851/) by Shamrock132. The flight attendant is an AI voice, made by DayMan84 with [ElevenLabs](https://elevenlabs.io). Those recordings are [not under the MIT license](src/sounds/crew/README.md). Also inspired by the [RSI Starmap](https://robertsspaceindustries.com/en/starmap), [SC Overlay](https://sc-overlay.subliminal.gg/) and [Lunia-UK/star-map](https://github.com/Lunia-UK/star-map).

The emblems on the flight card are our own drawings, not official logos.

This is an unofficial Star Citizen fan project. Pictures show the game Star Citizen, made by Cloud Imperium. It is not affiliated with or endorsed by Cloud Imperium Games or Roberts Space Industries.

The code is available under the [MIT License](LICENSE). To build or change the app, see the [development notes](docs/DEVELOPMENT.md).
