# Phase 4 route check against the MTA accessible trip planner

Done when: Level B agrees with the MTA planner on at least 18 of 20 routes. Write down why the others differ.

How to fill this in:
1. In the MTA app or https://new.mta.info/trip-planner, choose "accessible trip" (step-free) for each pair.
2. Run the same pair in Lift Odds (route panel) at the same day type.
3. Agree = same lines and transfer stations, and minutes within 5.

| # | From | To | Day type | MTA planner (lines, minutes) | Lift Odds (lines, minutes) | Agree? | Why different |
|---|---|---|---|---|---|---|---|
| 1 | 125 St (A/C/B/D) | 59 St-Columbus Circle | weekday day | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |
| 6 | | | | | | | |
| 7 | | | | | | | |
| 8 | | | | | | | |
| 9 | | | | | | | |
| 10 | | | | | | | |
| 11 | | | | | | | |
| 12 | | | | | | | |
| 13 | | | | | | | |
| 14 | | | | | | | |
| 15 | | | | | | | |
| 16 | | | | | | | |
| 17 | | | | | | | |
| 18 | | | | | | | |
| 19 | | | | | | | |
| 20 | | | | | | | |

Known modelling limits to check against:
- Lift travel is a fixed 2 minutes (our assumption).
- Waiting is half the median timetable gap, not live arrivals.
- 15 lifts have a platform direction we could not match to N/S; the router skips them (`pu` in stations.json).
- Extra landings ("via" in `data/lift_review.json`) are not modelled.
- Transfers between platforms are only allowed through lifts, never through GTFS walking transfers, because those may use stairs.
