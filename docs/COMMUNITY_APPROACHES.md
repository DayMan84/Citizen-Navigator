# Design: approaches shared with the community

Status: **a design. Nothing here is built or deployed.** It adds tables and addresses to the live service, so it needs the map owner's yes first. Until then, players can pass approaches on as files (**Routes → Landing approaches → Export**).

## What may be shared

Section 5 of the [SDK license](https://github.com/cig-oss/starcitizen-sdk/blob/main/LICENSE) keeps telemetry on the player's device and forbids pooling it across players. So an approach for others is only made from:

- positions from /showlocation,
- places and points picked on the map,
- what the player typed: heading, slope, length, hover height, speed, missed approach, ship size, name and notes.

`shareable()` in `src/nav/approach.ts` already makes that copy and drops the rest: tracked positions, altitude, flown speeds, radar clearance, ship name and the time of day. The service checks it again and refuses an approach with an `own` part or an `estimate`. A changed app could still lie about where a point came from, which no server can see.

What follows from that:

- **No shared terrain clearance.** It comes from the radar. Shared approaches always say "Terrain unknown", and each player's own flights fill it in for them alone.
- **Ship size is chosen by the player**, never read from telemetry.
- **No automatic "landed successfully" count.** That would be telemetry too. A rating is a button the player presses.

## What the service keeps

```sql
CREATE TABLE IF NOT EXISTS approaches (
  id TEXT PRIMARY KEY, reporter TEXT NOT NULL, system TEXT NOT NULL, body TEXT, cell TEXT NOT NULL,
  data TEXT NOT NULL, state TEXT NOT NULL, saved INTEGER NOT NULL, decided INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS approaches_state ON approaches (state, system);
CREATE INDEX IF NOT EXISTS approaches_reporter ON approaches (reporter, saved);
-- One vote for each copy of the app, approach and ship size. Voting again replaces it.
CREATE TABLE IF NOT EXISTS approach_votes (
  approach TEXT NOT NULL, reporter TEXT NOT NULL, size TEXT NOT NULL, good INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (approach, reporter, size)
);
```

`data` is the approach as JSON, at most 4,000 letters. An approach never changes once sent. A better one is a new one.

| Address | What it does |
| --- | --- |
| `GET /v1/approaches?system=stanton` | Approved approaches of one star system, with their votes for each ship size |
| `POST /v1/approaches` | Send one in. It waits for approval |
| `POST /v1/approaches/mine`, `/undo` | State of the player's own ones, and taking back one that is still waiting |
| `POST /v1/approaches/vote` | Worked or did not work, for a ship size the player picks |
| `POST /v1/approaches/review` | For the map's owner, with the same key as for places |

This follows `server/places.ts`: the same key, the same waiting, live and refused states, the same cleaning of names and notes, random ids and no accounts.

## Rating by ship size

- After landing on a shared approach, the card says nothing. Under **Routes** the player sees "Did this work for a small, medium, large or capital ship?" and picks a size and yes or no.
- For each size the list shows the share of yes votes, and the number of votes. Below three votes it says "Few votes".
- Sorting uses the lower end of what the votes support (Wilson score), so that one yes does not beat nineteen out of twenty.
- An approach with at least five votes and under 30% yes is hidden, and shown to the owner for review.

## Limits

- 10 approaches a day for each copy of the app, at most 300 waiting, and 5,000 live ones.
- 50 votes a day for each copy. Someone determined can still make new ids, as with reports.
- The app fetches the list when the panel is opened, at most every six hours. The answer is one finished row for each star system, as with ore finds, which keeps to the free plan's limits.

## Order of work, once approved

1. `server/approaches.ts` with tests against a local database. It uses `parseApproach`, which must then lose its import of map data.
2. Create the tables, then deploy from code that contains everything already live.
3. A **Community** list in the panel, sending and voting.

## Questions for the map's owner

1. Should every shared approach be approved by hand, as places are? This design says yes, because a bad one can lead a ship into a mountain.
2. Is a yes or no vote for each ship size enough, or should it be stars?
