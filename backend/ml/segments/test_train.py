"""Test cho ml/segments/train.py (khong huan luyen that).

    python -m unittest backend/ml/segments/test_train.py
"""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

import tempfile  # noqa: E402

import train  # noqa: E402
from train import ACTIONS, FEATURES, name_clusters, rfm_rule_segments  # noqa: E402

# recencyDays, frequency, monetary, avgSpend, cancelRate (don vi goc)
CENTERS = np.array([
    [20, 9, 90000, 10000, 0.02],   # VIP
    [300, 4, 12000, 3000, 0.10],   # sap roi bo
    [15, 1, 2500, 2500, 0.00],     # khach moi
    [250, 1, 2000, 2000, 0.05],    # mua mot lan
    [60, 4, 4000, 1000, 0.05],     # san gia re
    [40, 5, 20000, 4000, 0.05],    # thuong xuyen
])


class NameClusters(unittest.TestCase):
    def test_ten_theo_tam(self):
        names = name_clusters(CENTERS)
        self.assertEqual(names, ["VIP trung thành", "Sắp rời bỏ", "Khách mới", "Mua một lần", "Săn giá rẻ", "Khách thường xuyên"])

    def test_khong_trung_ten_va_co_hanh_dong(self):
        centers = np.vstack([CENTERS, [[45, 5, 21000, 4100, 0.05]], [[50, 6, 22000, 4200, 0.04]]])
        names = name_clusters(centers)
        self.assertEqual(len(set(names)), len(names))
        for n in names:
            self.assertIn(n.split(" (")[0], ACTIONS)

    def test_hay_huy(self):
        centers = CENTERS.copy()
        centers[5, 4] = 0.25
        names = name_clusters(centers)
        self.assertEqual(names[5], "Hay hủy tour")
        self.assertEqual(names[0], "VIP trung thành")

    def test_bon_tam(self):
        names = name_clusters(CENTERS[[0, 1, 2, 5]])
        self.assertEqual(names[0], "VIP trung thành")
        self.assertEqual(len(set(names)), 4)


class RuleSegments(unittest.TestCase):
    def test_moi_dong_co_nhan(self):
        rng = np.random.default_rng(0)
        X = np.column_stack([rng.integers(1, 700, 200), rng.integers(1, 12, 200), rng.integers(500, 90000, 200),
                             rng.integers(500, 9000, 200), rng.random(200) * 0.3])
        labels = rfm_rule_segments(X)
        self.assertEqual(len(labels), 200)
        self.assertTrue(all(isinstance(l, str) and l for l in labels))
        self.assertGreaterEqual(len(set(labels)), 3)

    def test_features(self):
        self.assertEqual(FEATURES, ["recencyDays", "frequency", "monetary", "avgSpend", "cancelRate"])


class Report(unittest.TestCase):
    def test_chi_so_none_khong_lam_hong_bao_cao(self):
        X = CENTERS[:2]
        model = dict(trainedAt="t", names=["VIP trung thành", "Sắp rời bỏ"], actions=["a", "b"], centersOriginal=X.tolist(),
                     metrics=dict(k=2, silhouette=0.4, silhouetteByK={"2": 0.4}, ruleSilhouette=None,
                                  ariVsPersona=None, ruleAriVsPersona=None, nCustomers=2))
        with tempfile.TemporaryDirectory() as d:
            old, train.REPORT = train.REPORT, Path(d) / "r.md"
            try:
                train.report(model, X, ["VIP trung thành", "Sắp rời bỏ"], ["Khách mới", "Khách mới"], ["u1", "u2"], {}, 0)
                text = train.REPORT.read_text(encoding="utf-8")
            finally:
                train.REPORT = old
        self.assertIn("không xác định", text)


if __name__ == "__main__":
    unittest.main()
