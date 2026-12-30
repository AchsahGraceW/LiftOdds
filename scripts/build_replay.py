"""Bundle a real recorded MTA snapshot as the app's replay and offline fallback.

Writes app/public/data/replay.json (labelled "Replay, not live") from the newest raw outage
snapshot in data/raw/. Once the recorder runs, replace it with a finished outage from S3 so the
replay shows a real return time too: python scripts/build_replay.py <path-to-live.json>
"""
import json
import pathlib
import sys
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))
from recorder import build_live  # noqa: E402

if len(sys.argv) > 1:
    live = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
else:
    raw = sorted((ROOT / "data" / "raw").glob("20*"))[-1]
    rows = json.loads((raw / "nyct_ene.json").read_text(encoding="utf-8"))
    manifest = json.loads((ROOT / "data" / "manifest.json").read_text(encoding="utf-8"))
    at = datetime.fromisoformat(manifest["outages_now"]["fetched_at"].replace("Z", "+00:00"))
    live = build_live(rows, at.astimezone(timezone.utc))
live["replay"] = True
live["replay_note"] = "Replay, not live. A real MTA outage snapshot recorded by Lift Odds."
out = ROOT / "app" / "public" / "data" / "replay.json"
out.write_text(json.dumps(live, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
print(f"replay.json: {len(live['out_now'])} out now, {len(live['planned'])} planned, checked {live['checked_at']}, {out.stat().st_size} bytes")
