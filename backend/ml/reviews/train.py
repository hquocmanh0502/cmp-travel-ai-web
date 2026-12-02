"""Huan luyen mo hinh cam xuc theo khia canh cho danh gia tour.

Moi khia canh: (1) logistic "co nhac toi khong" + nguong rieng, (2) logistic 3 cuc
(negative / neutral / positive) chi tren cau co nhac. Dac trung TF-IDF word + char
(cung dinh dang ml/router de Node suy luan, test doi chieu tests/ml-models.test.js).

    python backend/ml/reviews/train.py      (hoac: cd backend && npm run train:reviews)

Tap huan luyen: data/generated.jsonl (Gemini). Tap kiem tra chinh: data/test_handwritten.jsonl
(viet tay, KHONG dung de chon C hay nguong).
"""
import json
import re
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer, strip_accents_unicode
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import FeatureUnion

ASPECTS = ["guide", "accommodation", "transportation", "food", "activities", "valueForMoney"]
POLARITIES = ["negative", "neutral", "positive"]
NAMES_VI = {"guide": "Hướng dẫn viên", "accommodation": "Khách sạn", "transportation": "Di chuyển",
            "food": "Ăn uống", "activities": "Hoạt động", "valueForMoney": "Giá cả"}
HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
REPORT = HERE.parent.parent / "reports" / "review-aspects-eval.md"
C_GRID = [0.3, 1.0, 3.0, 10.0]
N_FOLDS = 5


# ------------------------------------------------------------------ du lieu

def load_jsonl(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()]


def tour_of(key):
    return key.rsplit("#", 1)[0]


def group_splits(keys, n):
    """K-fold chia theo tour: moi tour chi nam o mot phia (tranh hoc thuoc ten dia danh)."""
    groups = [tour_of(k) for k in keys]
    return list(GroupKFold(n_splits=n).split(np.zeros(len(keys)), groups=groups))


# ------------------------------------------------------------------ baseline tu dien

def norm(text):
    text = unicodedata.normalize("NFKD", text.lower().replace("đ", "d"))
    return "".join(c for c in text if not unicodedata.combining(c))


def load_lexicon():
    return json.loads((HERE / "lexicon.json").read_text(encoding="utf-8"))


def _has(words, clause):
    return sum(1 for w in words if re.search(r"(?<!\w)" + re.escape(w) + r"(?!\w)", clause))


def _sentiment(clause, lex):
    tokens = clause.split()
    pos = neg = 0
    for w in lex["positive"]:
        for m in re.finditer(r"(?<!\w)" + re.escape(w) + r"(?!\w)", clause):
            before = clause[:m.start()].split()[-2:]
            if any(b in lex["negators"] for b in before):
                neg += 1
            else:
                pos += 1
    neg += _has(lex["negative"], clause)
    neu = _has(lex["neutral"], clause)
    if neg > pos:
        return "negative"
    if pos > neg:
        return "positive"
    if neu or tokens:
        return "neutral" if neu or pos == neg else None
    return None


def _clauses(text):
    return [c.strip() for c in re.split(r"[.!?;,]|\bbut\b|\bthough\b|\balthough\b|\bnhung\b|\btuy\b", norm(text)) if c.strip()]


def lexicon_polarity(text, aspect, lex):
    """Cuc cua mot khia canh theo tu dien (menh de chua tu khoa, neu khong co thi ca cau)."""
    parts = [c for c in _clauses(text) if _has(lex["aspects"][aspect], c)] or [norm(text)]
    votes = [s for s in (_sentiment(c, lex) for c in parts) if s]
    if not votes:
        return "neutral"
    return max(POLARITIES, key=lambda p: (votes.count(p), p == "neutral"))


def lexicon_predict(text, lex):
    found = {}
    for clause in _clauses(text):
        for aspect in ASPECTS:
            if _has(lex["aspects"][aspect], clause) and aspect not in found:
                found[aspect] = lexicon_polarity(text, aspect, lex)
    return found


# ------------------------------------------------------------------ chi so

def pair_f1(gold, pred):
    tp = n_pred = n_gold = 0
    for g, p in zip(gold, pred):
        gp, pp = set(g.items()), set(p.items())
        tp += len(gp & pp)
        n_pred += len(pp)
        n_gold += len(gp)
    if not tp:
        return 0.0
    precision, recall = tp / n_pred, tp / n_gold
    return 2 * precision * recall / (precision + recall)


def mention_scores(gold, pred):
    out = {}
    for a in ASPECTS:
        y = [a in g for g in gold]
        yh = [a in p for p in pred]
        out[a] = f1_score(y, yh, zero_division=0)
    y_all = [a in g for g in gold for a in ASPECTS]
    yh_all = [a in p for p in pred for a in ASPECTS]
    out["micro"] = f1_score(y_all, yh_all, zero_division=0)
    return out


def polarity_scores(gold, forced):
    """forced[i][a] = cuc du doan cho khia canh a (ep du doan tren moi khia canh that)."""
    y, yh = [], []
    for g, f in zip(gold, forced):
        for a, p in g.items():
            y.append(p)
            yh.append(f[a])
    acc = float(np.mean([a == b for a, b in zip(y, yh)])) if y else 0.0
    return {"accuracy": acc, "macroF1": f1_score(y, yh, labels=POLARITIES, average="macro", zero_division=0), "n": len(y)}


# ------------------------------------------------------------------ mo hinh

# Menh de: tach theo dau cau va tu tuong phan (tren chuoi da bo dau, chu thuong).
# Phai giong het CLAUSE_SPLIT trong services/reviewAspects.js.
CLAUSE_SPLIT = re.compile(r"[.!?;\n]+|(?<!\w)(?:but|however|although|though|whereas|nhung|tuy nhien)(?!\w)")


def clauses(text):
    t = strip_accents_unicode(text.lower())
    parts = [p.strip() for p in CLAUSE_SPLIT.split(t)]
    return [p for p in parts if p] or [t]


def vectorizer():
    def vec(analyzer, ngram):
        return TfidfVectorizer(analyzer=analyzer, ngram_range=ngram, sublinear_tf=True,
                               strip_accents="unicode", min_df=2)
    return FeatureUnion([("word", vec("word", (1, 2))), ("char_wb", vec("char_wb", (2, 5)))])


class AspectModel:
    def __init__(self, c):
        self.c = c

    def fit(self, texts, labels):
        self.vec = vectorizer()
        X = self.vec.fit_transform(texts)
        self.mention, self.polarity = {}, {}
        for a in ASPECTS:
            y = np.array([a in l for l in labels])
            self.mention[a] = LogisticRegression(C=self.c, max_iter=3000, class_weight="balanced").fit(X, y)
            rows = [i for i, l in enumerate(labels) if a in l]
            yp = [labels[i][a] for i in rows]
            if sorted(set(yp)) != POLARITIES:
                raise ValueError(f"{a}: thieu cuc trong tap huan luyen {sorted(set(yp))}")
            self.polarity[a] = LogisticRegression(C=self.c, max_iter=3000, class_weight="balanced").fit(X[rows], yp)
        return self

    def proba(self, texts):
        X = self.vec.transform(texts)
        mention = {a: self.mention[a].predict_proba(X)[:, 1] for a in ASPECTS}
        polarity = {a: self.polarity[a].predict_proba(X) for a in ASPECTS}
        return mention, polarity

    def proba_clauses(self, texts):
        """Cuc cua moi khia canh lay tu menh de co xac suat nhac toi khia canh do cao nhat."""
        splits = [clauses(t) for t in texts]
        flat = [c for sp in splits for c in sp]
        cm, cp = self.proba(flat)
        out = {a: np.zeros((len(texts), 3)) for a in ASPECTS}
        start = 0
        for i, sp in enumerate(splits):
            rows = range(start, start + len(sp))
            for a in ASPECTS:
                j = max(rows, key=lambda r: (cm[a][r], -r))
                out[a][i] = cp[a][j]
            start += len(sp)
        return out


def decode(mention, polarity, thresholds, n):
    pred, forced = [], []
    for i in range(n):
        f = {a: POLARITIES[int(np.argmax(polarity[a][i]))] for a in ASPECTS}
        forced.append(f)
        pred.append({a: f[a] for a in ASPECTS if mention[a][i] >= thresholds[a]})
    return pred, forced


def oof(texts, labels, keys, c):
    n = len(texts)
    mention = {a: np.zeros(n) for a in ASPECTS}
    polarity = {a: np.zeros((n, 3)) for a in ASPECTS}
    clause = {a: np.zeros((n, 3)) for a in ASPECTS}
    for train, test in group_splits(keys, N_FOLDS):
        m = AspectModel(c).fit([texts[i] for i in train], [labels[i] for i in train])
        mp, pp = m.proba([texts[i] for i in test])
        cp = m.proba_clauses([texts[i] for i in test])
        for a in ASPECTS:
            mention[a][test] = mp[a]
            polarity[a][test] = pp[a]
            clause[a][test] = cp[a]
    return mention, {"whole": polarity, "clause": clause}


def choose_thresholds(mention, labels):
    out = {}
    for a in ASPECTS:
        y = np.array([a in l for l in labels])
        grid = np.arange(0.2, 0.81, 0.05)
        out[a] = float(max(grid, key=lambda t: (f1_score(y, mention[a] >= t, zero_division=0), -abs(t - 0.5))))
    return out


def export(model, thresholds, metrics):
    features = []
    for analyzer, vec in model.vec.transformer_list:
        features.append(dict(analyzer=analyzer, ngram=list(vec.ngram_range),
                             vocab={k: int(v) for k, v in vec.vocabulary_.items()},
                             idf=vec.idf_.tolist(), sublinearTf=vec.sublinear_tf))
    return dict(
        version=1, trainedAt=datetime.now(timezone.utc).isoformat(), aspects=ASPECTS,
        unicodeVersion=unicodedata.unidata_version,
        preprocess=dict(lowercase=True, stripAccents="unicode"), features=features,
        mention={a: dict(coef=model.mention[a].coef_[0].tolist(), intercept=float(model.mention[a].intercept_[0]),
                         threshold=thresholds[a]) for a in ASPECTS},
        polarity={a: dict(labels=model.polarity[a].classes_.tolist(), coef=model.polarity[a].coef_.tolist(),
                          intercept=model.polarity[a].intercept_.tolist()) for a in ASPECTS},
        metrics=metrics)


# ------------------------------------------------------------------ bao cao

def pct(x):
    return f"{100 * x:.1f}%"


def report(meta, res):
    L = ["# Đánh giá mô hình cảm xúc theo khía cạnh (đánh giá tour)", "",
         f"> Sinh bởi `python backend/ml/reviews/train.py` lúc {meta['trainedAt']}.",
         f"> Tập huấn luyện: {meta['nTrain']} đánh giá do Gemini viết ({meta['nLong']} đánh giá đầy đủ `data/generated.jsonl`"
         + (f" + {meta['nShort']} đánh giá ngắn `data/generated_short.jsonl`" if meta['nShort'] else "") + "), "
         f"{meta['nTours']} tour. Kiểm tra chéo {N_FOLDS} fold **chia theo tour** (tour ở tập kiểm tra không có trong tập huấn luyện).",
         f"> Tập kiểm tra chính: {meta['nHand']} câu viết tay (`data/test_handwritten.jsonl`), "
         f"{meta['nHandVi']} câu tiếng Việt (có câu không dấu, viết tắt); soạn riêng với sự hỗ trợ của trợ lý AI Claude (không do Gemini sinh), không dùng để chọn tham số.",
         f"> Mô hình: TF-IDF word (1,2) + char (2,5), mỗi khía cạnh 2 hồi quy logistic (nhắc tới / cực). C = {meta['C']} chọn theo F1 cặp ngoài fold.", "",
         "## 1. Kết quả chính", "",
         "| Phương pháp | Tập | Phát hiện khía cạnh (micro-F1) | Cực: accuracy | Cực: macro-F1 | F1 cặp (khía cạnh, cực) |",
         "|---|---|---:|---:|---:|---:|"]
    for name, label in [("lexicon", "Từ điển từ khoá (baseline)"), ("model", "**Mô hình**")]:
        for split, sl in [("cv", "Ngoài fold (Gemini)"), ("hand", "Viết tay")]:
            r = res[name][split]
            L.append(f"| {label} | {sl} | {pct(r['mention']['micro'])} | {pct(r['polarity']['accuracy'])} | "
                     f"{pct(r['polarity']['macroF1'])} | {pct(r['pair'])} |")
    L += ["", "Cực được chấm trên các khía cạnh **có thật** trong nhãn (tách khỏi lỗi phát hiện). "
          "F1 cặp tính đúng khi cả khía cạnh lẫn cực đều đúng.", "",
          "## 2. Phát hiện khía cạnh theo từng khía cạnh (F1)", "",
          "| Khía cạnh | Ngưỡng | Từ điển, viết tay | Mô hình, ngoài fold | Mô hình, viết tay |", "|---|---:|---:|---:|---:|"]
    for a in ASPECTS:
        L.append(f"| {NAMES_VI[a]} | {meta['thresholds'][a]:.2f} | {pct(res['lexicon']['hand']['mention'][a])} | "
                 f"{pct(res['model']['cv']['mention'][a])} | {pct(res['model']['hand']['mention'][a])} |")
    if meta["v1"]:
        a, b = meta["v1"]["hand"], res["model"]["hand"]
        L += ["", "## 3. Trước và sau khi bổ sung đánh giá ngắn (tập viết tay)", "",
              "| Phiên bản | Phát hiện (micro-F1) | Cực: accuracy | Cực: macro-F1 | F1 cặp |", "|---|---:|---:|---:|---:|",
              f"| v1: chỉ đánh giá đầy đủ | {pct(a['mention']['micro'])} | {pct(a['polarity']['accuracy'])} | {pct(a['polarity']['macroF1'])} | {pct(a['pair'])} |",
              f"| **v2: + đánh giá ngắn (dùng trên dashboard)** | {pct(b['mention']['micro'])} | {pct(b['polarity']['accuracy'])} | {pct(b['polarity']['macroF1'])} | {pct(b['pair'])} |",
              "", "v1 thua baseline từ điển trên tập viết tay: đánh giá Gemini dài trung bình ~320 ký tự, câu viết tay ~64 ký tự, "
              "nhiều câu viết tắt / không dấu. Đánh giá ngắn được bổ sung **sau khi** thấy kết quả này, nên v2 trên tập viết tay "
              "là kết quả sau chỉnh, không phải ước lượng độc lập. Tập viết tay vẫn không dùng để chọn C hay ngưỡng."]
    cw, cc = meta["cvByMode"]["whole"], meta["cvByMode"]["clause"]
    hw, hc = meta["handByMode"]["whole"], meta["handByMode"]["clause"]
    L += ["", "### Cực theo cả câu hay theo mệnh đề", "",
          "Câu trộn khen và chê (\"HDV tuyệt vời nhưng đồ ăn quá tệ\") làm mô hình gán cực của cả câu cho mọi khía cạnh. "
          "Cách theo mệnh đề: vẫn phát hiện khía cạnh trên cả câu, nhưng cực của mỗi khía cạnh lấy từ mệnh đề "
          "(tách theo dấu câu và từ tương phản but / however / nhưng / tuy nhiên) có xác suất nhắc tới khía cạnh đó cao nhất.", "",
          "| Cách tính cực | F1 cặp ngoài fold (Gemini) | F1 cặp viết tay | Cực accuracy viết tay |", "|---|---:|---:|---:|",
          f"| Cả câu | {pct(cw)} | {pct(hw['pair'])} | {pct(hw['polarity']['accuracy'])} |",
          f"| Theo mệnh đề | {pct(cc)} | {pct(hc['pair'])} | {pct(hc['polarity']['accuracy'])} |", "",
          f"Chọn **{'theo mệnh đề' if meta['mode'] == 'clause' else 'cả câu'}** theo F1 cặp ngoài fold (không dùng tập viết tay). "
          "Cách theo mệnh đề cũng được thêm sau khi xem lỗi trên tập viết tay."]
    L += ["", "## 4. Giới hạn (cần nêu khi trình bày)", "",
          "- **Baseline từ điển được viết sau tập kiểm tra, bởi cùng một người** (có sẵn \"hdv\", \"ks\", \"dua don\"...), nên điểm của baseline trên tập viết tay bị thổi phồng; trên dữ liệu ngoài fold baseline thấp hơn hẳn.",
          "- Dữ liệu huấn luyện là **đánh giá mô phỏng** do Gemini viết theo điểm 6 khía cạnh cho trước; nhãn cực suy từ điểm (4–5 khen, 3 trung tính, 1–2 chê), khía cạnh được nhắc do chính Gemini khai báo.",
          "- Số liệu ngoài fold có thể cao hơn thực tế vì cùng một \"người viết\" (Gemini). Con số chính là **tập viết tay** (Claude viết, khác tác giả), nhưng chỉ có "
          f"{meta['nHand']} câu nên khoảng tin cậy rộng.",
          "- Ngưỡng phát hiện chọn trên dự đoán ngoài fold của chính tập huấn luyện nên F1 ngoài fold hơi lạc quan.",
          "- Mô hình dựa trên từ ngữ (n-gram): khó với mỉa mai, phủ định xa, hoặc câu so sánh."]
    REPORT.write_text("\n".join(L) + "\n", encoding="utf-8")


def evaluate_lexicon(rows, lex):
    gold = [r["labels"] for r in rows]
    pred = [lexicon_predict(r["text"], lex) for r in rows]
    forced = [{a: lexicon_polarity(r["text"], a, lex) for a in ASPECTS} for r in rows]
    return dict(mention=mention_scores(gold, pred), polarity=polarity_scores(gold, forced), pair=pair_f1(gold, pred))


def evaluate(gold, pred, forced):
    return dict(mention=mention_scores(gold, pred), polarity=polarity_scores(gold, forced), pair=pair_f1(gold, pred))


def fit_variant(rows, hand):
    """Chon C theo F1 cap ngoai fold, nguong theo OOF, huan luyen lai tren ca tap; cham tap viet tay."""
    texts, labels, keys = [r["text"] for r in rows], [r["labels"] for r in rows], [r["key"] for r in rows]
    best, by_mode = None, {}
    for c in C_GRID:
        mention, polarities = oof(texts, labels, keys, c)
        for mode, polarity in polarities.items():
            pred, _ = decode(mention, polarity, {a: 0.5 for a in ASPECTS}, len(texts))
            score = pair_f1(labels, pred)
            by_mode[(c, mode)] = score
            print(f"  C={c} cuc theo {mode}: F1 cap ngoai fold {score:.4f}")
            if not best or score > best[0]:
                best = (score, c, mode, mention, polarity)
    _, c, mode, mention, polarity = best
    thresholds = choose_thresholds(mention, labels)
    pred, forced = decode(mention, polarity, thresholds, len(texts))
    model = AspectModel(c).fit(texts, labels)
    hand_texts = [r["text"] for r in hand]
    hm, hp = model.proba(hand_texts)
    hc = model.proba_clauses(hand_texts)
    res_hand = {}
    for m_, pol in (("whole", hp), ("clause", hc)):
        ph, fh = decode(hm, pol, thresholds, len(hand))
        res_hand[m_] = evaluate([r["labels"] for r in hand], ph, fh)
    res = {"cv": evaluate(labels, pred, forced), "hand": res_hand[mode]}
    return dict(c=c, mode=mode, thresholds=thresholds, model=model, res=res, n=len(rows), keys=keys,
                cvByMode={m_: by_mode[(c, m_)] for m_ in ("whole", "clause")}, handByMode=res_hand)


def main():
    long_rows = load_jsonl(DATA / "generated.jsonl")
    short_path = DATA / "generated_short.jsonl"
    short_rows = load_jsonl(short_path) if short_path.exists() else []
    hand = load_jsonl(DATA / "test_handwritten.jsonl")
    lex = load_lexicon()

    print("v1: chi danh gia dai")
    v1 = fit_variant(long_rows, hand)
    final = v1
    if short_rows:
        print("v2: + danh gia ngan")
        final = fit_variant(long_rows + short_rows, hand)
    train = long_rows + (short_rows if final is not v1 else [])
    res = {"model": final["res"], "lexicon": {"cv": evaluate_lexicon(train, lex), "hand": evaluate_lexicon(hand, lex)}}

    meta = dict(trainedAt=datetime.now(timezone.utc).isoformat(), nTrain=final["n"], nLong=len(long_rows), nShort=len(short_rows) if final is not v1 else 0,
                nTours=len({tour_of(k) for k in final["keys"]}), nHand=len(hand), nHandVi=sum(r["lang"] == "vi" for r in hand),
                C=final["c"], thresholds=final["thresholds"], v1=v1["res"] if final is not v1 else None,
                mode=final["mode"], cvByMode=final["cvByMode"], handByMode=final["handByMode"])
    metrics = {name: {split: {"mentionMicroF1": r["mention"]["micro"], "polarityAccuracy": r["polarity"]["accuracy"],
                              "polarityMacroF1": r["polarity"]["macroF1"], "pairF1": r["pair"]}
                      for split, r in v.items()} for name, v in res.items()}
    model, thresholds = final["model"], final["thresholds"]
    out = export(model, thresholds, {**metrics, "C": final["c"], "nTrain": final["n"], "nHandwritten": len(hand)})
    out["polarityMode"] = final["mode"]
    (HERE / "model.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    sample = [r["text"] for r in hand] + [r["text"] for r in train[:40]]
    sm, sp = model.proba(sample)
    chosen = model.proba_clauses(sample) if final["mode"] == "clause" else sp
    decoded, _ = decode(sm, chosen, thresholds, len(sample))
    preds = [dict(text=t, mention={a: float(sm[a][i]) for a in ASPECTS},
                  polarity={a: dict(zip(model.polarity[a].classes_.tolist(), map(float, sp[a][i]))) for a in ASPECTS},
                  aspects=decoded[i])
             for i, t in enumerate(sample)]
    (HERE / "predictions.json").write_text(json.dumps(preds, ensure_ascii=False), encoding="utf-8")
    report(meta, res)
    for name in ("lexicon", "model"):
        for split in ("cv", "hand"):
            r = res[name][split]
            print(f"{name:8s} {split:5s} mention {r['mention']['micro']:.3f}  polarity acc {r['polarity']['accuracy']:.3f} "
                  f"macroF1 {r['polarity']['macroF1']:.3f}  pair {r['pair']:.3f}")


if __name__ == "__main__":
    sys.exit(main())
