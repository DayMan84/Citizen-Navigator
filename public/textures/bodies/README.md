# Body albedo maps

Equirectangular surface textures for Stanton planets and moons.

## VerseGuide (recommended)

Authentic albedo/surface maps are freely available from
[VerseGuide Planet textures](https://verseguide.com/tools/textures)
(Firebase-hosted raw ZIPs with 8K equirectangular PNGs).

Fetch and resize them into this folder:

```bash
npm run textures:fetch
# or specific bodies:
npm run textures:fetch -- hurston crusader microtech
```

That writes `{id}.jpg` at 2048×1024 (north up, longitude −180°…+180°).
These smaller maps are what the overlay loads by default.

Optional 8K copies (8192×4096) are for the “8K surface maps” setting. They are
used only while the camera is close to a body, and they are not part of the
default install:

```bash
npm run textures:fetch:8k
```

That writes `8k/{id}.jpg` next to the small maps. The folder is gitignored.
Raw ZIPs are cached under `.cache/verseguide/` (gitignored).

Credit VerseGuide if you redistribute derived maps. This is an unofficial fan
project and not affiliated with CIG / RSI.

## File names

| File | Body |
|------|------|
| `hurston.jpg` | Hurston |
| `arial.jpg` | Arial |
| `aberdeen.jpg` | Aberdeen |
| `magda.jpg` | Magda |
| `ita.jpg` | Ita |
| `crusader.jpg` | Crusader |
| `cellin.jpg` | Cellin |
| `daymar.jpg` | Daymar |
| `yela.jpg` | Yela |
| `arccorp.jpg` | ArcCorp |
| `lyria.jpg` | Lyria |
| `wala.jpg` | Wala |
| `microtech.jpg` | microTech |
| `calliope.jpg` | Calliope |
| `clio.jpg` | Clio |
| `euterpe.jpg` | Euterpe |

Supported extensions (tried in order): `.jpg`, `.webp`, `.png`

## Manual drop-in

You can also drop maps here yourself (same names). Prefer albedo (no hill shade)
over surface when both exist.

## Fallback

If no file is found for a body id, the overlay uses a procedural map tuned for
that body.
