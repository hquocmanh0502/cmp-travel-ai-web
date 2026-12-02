"""Kiem tra du lieu cua bo dinh tuyen chatbot.

    python backend/ml/router/check_data.py

- moi nhan thuoc labels.json (tap kiem tra that duoc them nhan "context")
- moi dong co du truong text/label/lang/source
- KHONG cau kiem tra nao trung voi cau huan luyen sau khi chuan hoa
  (viet thuong, bo dau, bo dau cau), ke ca gan trung (Jaccard 3-gram ky tu >= 0.6)
In "OK" va thoat 0 neu dat; liet ke loi va thoat 1 neu khong.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
LABELS = json.loads((HERE / "labels.json").read_text(encoding="utf-8"))["labels"]
FIELDS = {"text", "label", "lang", "source"}
SOURCES = {"train.jsonl": ("llm",), "test_real.jsonl": ("real",),
           "test_handwritten.jsonl": ("eval-live", "eval-verify")}
NEAR_DUP = 0.6


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c)).replace("đ", "d")
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", s)).strip()


def grams(s: str) -> set:
    s = f" {norm(s)} "
    return {s[i:i + 3] for i in range(len(s) - 2)}


def jaccard(a: set, b: set) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


def load(name: str) -> list:
    path = DATA / name
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def check(train: list, tests: dict) -> list:
    errors = []
    for name, rows in [("train.jsonl", train), *tests.items()]:
        allowed = set(LABELS) | ({"context"} if name == "test_real.jsonl" else set())
        for i, r in enumerate(rows, 1):
            missing = FIELDS - set(r)
            if missing:
                errors.append(f"{name}:{i} thieu truong {sorted(missing)}")
            if "lang" in r and r["lang"] not in ("vi", "en"):
                errors.append(f"{name}:{i} lang la '{r['lang']}'")
            if "source" in r and r["source"] not in SOURCES[name]:
                errors.append(f"{name}:{i} source la '{r['source']}'")
            if r.get("label") not in allowed:
                errors.append(f"{name}:{i} nhan la '{r.get('label')}'")
            if not isinstance(r.get("text"), str) or not r["text"].strip():
                errors.append(f"{name}:{i} cau rong")
    if errors:
        return errors
    train_norm = {norm(r["text"]): r["text"] for r in train}
    train_grams = [(r["text"], grams(r["text"])) for r in train]
    for name, rows in tests.items():
        for r in rows:
            n = norm(r["text"])
            if n in train_norm:
                errors.append(f"{name}: trung voi train: '{r['text']}'")
                continue
            g = grams(r["text"])
            for t, tg in train_grams:
                if jaccard(g, tg) >= NEAR_DUP:
                    errors.append(f"{name}: gan trung voi train: '{r['text']}' ~ '{t}'")
                    break
    return errors


def main() -> int:
    train = load("train.jsonl")
    tests = {n: load(n) for n in ("test_real.jsonl", "test_handwritten.jsonl")}
    errors = check(train, tests)
    if errors:
        print("\n".join(errors))
        return 1
    counts = {}
    for r in train:
        counts[r["label"]] = counts.get(r["label"], 0) + 1
    print(f"OK train={len(train)} real={len(tests['test_real.jsonl'])} handwritten={len(tests['test_handwritten.jsonl'])}")
    print("train/nhan:", counts)
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
