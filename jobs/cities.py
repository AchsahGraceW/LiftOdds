"""Read the broken-lift lists of eight rail systems outside New York. Every feed is open and needs no key.

Each reader takes the raw reply and returns (outages, lifts_listed). An outage is a dict:
  lift      an ID that stays the same from one check to the next
  station   where it is
  where     which lift, in the operator's own words
  since     ISO time it went out, or None when the feed does not say
  promised  the day or time the operator gives for its return: "2027-01-08" or an ISO time, or None
  about     a rough period in the operator's words ("spring 2027"), or None
  planned   True for booked work
  way       the step-free way round the operator suggests, in its own words, or None
  via       the lifts that way round needs: [["904"], ["998", "999"]] is "904, and then 998 or 999".
            Only where the message names lifts by the same IDs as the list (Boston)

`promised` and `about` are also looked for inside the message text. We say "riders are not told when",
so a date hidden in a long message must count as being told.

lifts_listed is how many lifts the system has, when the feed says so. Terms: data/SOURCES.md.
"""
import html
import json
import re
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"
ROUGH = re.compile(rf"\buntil ((?:early|mid|late)?[- ]?(?:{MONTHS}|spring|summer|autumn|fall|winter)(?: \d{{4}})?|\d{{4}})\b", re.I)


DAY_MONTH = re.compile(rf"\buntil (?:\w+day )?(\d{{1,2}})(?:st|nd|rd|th)? ({MONTHS})(?: (\d{{4}}))?", re.I)


def outage(lift, station, where="", since=None, promised=None, about=None, planned=False, way=None, via=None):
    return {"lift": str(lift), "station": station.strip(), "where": where.strip(), "since": since,
            "promised": promised, "about": about, "planned": planned, "way": way, "via": via}


def iso(when, tz=None):
    """Any ISO time as UTC ending in Z. A time without a zone is read in `tz`."""
    d = datetime.fromisoformat(when)
    if d.tzinfo is None:
        d = d.replace(tzinfo=ZoneInfo(tz))
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def day_in(text):
    """"January 08th, 2027" anywhere in the text, as "2027-01-08"."""
    m = re.search(rf"\b({MONTHS}) (\d{{1,2}})(?:st|nd|rd|th)?,? (\d{{4}})", text)
    return datetime.strptime(f"{m[1]} {m[2]} {m[3]}", "%B %d %Y").strftime("%Y-%m-%d") if m else None


def next_day(month, day, now):
    """"January", "8" as the next 8 January: "2027-01-08"."""
    for year in (now.year, now.year + 1):
        d = datetime.strptime(f"{month} {day} {year}", "%B %d %Y").date()
        if d >= now.date():
            return d.isoformat()


def until_day(text, now):
    """"until Friday 8 January 2027" as "2027-01-08". Without a year, it is the next such day."""
    m = DAY_MONTH.search(text)
    if not m:
        return None
    return day_in(f"{m[2].title()} {m[1]}, {m[3]}") if m[3] else next_day(m[2], m[1], now)


NAMED = re.compile(r"\belevators? #?(\d{2,4}(?:(?:, and |, or |, | and | or |/)#?\d{2,4})*)", re.I)


def lifts_named(text, but=None):
    """The lifts a way round needs, in order. "702 or 703" is one need with two answers; "702 and 703" is two."""
    needs = []
    for m in NAMED.finditer(text or ""):
        ids = [i for i in re.findall(r"\d+", m[1]) if i != but]
        needs += [ids] if re.search(r" or |/", m[1]) else [[i] for i in ids]
    return [n for k, n in enumerate(needs) if n and n not in needs[:k]]


def words(markup):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", markup or ""))).strip()


GUIDES = re.compile(r"\b(?:use|exit|board|proceed|take|go|travel|transfer|nearby)\b", re.I)


def boston_way(text):
    """The message is the way round, when it has one. Its lines are kept: "To exit: ...", "To board: ..."."""
    lines = [words(x) for x in (text or "").splitlines()]
    return "\n".join(x for x in lines if x) if GUIDES.search(text or "") else None


def boston(raw, now):
    out = []
    for a in json.loads(raw)["data"]:
        at = a["attributes"]
        lifts = {e["facility"] for e in at["informed_entity"] if e.get("facility")}
        if at["effect"] != "ELEVATOR_CLOSURE" or len(lifts) != 1:
            continue
        start, end = at["active_period"][0]["start"], at["active_period"][0]["end"]
        m = re.match(r"(.+?) Elevator \d+ \((.+)\) is ", at["header"])
        told = re.search(rf"return to service on (?:\w+, )?({MONTHS}) (\d+)", at["description"] or "")
        ahead = datetime.fromisoformat(start) - datetime.fromisoformat(at["created_at"])
        lift, way = lifts.pop(), boston_way(at["description"])
        out.append(outage(lift, m[1] if m else at["service_effect"], m[2] if m else "", iso(start),
                          iso(end) if end else next_day(told[1], told[2], now) if told else None, planned=ahead.total_seconds() > 1800,
                          way=way, via=lifts_named(way, lift)))
    return out, None


def philadelphia(raw, now):
    return [outage(f"{r['station']}|{r['elevator']}", r["station"], words(r["elevator"]),
                   way=words(r["message"]) if r["message"].startswith("Use ") else None)
            for r in json.loads(raw)["results"]], None


def chicago(raw, now):
    alerts = json.loads(raw)["CTAAlerts"].get("Alert") or []
    out = []
    for a in alerts if isinstance(alerts, list) else [alerts]:
        if a["Impact"] != "Elevator Status":
            continue
        text = words(a["FullDescription"]["#cdata-section"])
        told = re.search(r"estimated to return to service on ([^.]+)", text)
        services = a["ImpactedService"]["Service"]
        stations = [s["ServiceName"] for s in (services if isinstance(services, list) else [services]) if s["ServiceType"] == "T"]
        end = iso(a["EventEnd"], "America/Chicago") if a["EventEnd"] else None
        out.append(outage(a["AlertId"], stations[0] if stations else a["Headline"], words(a["ShortDescription"]),
                          iso(a["EventStart"], "America/Chicago"), end or (day_in(told[1]) if told else None)))
    return out, None


def toronto(raw, now):
    """A GTFS-realtime feed in its text form. It mixes lifts with escalators."""
    head, *blocks = raw.decode("utf-8").split("\nentity {")
    if "gtfs_realtime_version" not in head:
        raise ValueError("not a GTFS-realtime reply")
    out = []
    for block in blocks:
        text = re.search(r'text:\s+"((?:[^"\\]|\\.)*)"', block)
        start = re.search(r"start: (\d+)", block)
        m = text and re.match(r"(.+?): Elevators? (\S+) out of service (.+?)(?: while| due to|\.|$)", text[1])
        if m:
            since = datetime.fromtimestamp(int(start[1]), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if start else None
            told = re.search(r"expected to be back in service (.+)", text[1])
            out.append(outage(f"{m[1]}|{m[2]}", m[1], m[3], since, day_in(told[1]) if told else None))
    return out, None


LONDON_WAY = re.compile(r"\b(?:take a|take any|take bus|alternative|alternatively|closest|nearest|(?:remains|still) available)\b", re.I)


def london(raw, now):
    found = {}
    for d in json.loads(raw):
        text = words(d["message"])
        station, _, rest = text.partition(": ")
        station = station.title().replace("'S", "'s") if station.isupper() else station
        rest = re.sub(r"^No Step Free Access ?- ?", "", rest).split(". ")[0].rstrip(".")
        day = until_day(text, now)
        about = None if day else ROUGH.search(text)
        way = " ".join(x.rstrip(".") + "." for x in re.split(r"(?<=[a-z0-9])\. (?=[A-Z])", text) if LONDON_WAY.search(x)) or None
        planned = bool(day or about or re.search(r"planned maintenance|replacement work", text))
        for lift in d["disruptedLiftUniqueIds"]:
            # One lift can have two messages. Keep the one that says more about its return.
            if day or about or lift not in found:
                found[lift] = outage(lift, station, rest, promised=day, about=about and about[1], planned=planned, way=way)
    return list(found.values()), None


def france(raw, now):
    """Every lift and escalator in French railway stations, with OK, KO or unknown."""
    lifts = [r for r in json.loads(raw) if re.search(r"(?i)\basc|ascenseur", r["libelle"] or "")]
    if not lifts:
        raise ValueError("no lifts listed")
    names = france.names
    return [outage(r["id"], names.get(r["gareid"], "Station not named"), re.sub(r"^(?i:ascenseur|asc\.pmr)[\s\-–]*", "", r["libelle"]))
            for r in lifts if r["etat_de_fonctionnement"] == "KO"], len(lifts)


france.names = {}  # station ID to name; jobs/world.py fills it from the packaged list


def vienna(raw, now):
    out = []
    for t in json.loads(raw)["data"].get("trafficInfos", []):
        a = t["attributes"]
        until = re.search(r"bis (\d\d)\.(\d\d)\.(\d{4})", a.get("reason", ""))
        year = re.search(r"bis (\d{4})\b", a.get("reason", ""))
        window = t.get("time") or {}
        # Booked work that has not begun is listed too. It is not out now, unless the text says it already is.
        if window.get("start") and datetime.strptime(window["start"], "%Y-%m-%dT%H:%M:%S.%f%z") > now and not until:
            continue
        promised = f"{until[3]}-{until[2]}-{until[1]}" if until else None
        if not promised and window.get("end"):
            promised = datetime.strptime(window["end"], "%Y-%m-%dT%H:%M:%S.%f%z").astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        out.append(outage(t["name"], a["station"], a.get("location", ""), promised=promised,
                          about=year[1] if year and not promised else None, planned="Bauarbeiten" in a.get("reason", "")))
    return out, None


def cologne(raw, now):
    out = []
    for f in json.loads(raw)["features"]:
        p = f["properties"]
        m = re.match(r"(Aufzug \d+) - .*\((.+)\)$", p["Bezeichnung"])
        told = re.search(r"bis (\d\d)\.(\d\d)\.(\d{4})", p["Info"] or "")
        out.append(outage(p["Kennung"], m[2] if m else p["Bezeichnung"], m[1].replace("Aufzug", "Lift") if m else "",
                          promised=f"{told[3]}-{told[2]}-{told[1]}" if told else None))
    return out, None


SNCF = "https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets/etat-fonctionnement-elevatique-gare"
CITIES = [
    # id, name, country, time zone, reader, address
    ("boston", "Boston", "United States", "America/New_York", boston,
     "https://api-v3.mbta.com/alerts?filter%5Bactivity%5D=USING_WHEELCHAIR&filter%5Bdatetime%5D=NOW"),
    ("philadelphia", "Philadelphia", "United States", "America/New_York", philadelphia,
     "https://www3.septa.org/api/elevator/index.php"),
    ("chicago", "Chicago", "United States", "America/Chicago", chicago,
     "https://lapi.transitchicago.com/api/1.0/alerts.aspx?outputType=JSON&accessibility=true"),
    ("toronto", "Toronto", "Canada", "America/Toronto", toronto,
     "https://gtfsrt.ttc.ca/alerts/accessibility?format=text"),
    ("london", "London", "United Kingdom", "Europe/London", london,
     "https://api.tfl.gov.uk/Disruptions/Lifts/v2"),
    ("france", "France's railway stations", "France", "Europe/Paris", france,
     f"{SNCF}/exports/json?select=id%2Cgareid%2Clibelle%2Cetat_de_fonctionnement"),
    ("vienna", "Vienna", "Austria", "Europe/Vienna", vienna,
     "https://www.wienerlinien.at/ogd_realtime/trafficInfoList?name=aufzugsinfo"),
    ("cologne", "Cologne", "Germany", "Europe/Berlin", cologne,
     "https://data.webservice-kvb.koeln/service/opendata/aufzugsstoerung/json"),
]
