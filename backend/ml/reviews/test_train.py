"""Test cho ml/reviews/train.py (khong huan luyen that).

    python -m unittest backend/ml/reviews/test_train.py
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from train import ASPECTS, group_splits, lexicon_predict, load_lexicon, pair_f1, tour_of  # noqa: E402


class TrainHelpers(unittest.TestCase):
    def test_lexicon_vi_khong_dau(self):
        self.assertEqual(lexicon_predict("hdv nhiet tinh", load_lexicon()), {"guide": "positive"})

    def test_lexicon_en_che(self):
        self.assertEqual(lexicon_predict("The hotel room was dirty.", load_lexicon()), {"accommodation": "negative"})

    def test_pair_f1(self):
        self.assertEqual(pair_f1([{"guide": "positive"}], [{"guide": "negative"}]), 0.0)
        gold = [{"guide": "positive", "food": "negative"}, {}]
        self.assertEqual(pair_f1(gold, gold), 1.0)
        # 1 dung / 2 du doan / 1 that -> P=0.5 R=1 F1=2/3
        self.assertAlmostEqual(pair_f1([{"food": "negative"}], [{"food": "negative", "guide": "positive"}]), 2 / 3)

    def test_cv_chia_theo_tour(self):
        keys = [f"t{i % 7}#{i}" for i in range(70)]
        for train, test in group_splits(keys, 5):
            self.assertFalse({tour_of(keys[i]) for i in train} & {tour_of(keys[i]) for i in test})
        self.assertEqual(tour_of("abc#12"), "abc")

    def test_aspects(self):
        self.assertEqual(ASPECTS, ["guide", "accommodation", "transportation", "food", "activities", "valueForMoney"])


if __name__ == "__main__":
    unittest.main()
