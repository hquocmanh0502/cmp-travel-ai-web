import unittest

from backend.ml.router.check_data import check


class DataChecks(unittest.TestCase):
    def test_missing_field_with_extra_field(self):
        for field in ("text", "label", "lang", "source"):
            row = dict(text="tour", label="price", lang="vi", source="llm", sessionId="1")
            del row[field]
            with self.subTest(field=field):
                self.assertTrue(any("thieu truong" in e and field in e for e in check([row], {})))

    def test_language_and_source_per_file(self):
        sources = {"train.jsonl": ["llm"], "test_real.jsonl": ["real"],
                   "test_handwritten.jsonl": ["eval-live", "eval-verify"]}
        for name, valid in sources.items():
            for source in ("llm", "real", "eval-live", "eval-verify", "unknown"):
                for lang in ("vi", "en", "fr"):
                    row = dict(text="tour", label="price", lang=lang, source=source)
                    with self.subTest(name=name, source=source, lang=lang):
                        errors = check([row], {}) if name == "train.jsonl" else check([], {name: [row]})
                        self.assertEqual(not errors, source in valid and lang in ("vi", "en"))
