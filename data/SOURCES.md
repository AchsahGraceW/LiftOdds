# Data sources

Every dataset is fetched by `scripts/download_data.py` into `data/raw/<date>/` (not committed). `data/manifest.json` records each file's URL, fetch time, size and SHA-256, so anyone can check they got the same bytes.

| Name | Source | Access | Terms | Used for |
|---|---|---|---|---|
| outages_now | [MTA lift and escalator outages](https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json) | Open JSON, no key | [MTA data feed terms](https://new.mta.info/developers/terms-and-conditions) | Recorder, live outages, promises |
| equipment | [MTA lift and escalator equipment](https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene_equipments.json) | Open JSON, no key | MTA data feed terms | Lift station, levels, GTFS stop, alternative route |
| gtfs | [MTA subway GTFS (static)](https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip) | Open zip | MTA data feed terms | Train times (Phase 4) |
| inventory | [NY Open Data 94fv-bak7](https://data.ny.gov/d/94fv-bak7) MTA Subway Elevator and Escalator Asset Inventory | Socrata API, no key | data.ny.gov terms | Service status, cross-check |
| availability | [NY Open Data rc78-7x78](https://data.ny.gov/d/rc78-7x78) Elevator and Escalator Availability, beginning 2015 | Socrata API, no key | data.ny.gov terms | 12-month breakdowns and entrapments per lift; 24 months per station |
| stations | [NY Open Data 39hk-dx4f](https://data.ny.gov/d/39hk-dx4f) MTA Subway Stations | Socrata API, no key | data.ny.gov terms | ADA by direction, GTFS stop IDs |
| complexes | [NY Open Data 5f5g-n3cz](https://data.ny.gov/d/5f5g-n3cz) MTA Subway Stations and Complexes | Socrata API, no key | data.ny.gov terms | Complex names, locations, step-free status; station dots on the map |
| boroughs | [NYC Open Data gthc-hcne](https://data.cityofnewyork.us/d/gthc-hcne) Borough Boundaries | Socrata API, no key | NYC Open Data terms | The shoreline on the map (`scripts/build_network.py`, fetched directly) |
| outages_2018 | [Jeremia Kimelman's 2018 recording of lift outages](https://www.jeremiak.com/blog/mta-elevator-estimated-return/), [project page](https://www.jeremiak.com/projects/subway-elevators/) | CSV, no key | CC BY 4.0, as stated on the project page | The odds until our own recording is big enough, and the backtest |

We are not affiliated with the MTA. Data was obtained from MTA servers and is stored on our own. We do not use MTA logos, maps or route symbols. Raw recorder snapshots stay in a private S3 bucket and are not republished.

The MTA's [data feed terms](https://new.mta.info/developers/terms-and-conditions), read on 1 January 2027, shaped three choices:

- An app must not let its users fetch data from MTA servers. So the page reads only our own copy, and there is no "ask the MTA directly" fallback, although the feed would allow one technically.
- If data can be more than a minute old, riders must be told. Every page shows the age of its data, and the footer says it may not be real time.
- Nothing may suggest that the MTA provides the app. The footer says we are not affiliated.

## Facts checked on 30 Dec 2026

### Outage feed (`scripts/sample_feed.py`)

- 128 rows: 120 elevators (`EL`), 8 escalators (`ES`). `ADA` was `Y` on all elevators and `N` on all escalators.
- `isupcomingoutage`: 20 `N` (out now), 108 `Y` (planned).
- `reason`: Maintenance 96, Repair 13, Planned Work 12, Under Investigation 4, Inspection 2, Capital Replacement 1.
- `ismaintenanceoutage` was `N` on all 96 Maintenance rows, so we use `reason`.
- 18 lifts appeared twice. No row had an empty return time.
- `Content-Type` is the literal text `${header.s3FileType}`; the body is always decoded as UTF-8 JSON.
- Times have no zone. We read them as America/New_York.

### Equipment and joins (`scripts/profile_equipment.py`, `scripts/inspect_keys.py`)

- 707 rows; 398 are active step-free lifts (`EL`, `ADA=Y`, `isactive=Y`). 49 of those end in `X` (not run by NYCT).
- **`redundant` is 1 on 114 rows**, not always 0 as the build plan assumed. It is still unverified, so the app does not rely on it.
- 138 lifts list more than one GTFS stop (split by `/`).
- All 398 lifts are in the inventory, all their station complexes are in the stations dataset, and all their GTFS stop IDs match. Joins use equipment ID and complex ID, never station name.
- No mojibake was found in this copy; `clean_text` still repairs `â€“` and similar if it appears.
- Monthly history runs from 2015-01 to 2026-11. 390 of the 398 lifts have rows in the last 12 months.
- EL393 (Flushing Av): 112 unscheduled breakdowns and 70 entrapments in 12 months at 92.1% availability.
- The 43 `X` lifts with history show 0 unscheduled outages in total. We treat that as missing data, not perfection.

### Lift levels (`scripts/build_liftmap.py`)

- Text rules read 366 of 398 lifts. The other 32 (multi-landing lifts, platform-to-platform transfers, Oculus and Fulton Center) are hand-drafted in `data/lift_review.json` and marked `verified: false`.
- A 20-row random hand check is in `data/sample_check.md`: 19 of 20 on the first pass, 20 of 20 after one rule fix.

### The 2018 recording (`scripts/build_baseline.py`), checked 1 Jan 2027

- 4,359 outages, polled every minute from 21 February to 22 May 2018. 3,333 kept.
- Dropped: 595 on lifts not in today's step-free map, 286 that started in the last week (the file lists finished outages only, so slow ones from that week are missing), 105 with reasons the feed no longer uses, 25 already out when recording began, 8 with an unreadable time, 7 that ended while the 2018 scraper was down.
- The scraper was down twice (21 February and 2 to 3 April): no return was noticed for over 6 hours, then several at once.
- It keeps one promised time per outage. We cannot tell if that is the first or the last version.
- The project page also links a longer recording on S3. That bucket no longer exists.

### Station records (`scripts/build_places.py`), checked 1 Jan 2027

- 127 stations with step-free lifts; 120 have a record, from 347 NYC Transit lifts in today's lift map, December 2024 to November 2026.
- The other 7 have only lifts run by others, which report no breakdowns. The app says "no record", never "no breakdowns".
- Those 347 lifts had 7,186 breakdowns and 1,441 entrapments in the last 12 months. This is below the 7,772 and 1,542 city total because that counts all 369 NYC Transit lifts.
- Stations are ranked by breakdowns per lift, so a station is not marked down for having more lifts. Hours out include planned work.
- Nearby stations use straight-line distance, not a route.

### The map (`scripts/build_network.py`), checked 1 Jan 2027

- 424 stations in four boroughs, 134 of them step-free in at least one direction. The Staten Island Railway is not drawn: it is not joined to the subway. Its one station with lifts in our lift map still appears in the list.
- Our own drawing, from coordinates. Lines between stations come from the train order in `routes.json`. An express hop is left out where the local stops already trace nearly the same way.

### Is 2018 still a fair guide? (`scripts/then_and_now.py`)

- Hours out of service per outage, NYC Transit lifts, from rc78-7x78: 4.86 in March to May 2018, 4.69 in December 2025 to November 2026. This includes planned work, which the MTA does not split out.
- In those last 12 months: 369 lifts, 7,772 unscheduled outages, 1,542 entrapments.
