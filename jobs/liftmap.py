"""Turn MTA lift descriptions into two ends (from_level, to_level) with plain text rules.

Levels: "street", "mezzanine", "platform" or "platform:<direction>".
Directions are kept as the MTA writes them, lower-cased: "uptown", "downtown",
"manhattan-bound", "both", and so on. Anything the rules cannot read returns None,
and the lift is marked unparsed so the app shows the MTA text instead of guessing.
"""
import re

MOJIBAKE = {
    "\u00e2\u20ac\u201c": "\u2013",  # â€“ -> en dash
    "\u00e2\u20ac\u201d": "\u2014",  # â€” -> em dash
    "\u00e2\u20ac\u2122": "'",       # â€™ -> apostrophe
    "\u00e2\u20ac\u0153": '"',       # â€œ -> quote
    "\u00e2\u20ac\u009d": '"',
    "\u00c2\u00a0": " ",             # non-breaking space
}

STREET = re.compile(r"\b(street|sidewalk|plaza|park)\b")
# MTA street ends are written as addresses: "149 St & Grand Concourse (SW corner)".
# Checked first, because street names such as "Grand Concourse" would match MEZZ.
ADDRESS = re.compile(r"\bcorner\b|\b(st|sts|av|ave|avs|blvd|pl|rd|pkwy|sq)\b\.?\s*(&|and)\s", re.I)
MEZZ = re.compile(r"\b(mezzanine|concourse|ticket hall|fare control|station house)\b")
PLATFORM = re.compile(r"\bplatforms?\b")
BOTH = re.compile(r"\b(both|all) directions\b")
PLURAL = re.compile(r"\bplatforms\b")
DIRECTION = re.compile(
    r"\b(uptown|downtown|northbound|southbound|eastbound|westbound|"
    r"[a-z0-9 .&'-]+?-bound)\b"
)
# "uptown 1", "downtown 4/5/6", "Manhattan-bound 2/3": a direction followed by routes means a platform.
DIRECTION_WITH_ROUTES = re.compile(
    r"\b(uptown|downtown|northbound|southbound|[a-z0-9 .&'-]+?-bound)\s+[a-z0-9]{1,2}(/[a-z0-9]{1,2})*\b"
)


def clean_text(s):
    if not s:
        return ""
    for bad, good in MOJIBAKE.items():
        s = s.replace(bad, good)
    return re.sub(r"\s+", " ", s).strip()


def classify(segment):
    """One side of "A to B" -> level string or None."""
    s = segment.lower().strip(" .,;")
    if not s:
        return None
    has_platform = bool(PLATFORM.search(s)) or bool(DIRECTION_WITH_ROUTES.search(s))
    if has_platform:
        if BOTH.search(s):
            return "platform:both"
        # A direction word beats a plural: "downtown A/B/C/D & 1 platforms" is downtown only.
        m = DIRECTION.search(s)
        if m:
            d = m.group(1).strip()
            d = d.split(" ")[-1] if not d.endswith("-bound") else _last_words(d)
            return f"platform:{d}"
        if PLURAL.search(s):
            return "platform:both"
        return "platform"
    # "63 St & 3 Av mezzanine" is a mezzanine; "149 St & Grand Concourse (SW corner)" is a street.
    if re.search(r"\b(mezzanine|ticket hall|fare control|station house)\b", s):
        return "mezzanine"
    if ADDRESS.search(s):
        return "street"
    if MEZZ.search(s):
        return "mezzanine"
    if STREET.search(s):
        return "street"
    return None


def _last_words(bound):
    """'take a 8 av-bound' -> '8 av-bound'. Keep at most the last 3 words."""
    return " ".join(bound.split(" ")[-3:])


def parse_levels(shortdescription, serving=""):
    """Return (from_level, to_level, method). method is 'rule' or 'unparsed'."""
    text = clean_text(shortdescription)
    parts = re.split(r"\s+to\s+", text, flags=re.I)
    if len(parts) >= 2:
        a, b = classify(parts[0]), classify(parts[-1])
        if a and b and a != b:
            return a, b, "rule"
    # Fall back to the longer 'serving' text, which usually says "X to Y for ... service".
    text = clean_text(serving)
    m = re.match(r"(.+?)\s+to\s+(.+?)(?:\s+for\s+.*)?$", text, flags=re.I)
    if m:
        a, b = classify(m.group(1)), classify(m.group(2))
        if b is None and re.search(r"\bfor\b.*\bservice\b", text, re.I):
            # "Street to mezzanine for 2, 4 and 5 service" is already handled; this catches
            # "Mezzanine to Q platform for ..." where 'platform' is in group 2 already.
            b = classify(m.group(2) + " platform") if "platform" in text.lower() else None
        if a and b and a != b:
            return a, b, "rule"
    return None, None, "unparsed"


POSITION = re.compile(r"If you are (?:on|at|in) the ([a-z -]+?)\s*[:,]", re.I)


def split_alternative_route(text):
    """'If you are on the street: ... If you are on the platform: ...' -> {position: directions}."""
    text = clean_text(text)
    if not text:
        return {}
    marks = list(POSITION.finditer(text))
    if not marks:
        return {"any": text}
    out = {}
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        pos = m.group(1).strip().lower()
        pos = "platform" if "platform" in pos else "mezzanine" if "mezz" in pos else pos
        body = text[m.end():end].strip()
        out[pos] = (out[pos] + " " + body) if pos in out else body
    return out
