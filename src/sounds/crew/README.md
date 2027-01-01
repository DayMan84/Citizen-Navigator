# Flight attendant lines

Each folder is one attendant. A flight has one attendant from start to end, picked at random. To add another, make a folder with the same file names, as MP3. Any file may be missing: that moment is then silent.

| File | When it plays |
| --- | --- |
| `welcome` | A flight is accepted |
| `transfer` | Passengers start boarding another ship. Without it, `welcome` plays |
| `boarded` | Everyone is aboard and the seatbelt sign is still off |
| `seatbelt-on` | Everyone is aboard and the seatbelt sign is on, before take-off |
| `seatbelt-off` | The sign goes off in flight |
| `seatbelt-again` | The sign goes on in flight |
| `takeoff-no-sign` | Take-off without the sign |
| `landing-no-sign` | Landing without the sign |
| `hard-turn` | Over about 7 g for 2.5 seconds, or a hard drop from NAV to SCM, without the sign |
| `quantum` | The first quantum jump of a flight starts, unless it is a short hop |
| `quantum-next` | A later jump of the same flight starts, at least two minutes after the last announcement. Without it, `quantum-again` plays |
| `quantum-again` | It starts within two minutes of an interdiction. Without it, `quantum` plays |
| `halfway-upset` | Halfway through a jump, with passengers who are agitated or worse |
| `interdiction` | Quantum travel stops well before its end, away from any place |
| `jump` | The ship comes out of a jump point in another system |
| `approach` | Quantum travel ends near the destination |
| `hard-landing` | The ship touches down fast |
| `disembark` | The ship is down at the destination. The doors open and people leave once it starts |
| `early` | Arrived ahead of schedule, after `disembark` |
| `late` | The flight falls behind schedule |
| `air-off` | Life support is off in flight |
| `air-on` | Life support is back |
| `complaints` | The passengers have had enough and the flight has failed |
| `cabin-clear` | Everyone has left, after every third flight |
| `chat` | At most once on some flights, at a quiet moment |
| `tour-welcome` | A scenic tour is accepted. Without it, `welcome` plays |
| `sight-ahead` | A sight of the tour is about 15 km away |
| `sight-port` | The ship reaches a sight that is to be on the port side, which is left |
| `sight-starboard` | The ship reaches a sight that is to be on the starboard side, which is right |
| `sight-look` | The ship reaches a sight without a side. It also plays without `sight-port` or `sight-starboard`, and one for that very sight plays before a general one for the side |
| `pass-high` | Much too high for a sight. Only one of these five plays at each sight |
| `pass-low` | Much too low for it |
| `pass-fast` | Much too fast for it |
| `pass-slow` | Much too slow for it |
| `pass-side` | The sight is on the wrong side |
| `pass-good` | Everyone has seen the sight, with an accuracy of 80% or more |
| `pass-poor` | Everyone has seen the sight, with an accuracy below 40% |
| `tour-home` | The last sight is done and the ship can fly back |

- **More than one line for a moment:** add a number, like `chat-1.mp3` and `chat-2.mp3`. The app picks one and does not repeat the last ones.
- **A rare line:** end the name with `-rare`, like `disembark-rare.mp3`. It replaces the usual line about 1 time in 20.
- **A line for a party group:** `chat.party.mp3` is the small talk with a party group aboard, from the third flight in a row.
- **A line for one ship or system:** add its name after a dot, like `seatbelt-on.600i.mp3` or `approach.pyro.mp3`. It plays there instead of the general one. A line with such a name never plays anywhere else.
- **A line for one tour or sight:** add its name without spaces, like `sight-port.dunboro.mp3`, `sight-ahead.harperspoint.mp3` or `tour-welcome.rivers.mp3`. A part of the name is enough. `sight-look.dunboro.mp3` names no side and plays there on any side. The ship has to stay at a sight until its `sight-port`, `sight-starboard` or `sight-look` line is over, and for at least 30 seconds.

Some lines sound like an intercom and some are clear, as if the attendant stood beside you. That is on purpose, so leave the sound as it is.

`attendant-1` was made by DayMan84 with [ElevenLabs](https://elevenlabs.io), so it is an AI voice. These recordings are not covered by the MIT license of the code: their use is subject to the [ElevenLabs terms](https://elevenlabs.io/terms-of-use). Only add recordings that may be published.
