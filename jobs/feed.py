"""Shared rules for reading the MTA elevator and escalator outage feed.

Feed: https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json
Checked 30 Dec 2026: no API key needed, Content-Type header is a literal
placeholder (${header.s3FileType}), so always decode the body as UTF-8 JSON.
Times are New York local time with no zone written.
"""
import json
from datetime import datetime
from functools import lru_cache
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
FEED_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json"
EXPECTED_KEYS = frozenset({
    "station", "borough", "trainno", "equipment", "equipmenttype", "serving", "ADA",
    "outagedate", "estimatedreturntoservice", "reason", "isupcomingoutage", "ismaintenanceoutage",
})
TIME_FORMAT = "%m/%d/%Y %I:%M:%S %p"


class FeedError(Exception):
    """A check that must not be read as 'no lifts are out'."""

    def __init__(self, kind, detail=""):
        super().__init__(f"{kind}: {detail}" if detail else kind)
        self.kind = kind


@lru_cache(maxsize=20000)  # the same few times come back every minute for weeks
def parse_time(s):
    """MTA local time string -> aware datetime in New York time, or None."""
    if not s:
        return None
    return datetime.strptime(s.strip(), TIME_FORMAT).replace(tzinfo=NY)


def decode(raw):
    """Bytes from the feed -> list of rows. Raises FeedError for anything suspicious."""
    try:
        rows = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as e:
        raise FeedError("NON_JSON", repr(e)[:200])
    if not isinstance(rows, list):
        raise FeedError("UNEXPECTED_SHAPE", type(rows).__name__)
    if not rows:
        # The feed always lists planned work weeks ahead, so an empty list means the
        # feed is broken, not that every lift works.
        raise FeedError("EMPTY")
    missing = EXPECTED_KEYS - set(rows[0])
    if missing:
        raise FeedError("SCHEMA_DRIFT", "missing " + ",".join(sorted(missing)))
    return rows


def is_step_free_lift(row):
    return row.get("equipmenttype") == "EL" and row.get("ADA") == "Y"


def is_current(row):
    """Out now, as opposed to planned for later. Use reason, not ismaintenanceoutage:
    ismaintenanceoutage was N on every Maintenance row checked."""
    return row.get("isupcomingoutage") == "N"


def to_utc_iso(s):
    t = parse_time(s)
    return t.astimezone(ZoneInfo("UTC")).isoformat().replace("+00:00", "Z") if t else None
