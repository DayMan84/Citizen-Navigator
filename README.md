# Citizen-Navigator

**A live map and flight card for Star Citizen that shows where you are, where you are going and how to get there.**

Citizen-Navigator is a free Windows app that sits on top of the game. It has a 3D map of the Stanton, Pyro and Nyx systems with more than 2,400 locations, and a small flight card you can keep on screen while you fly.

![The Stanton system on the map](docs/images/map-overview.png)

[Get started](#get-started) · [Pictures](#pictures) · [Using the app](#using-the-app) · [How your position is calculated](#how-your-position-is-calculated) · [Safety and privacy](#safety-and-privacy) · [Help](#help)

## What it does

- **Finds places.** Search for planets, moons, stations, outposts, caves, wrecks and more.
- **Shows your position.** See your spot on the map, with latitude, longitude and height near a planet or moon.
- **Guides you there.** Get the distance, bearing and arrival time, and plan routes with several stops and quantum jumps.
- **Stays out of the way.** Game mode shrinks the map to a flight card, and your clicks go to the game.
- **Remembers spots.** Mark a crash site, a mining spot or the weather, and add your own notes.
- **Finds ores.** Pick an ore to see which planets and moons have it and its scanner signature.
- **Tells local time.** See how long until dark or light where you are.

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

## Pictures

![Searching for a place](docs/images/search.png)

<!-- Add your pictures and GIFs to docs/images, then remove the comment marks around a line below to show it. -->

<!-- ![The flight card over the game](docs/images/flight-card.gif) -->
<!-- ![Setting a destination](docs/images/set-destination.gif) -->
<!-- ![A quantum jump on the flight card](docs/images/quantum-travel.gif) -->
<!-- ![Finding an ore](docs/images/ore-map.png) -->

## Using the app

### The map

| To do this | Do this |
| --- | --- |
| Zoom and turn | Scroll, and drag |
| Fly to something | Double-click it |
| Go back to the whole system | Select **SYS** |
| Change star system | Select **GLX** |
| See more options for a place | Right-click it |
| Measure a distance | Select the ruler, then two objects |

### Destinations and routes

Type a name in **Search** and select a result to see its details. **Start route** there makes it your destination. **+ WP** adds a place as a stop. Change the order of your stops under **Routes**. The app suggests quantum jumps along the way.

### Game mode

Press `Ctrl+Shift+N` to swap the map for the flight card, and again to go back. Change the card's size, place and readouts under **Settings → Mini Map**.

### Markers

Select the pin on the map to mark where you are, or right-click the ground to mark that point. Your markers are under **Bookmarks**.

### Automatic updates

Turn on **Settings → Navigation → Auto /showlocation** and the app types the command in chat for you while Star Citizen is the active window. It pauses while you chat. It is off until you turn it on.

### Sharper planets

The app draws simple planets at first. Under **Settings → Map → Optional downloads** you can install detailed surface maps made by [VerseGuide](https://verseguide.com/tools/textures).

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

Change them under **Settings → Overlay → Hotkeys**.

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
| The game's log file, `Game.log` | Place names and your quantum route |

`Ctrl+Alt+L` and Auto /showlocation press keys in the game's chat as you would. If you prefer not to use that, type the command yourself.

Your position, markers and notes stay on your computer. The app goes online to look up a place you select on the [Star Citizen Wiki](https://starcitizen.tools), and to download planet maps if you ask for them. Your telemetry passphrase is saved encrypted for your Windows account.

## Help

| Problem | Try this |
| --- | --- |
| The app is hidden behind the game | Set the game to borderless or windowed mode |
| You are not on the map | Send `/showlocation` again, and check that the right star system is open |
| You can't click the flight card | That is how game mode works. Press `Ctrl+Shift+N` to go back to the map |
| A shortcut does nothing | Another program may use it. Change it under **Settings → Overlay → Hotkeys** |
| The map is slow | Turn off **Volumetric clouds** and **Surface relief** under **Settings → Map** |
| Telemetry won't connect | Check that Game Telemetry is on in the game, and enter the passphrase again |

Still stuck? [Open an issue](https://github.com/DayMan84/Citizen-Navigator/issues).

## Credits

Map data from [starmap.space](https://starmap.space) and [Valalol / Project Jericho](https://github.com/Valalol/Star-Citizen-Navigation). Ore data from [Star Compendium](https://star-compendium.com) and the [Star Citizen Wiki API](https://api.star-citizen.wiki). Sun position data from [VerseTime](https://github.com/dydrmr/VerseTime). Optional planet maps from [VerseGuide](https://verseguide.com/tools/textures). Sky images: NASA/JPL-Caltech (SPHEREx). Also inspired by the [RSI Starmap](https://robertsspaceindustries.com/en/starmap), [SC Overlay](https://sc-overlay.subliminal.gg/) and [Lunia-UK/star-map](https://github.com/Lunia-UK/star-map).

This is an unofficial fan project. It is not affiliated with or endorsed by Cloud Imperium Games or Roberts Space Industries.

The code is available under the [MIT License](LICENSE). To build or change the app, see the [development notes](docs/DEVELOPMENT.md).
