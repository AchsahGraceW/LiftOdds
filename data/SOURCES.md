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

## Other cities (`jobs/cities.py`, `scripts/build_cities.py`), checked 2 January 2027

All are public lists that answer without a key or an account. We read each one every 15 minutes with a plain program name, keep only the broken-lift entries, and never let a visitor's browser contact them.

| City | Source | Terms | What it says about the return |
|---|---|---|---|
| Boston | [MBTA alerts](https://api-v3.mbta.com/docs/swagger/index.html) | [MassDOT developers licence](https://www.mbta.com/developers): credit MassDOT, no logos | An end time field, nearly always empty for breakdowns |
| Philadelphia | [SEPTA elevator list](https://www3.septa.org/api/elevator/index.php) | No licence is stated for this list. The [city's open data site](https://opendataphilly.org/datasets/septa-elevator-outages/) lists it as public | No field for it |
| Chicago | [CTA customer alerts](https://www.transitchicago.com/developers/alerts/) | [CTA developer terms](https://www.transitchicago.com/developers/terms/): only to help riders, no branding | An end field, empty. Sometimes a day inside the long message |
| Toronto | [TTC GTFS-realtime alerts](https://open.toronto.ca/dataset/ttc-gtfs-realtime-gtfs-rt/) | Open Government Licence, Toronto | Sometimes a day inside the message |
| London | [TfL lift disruptions](https://api.tfl.gov.uk/Disruptions/Lifts/v2) | [TfL transport data terms](https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service): three credit lines, shown on the page | A season for planned work, nothing for faults |
| France | [SNCF lift and escalator status](https://ressources.data.sncf.com/explore/dataset/etat-fonctionnement-elevatique-gare/), [station names](https://ressources.data.sncf.com/explore/dataset/gares-de-voyageurs/) | Open Database Licence. `jobs/french_stations.json` and the French rows of `cities.json` are offered under the same licence | No field for it, in either of SNCF's two formats |
| Vienna | [Wiener Linien](https://www.wienerlinien.at/open-data) | CC BY | Sometimes a day or a year in the message |
| Cologne | [KVB lift faults](https://www.offenedaten-koeln.de/dataset/aufzuege-kvb-koeln) | Datenlizenz Deutschland Zero 2.0. Asks not to be read more than about every 15 minutes | An info field, empty |

Left out on purpose: Stockholm and Seattle (their terms expect a registered account), Washington and Deutsche Bahn (a key), BART (a robot check), Paris metro (access refused), brokenlifts.org and Los Angeles (no answer).

**"Riders are not told when"** means no day, time, season or year in the feed's fields or in the message text. We first counted Chicago as 0 of 5, then found two days written inside long messages, so every reader now searches the text too. A sign at the station may say more than the feed does.

**The counts are a minimum.** They hold what each operator listed at that moment, planned work included. A lift can be broken and not listed. France also marks 80 or so lifts as "unknown"; we do not count those.

### Boston's history

- Source: [MBTA LAMP alerts file](https://performancedata.mbta.com/), every service alert since 2019, described there as "publicly available for any and all to use".
- 13,960 lift closures. Left out: 379 announced ahead, 95 never closed, 21 with no start, 17 that name no lift or several, 1 that ends before it starts. The rest join into 12,612 outages on 240 lifts: a new alert for the same lift within 30 minutes is the same outage.
- Riders were given an end time when the alert was made for 65 of 2,230 outages in 2026 (3%), and for 371 of the 379 closures announced ahead. We searched the text of the 2,531 alerts made in 2026 as well: only a handful name a return day.
- "Back" is when staff closed the alert, which can be later than the real return. Outages over 2 weeks exist and are kept.
- The rule (within 1.5 hours of the same time of day, over the last 365 days) was chosen on 2024 and 2025. 2026 was used once, as the test: 2,228 outages that ended, 18,027 simulated riders, 72,108 forecasts.
- A second test covers lifts already out for 12 hours to 14 days: for "back within a day" we said 27% on average and it happened 26% of the time. Beyond 14 days we have no test, so the app gives no odds.
- **Ways round.** 2,419 closures were listed during 2026, planned work included. The message named another lift for 1,820 of them. For 124 (7%), a lift that way round needs was listed as out at the same moment, 454 hours in all. Each version of a message counts only while riders could see it. "Take 702 or 703" fails only while both are out. Overlaps under 15 minutes are left out, because an alert can be closed late.
- **Lifts that break most.** Sudden outages per lift in 2026, with [lift names from the MBTA](https://api-v3.mbta.com/docs/swagger/index.html). One in ten lifts caused 32% of them. South Station's lift 901 went out 68 times.
- **Live marks.** The cities job saves the first odds of each outage and marks them 24 hours later, never sooner, because quick repairs would be marked first and flatter us. A return counts from the first check without the lift, up to 15 minutes late, which is strict on us. If we miss checks for over 45 minutes, the forecasts we were following are dropped and counted as lost.

### The card for station staff

The French and German sentences are our own translation. Ask a native speaker to read them before relying on them.

### How many people

- 1.3 billion people, 1 in 6, have a significant disability: [WHO fact sheet](https://www.who.int/news-room/fact-sheets/detail/disability-and-health).
- At least 80 million people need a wheelchair: [WHO wheelchair provision guidelines](https://www.ncbi.nlm.nih.gov/books/NBK600090/).
