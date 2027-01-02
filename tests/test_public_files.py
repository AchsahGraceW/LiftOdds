"""The public address serves only the files the jobs publish. A new file must be let through too."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).parents[1]


class PublicFiles(unittest.TestCase):
    def test_every_published_file_is_let_through_and_nothing_else(self):
        template = (ROOT / "infra/template.yaml").read_text(encoding="utf-8")
        allowed = set(re.findall(r"'/([a-z]+\.json)'", re.search(r"var FILES = (.*);", template)[1]))
        recorder = (ROOT / "jobs/recorder.py").read_text(encoding="utf-8")
        settle = (ROOT / "jobs/settle.py").read_text(encoding="utf-8")
        world = (ROOT / "jobs/world.py").read_text(encoding="utf-8")
        published = set(re.findall(r"public/([a-z]+\.json)", recorder + world)) | set(re.findall(r'\("([a-z]+\.json)", ', settle))
        self.assertEqual(allowed, published)
        self.assertEqual(len(published), 6)


if __name__ == "__main__":
    unittest.main()
