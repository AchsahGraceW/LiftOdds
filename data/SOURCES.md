# Data sources

Every file here records where the data came from, when it was fetched and the terms that apply.

| Source | URL | Access | Terms | Used for |
|---|---|---|---|---|
| MTA elevator and escalator outage feed (current and upcoming) | https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json | Open JSON, no key (checked 30 Dec 2026) | [MTA data feed terms](https://new.mta.info/developers/terms-and-conditions): do not imply MTA licensing; you may say the data was obtained from an MTA server and stored on your own | Recorder, live outages, promises |

## Feed facts observed on 30 Dec 2026

From `scripts/sample_feed.py` against the live feed:

- 128 rows: 120 elevators (`EL`), 8 escalators (`ES`).
- `ADA` was `Y` on all 120 elevators and `N` on all 8 escalators.
- `isupcomingoutage`: 20 `N` (out now), 108 `Y` (planned).
- `reason` values: Maintenance 96, Repair 13, Planned Work 12, Under Investigation 4, Inspection 2, Capital Replacement 1.
- `ismaintenanceoutage` was `N` on all 96 rows with reason Maintenance, so we use `reason`, not this flag.
- 18 elevators appeared twice (one current or planned outage plus another planned one).
- No row had an empty return time.
- The `Content-Type` header is the literal text `${header.s3FileType}`, so the body is always decoded as UTF-8 JSON.
- Times have no zone. We read them as America/New_York.

Raw snapshots are kept in a private S3 bucket and are not republished.
