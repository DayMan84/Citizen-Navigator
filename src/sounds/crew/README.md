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
| `quantum` | Quantum travel starts, unless it is a short hop |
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

- **More than one line for a moment:** add a number, like `chat-1.mp3` and `chat-2.mp3`. The app picks one and does not repeat the last ones.
- **A rare line:** end the name with `-rare`, like `disembark-rare.mp3`. It replaces the usual line about 1 time in 20.
- **A line for a party group:** `chat.party.mp3` is the small talk with a party group aboard, from the third flight in a row.
- **A line for one ship or system:** add its name after a dot, like `seatbelt-on.600i.mp3` or `approach.pyro.mp3`. It plays there instead of the general one. A line with such a name never plays anywhere else.

Some lines sound like an intercom and some are clear, as if the attendant stood beside you. That is on purpose, so leave the sound as it is.

`attendant-1` was made by DayMan84 with [ElevenLabs](https://elevenlabs.io), so it is an AI voice. These recordings are not covered by the MIT license of the code: their use is subject to the [ElevenLabs terms](https://elevenlabs.io/terms-of-use). Only add recordings that may be published.
