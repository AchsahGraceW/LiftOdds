"""Write settle-job results to the Amplify Gen 3 backend as service_role.

service_role is a SigV4-signed request with no key (signing service "amplifygen3", region from
AWS_REGION), the same scheme as the official @aws-amplifygen3/auth-js SDK. It bypasses RLS, so
it runs only here, server side, never in the browser. The Lambda's role needs
amplifygen3:Connect on the backend branch.

Writes are upserts on natural keys, so running the job twice changes nothing. Forecasts are
inserted with ignore-duplicates: the database trigger refuses any update to a forecast.
"""
import json
import urllib.error
import urllib.request

BATCH = 400  # rows per request; a signed body must stay under 1 MiB


class BackendWriter:
    def __init__(self, base_url, region, session=None):
        import boto3
        from botocore.auth import SigV4Auth
        from botocore.awsrequest import AWSRequest

        self.base = base_url.rstrip("/") + "/rest"
        self.region = region
        self._creds = (session or boto3.Session()).get_credentials()
        self._SigV4Auth, self._AWSRequest = SigV4Auth, AWSRequest

    def _send(self, method, path, rows, prefer):
        for i in range(0, len(rows), BATCH):
            body = json.dumps(rows[i:i + BATCH], default=str).encode()
            # A plain comma (outage_id,seen_at) makes AWS refuse the signature, so encode it before signing.
            url = f"{self.base}/{path}".replace(",", "%2C")
            req = self._AWSRequest(method=method, url=url, data=body,
                                   headers={"Content-Type": "application/json", "Prefer": prefer})
            self._SigV4Auth(self._creds.get_frozen_credentials(), "amplifygen3", self.region).add_auth(req)
            r = urllib.request.Request(url, data=body, method=method, headers=dict(req.headers.items()))
            try:
                with urllib.request.urlopen(r, timeout=20) as resp:
                    resp.read()
            except urllib.error.HTTPError as e:
                raise RuntimeError(f"{method} {path}: HTTP {e.code} {e.read()[:300]!r}") from None

    def upsert(self, table, rows, on_conflict):
        if rows:
            self._send("POST", f"{table}?on_conflict={on_conflict}", rows,
                       "resolution=merge-duplicates,return=minimal")

    def insert_new(self, table, rows, on_conflict):
        if rows:
            self._send("POST", f"{table}?on_conflict={on_conflict}", rows,
                       "resolution=ignore-duplicates,return=minimal")

    def write(self, records, forecasts, scored):
        lifts = {r["lift"]: {"id": r["lift"], "complex": "", "station": ""} for r in records}
        self.insert_new("lifts", list(lifts.values()), "id")
        self.upsert("outages", [{
            "id": r["id"], "lift_id": r["lift"], "started_at": r["start"], "first_seen": r["promises"][0][0],
            "last_seen": r["promises"][-1][0], "returned_at": r["returned_at"], "reason": r["reason"],
            "end_certain": r["end_certain"], "seen_from_start": r["seen_from_start"],
        } for r in records], "id")
        self.insert_new("promises", [{"outage_id": r["id"], "seen_at": at, "promised_at": p}
                                     for r in records for at, p in r["promises"]], "outage_id,seen_at")
        self.insert_new("forecasts", [{
            "id": f["id"], "outage_id": f["id"].split("|")[0], "made_at": f["made_at"].isoformat(),
            "horizon_min": f["horizon_min"], "horizon_label": f["horizon_label"],
            "chance": f["chances"]["liftodds"], "sample_size": f["sample_size"], "model_version": f["model_version"],
        } for f in forecasts if "liftodds" in f["chances"]], "id")
        self.upsert("scores", [{"forecast_id": f["id"], "came_true": r["liftodds"][0], "brier": r["liftodds"][1]}
                               for f, r in scored if "liftodds" in r], "forecast_id")
