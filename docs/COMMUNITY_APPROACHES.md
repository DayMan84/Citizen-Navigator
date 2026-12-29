# Approaches shared with the community

Status: **built, but not live.** It adds tables and addresses to the live service, so putting it there needs the map owner's yes. Until then the app finds out that the service does not have approaches (404) and shows nothing about them. Players can still pass approaches on as files (**Routes → Landing approaches → Export**).

The service part is `server/approaches.ts`, the app's part `src/store/sharedApproachStore.ts` and `src/components/SharedApproaches.tsx`. `node scripts/test-shared-approaches.mjs` tests both against a local database.

## What may be shared

Section 5 of the [SDK license](https://github.com/cig-oss/starcitizen-sdk/blob/main/LICENSE) keeps telemetry on the player's device and forbids pooling it across players. So an approach for others is only made from:

- positions from /showlocation,
- places and points picked on the map,
- what the player typed: heading, slope, length, hover height, speed, missed approach, ship size, name and notes.

`toShared()` in `src/nav/approach.ts` makes that copy and drops the rest: tracked positions, altitude, flown speeds, radar clearance, ship name and the time. `readApproach()` in the service checks it again, keeps only the fields it knows, and refuses an approach with an `own` part or an `estimate`. Numbers from a ship profile are telemetry too, so they must not get into the plan of a shared approach. A changed app could still lie about where a point came from, which no server can see.

What follows from that:

- **No shared terrain clearance.** It comes from the radar. Shared approaches always say "Terrain unknown", and each player's own flights fill it in for them alone.
- **Ship size is chosen by the player**, never read from telemetry.
- **No automatic "landed successfully" count.** That would be telemetry too. A rating is a button the player presses.

## What the service keeps

The tables `approaches` and `approach_votes` are in `server/schema.sql`. `data` is the approach as JSON, and `votes` the count of its votes, so that the list reads one row for each approach. An approach never changes once sent. A better one is a new one.

| Address | What it does |
| --- | --- |
| `GET /v1/approaches?system=stanton` | Approved approaches of one star system, with their votes for each ship size |
| `POST /v1/approaches` | Send one in. It waits for approval |
| `POST /v1/approaches/mine`, `/undo` | State of the player's own ones, and taking back one that is still waiting |
| `POST /v1/approaches/vote` | Worked or did not work, for a ship size the player picks |
| `POST /v1/approaches/review` | For the map's owner, with the same key as for places |

This follows `server/places.ts`: the same key, the same waiting, live and refused states, the same cleaning of names and notes, random ids and no accounts.

## Rating by ship size

- The player picks a ship size at the top of the list, which sorts it. An approach they have flown from the list then asks whether it worked for that size, yes or no. Voting again replaces the vote.
- For each size the list shows the share of yes votes and the number of votes. Below three votes it says "few votes".
- Sorting uses the lower end of what the votes support (Wilson score), so that one yes does not beat nineteen out of twenty.
- An approach leaves the list once it has five votes and no ship size with at least 30% yes. So a pad too small for capital ships stays for the ones that fit. The owner sees it under **Approaches to approve**, and can remove it or clear its votes.
- Nobody can vote on an approach they shared themselves.

## Limits

- 10 approaches a day for each copy of the app, at most 300 waiting, and 1,000 live ones in each star system.
- 50 votes a day for each copy. Someone determined can still make new ids, as with reports.
- The app fetches the list of a star system when **Routes** is opened, at most every six hours.

## Decided

- Every shared approach is approved by hand, because a bad one can lead a ship into a mountain.
- A yes or no for each ship size, not stars.

Both are easy to change before it goes live.

## Putting it live

Only with the owner's yes, and from code that contains everything already live:

1. In `server/`, create the tables: `npx wrangler d1 execute citizen-navigator-reports --remote --file schema.sql`.
2. Deploy: `npx wrangler deploy`.

Approving uses the same key as missing locations. The app's main process has to know the kind `approaches` (`electron/services/reviewKey.ts`), so the owner needs a version of the app with this in it.
