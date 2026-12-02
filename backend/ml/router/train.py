import json
import sys
import unicodedata
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

if __package__:
    from .check_data import DATA, HERE, LABELS, NEAR_DUP, grams, jaccard, norm
else:
    from check_data import DATA, HERE, LABELS, NEAR_DUP, grams, jaccard, norm

CLASSES = np.array(sorted(LABELS))
NAMES = {"rules": "Luật từ khoá", "softmax": "Logistic", "ovr_sigmoid": "SVM"}
SETS = ["Ngoài fold", "Thật", "Viết tay"]


def load_data(path):
    allowed = set(LABELS)
    if path.name == "test_real.jsonl":
        allowed.add("context")
    rows = []
    for line_no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if line.strip():
            row = json.loads(line)
            if row.get("label") not in allowed or not isinstance(row.get("text"), str):
                raise ValueError(f"{path}:{line_no}: {row}")
            rows.append(row)
    return rows


def sentence_groups(texts, labels):
    parents = list(range(len(texts)))
    def root(i):
        while i != parents[i]:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    by_label = {}
    for i, (text, label) in enumerate(zip(texts, labels)):
        features = grams(text)
        prior = by_label.setdefault(label, [])
        for j, other in prior:
            if jaccard(features, other) >= NEAR_DUP:
                parents[root(i)] = root(j)
        prior.append((i, features))
    return np.array([root(i) for i in range(len(texts))])


def folds(n):
    return StratifiedGroupKFold(n_splits=n, shuffle=True, random_state=42)


def grouped_splits(labels, groups):
    counts = Counter(label for label, group in set(zip(labels, groups)))
    n = min(5, min(counts.get(label, 0) for label in LABELS))
    if n < 2:
        return []
    return list(folds(n).split(groups, labels, groups))


def estimator(kind, c, inner_folds):
    def vectorizer(analyzer, ngram):
        return TfidfVectorizer(analyzer=analyzer, ngram_range=ngram, sublinear_tf=True,
                               strip_accents="unicode")

    blocks = [("char_wb", vectorizer("char_wb", (2, 5)))]
    if kind == "softmax":
        classifier = LogisticRegression(C=c, max_iter=1000)
    else:
        blocks.insert(0, ("word", vectorizer("word", (1, 2))))
        classifier = LinearSVC(C=c, random_state=42)
    pipeline = Pipeline([("features", FeatureUnion(blocks)), ("classifier", classifier)])
    if kind == "softmax":
        return pipeline
    # Hieu chinh tren diem ngoai fold; huan luyen lai mot SVM duy nhat de xuat JSON.
    return CalibratedClassifierCV(pipeline, cv=inner_folds, ensemble=False)


def export(clf, kind, threshold, metrics):
    sigmoid = None
    pipeline = clf
    if kind == "ovr_sigmoid":
        calibrated = clf.calibrated_classifiers_[0]
        pipeline = calibrated.estimator
        sigmoid = [[float(s.a_), float(s.b_)] for s in calibrated.calibrators]
    features = []
    for analyzer, vec in pipeline["features"].transformer_list:
        features.append(dict(analyzer=analyzer, ngram=list(vec.ngram_range),
                             vocab={k: int(v) for k, v in vec.vocabulary_.items()},
                             idf=vec.idf_.tolist(), sublinearTf=vec.sublinear_tf))
    linear = pipeline["classifier"]
    return dict(version=1, trainedAt=datetime.now(timezone.utc).isoformat(), kind=kind,
                unicodeVersion=unicodedata.unidata_version,
                labels=clf.classes_.tolist(), preprocess=dict(lowercase=True, stripAccents="unicode"),
                features=features, coef=linear.coef_.tolist(), intercept=linear.intercept_.tolist(),
                sigmoid=sigmoid, threshold=threshold, secondThreshold=0.25, metrics=metrics)


def choose_threshold(probs, targets):
    confidence = probs.max(axis=1)
    correct = probs.argmax(axis=1) == targets
    for threshold in np.unique(confidence):
        if correct[confidence >= threshold].mean() >= 0.95:
            return float(min(threshold, np.nextafter(1., 0.)))
    return float(np.nextafter(1., 0.))


def rule_predictions(texts, rules):
    result = []
    for text in texts:
        sentence = f" {norm(text)} "
        scores = {label: sum(len(term.split()) for term in terms if f" {term} " in sentence)
                  for label, terms in rules.items()}
        result.append(max(scores, key=scores.get) if any(scores.values()) else "chitchat")
    return np.array(result)


def score(truth, guesses):
    return dict(accuracy=float(accuracy_score(truth, guesses)),
                macroF1=float(f1_score(truth, guesses, labels=CLASSES, average="macro", zero_division=0)))


def report(model, results, sets, probabilities, n_context, n_folds, c, groups):
    sizes = Counter(groups)
    lines = ["# Đánh giá bộ định tuyến chatbot", "", "## 1. Phân loại ý định", "",
             f"> Sinh bởi \x60python backend/ml/router/train.py\x60 lúc {model['trainedAt']}.",
             f"> Tập huấn luyện gồm {len(sets[0][1])} câu do LLM sinh. Mỗi câu được dự đoán một lần "
             f"ngoài fold trong {n_folds} fold phân tầng theo {len(sizes)} nhóm. "
             f"Có {sum(n for n in sizes.values() if n > 1)} câu thuộc {sum(n > 1 for n in sizes.values())} nhóm nhiều câu. "
             "Mỗi cặp cùng nhãn có Jaccard 3-gram ký tự ≥ 0,6 được nối vào cùng nhóm, kể cả qua một chuỗi liên kết.",
             "> Các chỉ số ngoài fold mô tả tập dùng để chọn C, họ mô hình và ngưỡng. Hai tập kiểm tra chỉ dùng để chấm điểm.",
             f"> Chấm {len(sets[1][1])} câu thật và {len(sets[2][1])} câu viết tay. "
             f"Loại {n_context} câu thật mang nhãn \x60context\x60 khỏi cả hai chỉ số.", "",
             "**Giới hạn phương pháp (cần nêu khi trình bày):**",
             f"- Python huấn luyện với Unicode {model['unicodeVersion']}. Với ký tự được bổ sung sau phiên bản này, "
             "Node.js có thể chuẩn hóa hoặc phân loại khác Python, dẫn đến xác suất dự đoán khác nhau.",
             "- Người viết tập huấn luyện đã nhìn thấy các câu kiểm tra. \x60check_data.py\x60 chỉ chặn câu trùng hoặc gần trùng (Jaccard 3-gram ký tự ≥ 0,6), không chặn được việc diễn đạt cùng ý.",
             "- Bảng nhãn → công cụ (\x60labels.json\x60) đã được mở rộng **sau khi xem lỗi trên chính các tập kiểm tra này**. Vì vậy chỉ số \"câu được định tuyến có đủ công cụ\" trên các tập này là kết quả sau chỉnh, không phải ước lượng độc lập cho khách mới.",
             "- Tập thật nhỏ (27 câu được chấm) và không có câu nào mang nhãn chính \x60price\x60, \x60refund\x60, \x60my_bookings\x60, \x60travel_knowledge\x60.",
             "- Cần một tập hội thoại mới, gán nhãn sau khi đã đóng băng mô hình và cấu hình, để có ước lượng độc lập.", "",
             "Macro-F1 lấy trung bình trên 12 nhãn, tính 0 cho nhãn thiếu.", ""]
    table = ["| Mô hình | Tập sinh (accuracy / macro-F1) | Tập thật | Tập viết tay |",
             "|---|---:|---:|---:|"]
    for kind, scores in results.items():
        cells = [f"{s['accuracy']:.4f} / {s['macroF1']:.4f}" for s in scores.values()]
        table.append("| " + " | ".join([NAMES[kind], *cells]) + " |")
    print("\n".join(table))
    lines += table + ["", f"Chọn {NAMES[model['kind']]} theo macro-F1 ngoài fold, C = {c:g}. "
                      f"Ngưỡng chính {model['threshold']}, ngưỡng nhãn thứ hai 0,25.", "",
                      "### Độ phủ theo ngưỡng của mô hình đã chọn", "",
                      "Mỗi ô ghi số câu đạt ngưỡng / tổng số câu và accuracy trên số câu đạt ngưỡng. "
                      "Dấu — biểu thị tập rỗng.", "",
                      "| Ngưỡng | Ngoài fold | Thật | Viết tay |", "|---|---:|---:|---:|"]
    for label, t in [(f"{i/10:.1f}", i/10) for i in range(3, 10)] + [("Đã chọn", model["threshold"])]:
        cells = []
        for (_, truth), probs in zip(sets, probabilities):
            mask = probs.max(axis=1) >= t
            value = f"{(CLASSES[probs[mask].argmax(axis=1)] == truth[mask]).mean():.2%}" if mask.any() else "—"
            cells.append(f"{mask.sum()}/{len(truth)} ({value})")
        lines.append("| " + " | ".join([label, *cells]) + " |")
    lines += ["", "### Ma trận nhầm lẫn của mô hình đã chọn", "",
              "Hàng là nhãn thật. Các cột là nhãn dự đoán theo thứ tự " + ", ".join(CLASSES) + ".", ""]
    for name, (_, truth), probs in zip(SETS, sets, probabilities):
        matrix = confusion_matrix(truth, CLASSES[probs.argmax(axis=1)], labels=CLASSES)
        lines += [f"#### {name}", "", "| Nhãn | " + " | ".join(map(str, range(1, 13))) + " |",
                  "|---|" + "---:|" * len(CLASSES)]
        lines += [f"| {i}. {label} | " + " | ".join(map(str, row)) + " |"
                  for i, (label, row) in enumerate(zip(CLASSES, matrix), 1)]
        lines.append("")
    path = HERE.parents[1] / "reports" / "chat-router-eval.md"
    later = ""
    if path.exists():
        _, marker, tail = path.read_text(encoding="utf-8").partition("\n## 2")
        later = marker + tail
    path.write_text("\n".join(lines) + later, encoding="utf-8")


def main():
    rows, real, handwritten = [load_data(DATA / name) for name in
                               ("train.jsonl", "test_real.jsonl", "test_handwritten.jsonl")]
    scored_real = [r for r in real if r["label"] != "context"]
    sets = [(np.array([r["text"] for r in subset]), np.array([r["label"] for r in subset]))
            for subset in (rows, scored_real, handwritten)]
    texts, truth = sets[0]
    groups = sentence_groups(texts, truth)
    splits = grouped_splits(truth, groups)
    if not splits:
        raise ValueError("Can it nhat 2 nhom moi nhan de kiem dinh cheo.")
    inner_splits = [grouped_splits(truth[idx], groups[idx]) for idx, _ in splits]
    rules = json.loads((HERE / "rules.json").read_text(encoding="utf-8"))
    results = {"rules": {name: score(y, rule_predictions(x, rules)) for name, (x, y) in zip(SETS, sets)}}
    candidates = {}
    for kind in ("softmax", "ovr_sigmoid"):
        if kind == "ovr_sigmoid" and not all(inner_splits):
            continue
        trials = []
        for c in (0.5, 2.0):
            oof = np.empty((len(truth), len(CLASSES)))
            for (idx, held), inner in zip(splits, inner_splits):
                clf = estimator(kind, c, inner).fit(texts[idx], truth[idx])
                oof[held] = clf.predict_proba(texts[held])
            trials.append((score(truth, CLASSES[oof.argmax(axis=1)]), c, oof))
        scores, c, oof = max(trials, key=lambda trial: trial[0]["macroF1"])
        clf = estimator(kind, c, splits).fit(texts, truth)
        probabilities = [oof] + [clf.predict_proba(x) for x, _ in sets[1:]]
        results[kind] = {name: score(y, CLASSES[p.argmax(axis=1)])
                         for name, (_, y), p in zip(SETS, sets, probabilities)}
        candidates[kind] = (c, clf, probabilities)
    kind = max(candidates, key=lambda k: results[k][SETS[0]]["macroF1"])
    c, clf, probabilities = candidates[kind]
    threshold = choose_threshold(probabilities[0], np.searchsorted(CLASSES, truth))
    model = export(clf, kind, threshold, results)
    probes = [r["text"] for r in real + handwritten]
    predictions = [dict(text=t, probs=dict(zip(clf.classes_, p))) for t, p in
                   zip(probes, clf.predict_proba(probes))]
    for name, obj in (("model.json", model), ("predictions.json", predictions)):
        (HERE / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"),
                                            allow_nan=False) + "\n", encoding="utf-8")
    report(model, results, sets, probabilities, len(real) - len(scored_real), len(splits), c, groups)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
