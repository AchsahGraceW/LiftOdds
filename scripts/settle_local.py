"""Run the settle job on the recording made by scripts/record_local.py, with no AWS.

    python scripts/settle_local.py              # writes data/recording/public/{odds,history,scorecard}.json
    python scripts/settle_local.py --bundle     # also copies them into the app as its fallback copies

The same code as the Lambda. Forecasts go to data/recording/forecasts/, each written once, so they
can be copied to the S3 bucket later with the rest of the recording:

    aws s3 sync data/recording s3://<DataBucketName> --exclude "public/*"
"""
import argparse
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))
import settle  # noqa: E402
from model import load_baseline  # noqa: E402


class FolderStore:
    """The S3 calls the settle job makes, on a folder."""

    def __init__(self, root):
        self.root = pathlib.Path(root)

    def list(self, prefix, after=""):
        base = self.root / prefix
        files = base.rglob("*.json*") if base.is_dir() else []
        keys = (p.relative_to(self.root).as_posix() for p in files if p.suffix != ".tmp")
        return sorted(k for k in keys if k > after)

    def get(self, key):
        return (self.root / key).read_bytes()

    def put(self, key, body, cache_seconds=60):
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body if isinstance(body, bytes) else body.encode())

    def put_new(self, key, body):
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with path.open("x", encoding="utf-8", newline="\n") as f:  # "x" refuses to overwrite
                f.write(body)
        except FileExistsError:
            pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--folder", default=ROOT / "data" / "recording", type=pathlib.Path)
    ap.add_argument("--bundle", action="store_true", help="copy the results into app/public/data")
    a = ap.parse_args()
    settle.run(FolderStore(a.folder), baseline=load_baseline())
    if a.bundle:
        for name in ("odds.json", "history.json", "scorecard.json"):
            shutil.copyfile(a.folder / "public" / name, ROOT / "app" / "public" / "data" / name)
            print("bundled", name)
