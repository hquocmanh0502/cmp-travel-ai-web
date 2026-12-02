import json
import re
import tempfile
import unicodedata
import unittest
from collections import Counter
from pathlib import Path

import numpy as np

from backend.ml.router import train


def infer(model, text):
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    blocks = []
    for block in model["features"]:
        lo, hi = block["ngram"]
        terms = []
        if block["analyzer"] == "word":
            words = re.findall(r"(?u)\b\w\w+\b", text)
            for n in range(lo, hi + 1):
                terms.extend(" ".join(words[i:i+n]) for i in range(len(words)-n+1))
        else:
            for word in text.split():
                padded = f" {word} "
                for n in range(lo, hi + 1):
                    terms.extend(padded[i:i+n] for i in range(max(1, len(padded)-n+1)))
                    if n >= len(padded):
                        break
        vector = np.zeros(len(block["idf"]))
        for term, count in Counter(terms).items():
            if term in block["vocab"]:
                i = block["vocab"][term]
                tf = 1 + np.log(count) if block["sublinearTf"] else count
                vector[i] = tf * block["idf"][i]
        blocks.append(vector / (np.linalg.norm(vector) or 1))
    scores = model["coef"] @ np.concatenate(blocks) + model["intercept"]
    if model["kind"] == "softmax":
        weights = np.exp(scores - max(scores))
    else:
        a, b = np.array(model["sigmoid"]).T
        weights = 1 / (1 + np.exp(a * scores + b))
    return weights / weights.sum()


class TrainingTests(unittest.TestCase):
    def test_transitive_groups_within_label(self):
        texts = ["abcdefghijkl", "abcdefghijklmnop", "efghijklmnop", "abcdefghijkl"]
        groups = train.sentence_groups(texts, ["price", "price", "price", "refund"])
        self.assertEqual(len(set(groups[:3])), 1)
        self.assertNotEqual(groups[0], groups[3])

    def test_folds_keep_groups_together(self):
        groups = np.repeat(np.arange(12), 3)
        labels = np.repeat(["price", "refund"], 18)
        for fit, held in train.folds(3).split(groups, labels, groups):
            self.assertTrue(set(groups[fit]).isdisjoint(groups[held]))

    def test_unknown_label(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "input.jsonl"
            path.write_text('{"text":"hi","label":"oops"}', encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "oops"):
                train.load_data(path)

    def test_exports_match_sklearn(self):
        rows = train.load_data(train.DATA / "train.jsonl")
        texts = [r["text"] for r in rows]
        labels = [r["label"] for r in rows]
        probes = [r["text"] for r in train.load_data(train.DATA / "test_handwritten.jsonl")][:20]
        self.assertEqual(len(probes), 20)
        for kind in ("softmax", "ovr_sigmoid"):
            with self.subTest(kind=kind):
                groups = train.sentence_groups(texts, labels)
                splits = list(train.folds(3).split(texts, labels, groups))
                clf = train.estimator(kind, 1, splits).fit(texts, labels)
                model = json.loads(json.dumps(train.export(clf, kind, 0.6, {})))
                self.assertEqual(model["labels"], list(clf.classes_))
                np.testing.assert_allclose([infer(model, t) for t in probes],
                                           clf.predict_proba(probes), atol=1e-6, rtol=0)

    def test_threshold(self):
        probs = np.array([[.9, .1], [.8, .2], [.6, .4]])
        threshold = train.choose_threshold(probs, np.array([0, 0, 1]))
        self.assertGreater(threshold, 0)
        self.assertLess(threshold, 1)
        self.assertEqual(sum(probs.max(axis=1) >= threshold), 2)
