"""Mo hinh B: phan nhom khach theo RFM + K-Means.

Dau vao: data/features.json (scripts/export-segment-features.js), data/personas.json (kieu hanh vi da sinh).
Dau ra : model.json (cho services/customerSegments.js), ../../reports/customer-segments-eval.md.

    cd backend && npm run train:segments
"""
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, silhouette_score
from sklearn.preprocessing import StandardScaler

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
REPORT = HERE.parent.parent / "reports" / "customer-segments-eval.md"
FEATURES = ["recencyDays", "frequency", "monetary", "avgSpend", "cancelRate"]
LOG_FEATURES = 4
K_RANGE = range(2, 9)
K_CHOICE = range(4, 8)
R, F, M, AVG, CANCEL = 0, 1, 2, 3, 4
HIGH_CANCEL = 0.15  # tam cum huy >= 15% booking -> nhom rieng (ngoai bang trong spec, xem ledger)

ACTIONS = {
    "VIP trung thành": "Chăm sóc riêng: ưu đãi hạng thành viên, mời trước tour mới và tour cao cấp.",
    "Sắp rời bỏ": "Gửi email \"nhớ bạn\" kèm mã giảm giá có hạn để kéo quay lại.",
    "Khách mới": "Gửi gợi ý tour tiếp theo và ưu đãi cho lần đặt thứ hai.",
    "Mua một lần": "Khảo sát lý do chưa quay lại, giới thiệu tour cùng khu vực đã đi.",
    "Hay hủy tour": "Gọi xác nhận trước ngày khởi hành, nhắc chính sách hủy và yêu cầu đặt cọc.",
    "Săn giá rẻ": "Thông báo tour giảm giá, mùa thấp điểm và combo tiết kiệm.",
    "Khách thường xuyên": "Tích điểm, gợi ý nâng hạng thành viên và tour theo sở thích.",
}


def transform(X):
    Z = np.asarray(X, dtype=float).copy()
    Z[:, :LOG_FEATURES] = np.log1p(np.clip(Z[:, :LOG_FEATURES], 0, None))
    return Z


def inverse(Z):
    X = np.asarray(Z, dtype=float).copy()
    X[:, :LOG_FEATURES] = np.expm1(X[:, :LOG_FEATURES])
    return X


def name_clusters(centers):
    """centers: tam cum (don vi goc, thu tu FEATURES) -> ten khong trung theo bang trong spec."""
    centers = np.asarray(centers, dtype=float)
    k = len(centers)
    names = [None] * k
    med_r, med_avg = np.median(centers[:, R]), np.median(centers[:, AVG])
    free = lambda: [i for i in range(k) if names[i] is None]  # noqa: E731

    recent = [i for i in free() if centers[i, R] < med_r] or free()
    names[max(recent, key=lambda i: centers[i, M])] = "VIP trung thành"

    single = sorted([i for i in free() if centers[i, F] < 1.5], key=lambda i: centers[i, R])
    for j, i in enumerate(single):
        names[i] = "Khách mới" if j == 0 and centers[i, R] < med_r else "Mua một lần"

    for i in free():
        if centers[i, CANCEL] >= HIGH_CANCEL and centers[i, F] >= 1.5:
            names[i] = "Hay hủy tour"

    repeat = free()
    if repeat:
        i = max(repeat, key=lambda i: centers[i, R])
        if centers[i, R] >= med_r:
            names[i] = "Sắp rời bỏ"
    if free():
        i = min(free(), key=lambda i: centers[i, AVG])
        if centers[i, AVG] < med_avg:
            names[i] = "Săn giá rẻ"
    for i in free():
        names[i] = "Khách thường xuyên"

    seen = Counter()
    out = []
    for n in names:
        seen[n] += 1
        out.append(n if seen[n] == 1 else f"{n} ({seen[n]})")
    return out


def quintile(values, reverse=False):
    """Diem 1..5 theo hang (xu ly dong hang bang thu tu xuat hien)."""
    order = np.argsort(np.argsort(-values if reverse else values, kind="stable"), kind="stable")
    return 1 + (order * 5 // len(values))


def rfm_rule_segments(X):
    """Baseline: luat RFM theo ngu phan vi (R: gan day = 5)."""
    X = np.asarray(X, dtype=float)
    r, m = quintile(X[:, R], reverse=True), quintile(X[:, M])
    out = []
    for i in range(len(X)):
        if X[i, F] <= 1:
            out.append("Khách mới" if r[i] >= 3 else "Mua một lần")
        elif r[i] >= 4 and m[i] >= 4:
            out.append("VIP trung thành")
        elif r[i] <= 2:
            out.append("Sắp rời bỏ")
        elif m[i] <= 2:
            out.append("Săn giá rẻ")
        else:
            out.append("Khách thường xuyên")
    return out


def load():
    rows = json.loads((DATA / "features.json").read_text(encoding="utf-8"))["rows"]
    personas_path = DATA / "personas.json"
    personas = {p["userId"]: p["persona"] for p in json.loads(personas_path.read_text(encoding="utf-8"))} \
        if personas_path.exists() else {}
    return rows, personas


def ari(labels, ids, personas):
    pairs = [(l, personas[u]) for l, u in zip(labels, ids) if u in personas]
    return adjusted_rand_score([p for _, p in pairs], [l for l, _ in pairs]) if pairs else None, len(pairs)


def num(x):
    """So lieu co the thieu (silhouette khi luat chi ra 1 nhom, ARI khi khong co persona)."""
    return "không xác định" if x is None else f"{x:.3f}"


def fmt(x, nd=0):
    return f"{x:,.{nd}f}".replace(",", " ")


def main():
    rows, personas = load()
    ids = [r["userId"] for r in rows]
    X = np.array([[r[f] for f in FEATURES] for r in rows], dtype=float)
    scaler = StandardScaler().fit(transform(X))
    Z = scaler.transform(transform(X))

    runs = {}
    for k in K_RANGE:
        km = KMeans(n_clusters=k, n_init=20, random_state=0).fit(Z)
        runs[k] = (km, silhouette_score(Z, km.labels_))
        print(f"k={k}: silhouette {runs[k][1]:.3f}")
    k = max(K_CHOICE, key=lambda k: runs[k][1])
    km, sil = runs[k]
    centers = inverse(scaler.inverse_transform(km.cluster_centers_))
    names = name_clusters(centers)
    actions = [ACTIONS[n.split(" (")[0]] for n in names]
    labels = [names[c] for c in km.labels_]

    rules = rfm_rule_segments(X)
    rule_sil = silhouette_score(Z, rules) if len(set(rules)) > 1 else None
    km_ari, n_ari = ari(labels, ids, personas)
    rule_ari, _ = ari(rules, ids, personas)

    metrics = dict(k=k, silhouette=sil, silhouetteByK={str(kk): s for kk, (_, s) in runs.items()},
                   ruleSilhouette=rule_sil, ariVsPersona=km_ari, ruleAriVsPersona=rule_ari, nCustomers=len(rows))
    model = dict(version=1, trainedAt=datetime.now(timezone.utc).isoformat(), features=FEATURES, transform="log1p",
                 logFeatures=LOG_FEATURES, scaler=dict(mean=scaler.mean_.tolist(), scale=scaler.scale_.tolist()),
                 centroids=km.cluster_centers_.tolist(), centersOriginal=centers.tolist(), names=names, actions=actions,
                 sizes=[int((km.labels_ == c).sum()) for c in range(k)], metrics=metrics)
    report(model, X, labels, rules, ids, personas, n_ari)
    (HERE / "model.json").write_text(json.dumps(model, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Chon k={k} (silhouette {sil:.3f}); luat RFM {num(rule_sil)}; ARI K-Means {num(km_ari)}, luat {num(rule_ari)}")
    print("Nhom:", ", ".join(f"{n} ({s})" for n, s in zip(names, model["sizes"])))


def crosstab(labels, ids, personas, title):
    order = ["loyal_high", "regular", "bargain", "one_time", "lapsed", "new"]
    seen = sorted(set(labels))
    L = [f"**{title}**", "", "| Nhóm \\ kiểu đã sinh | " + " | ".join(order) + " |", "|---|" + "---:|" * len(order)]
    for s in seen:
        c = Counter(personas.get(u) for l, u in zip(labels, ids) if l == s)
        L.append(f"| {s} | " + " | ".join(str(c.get(p, 0)) for p in order) + " |")
    return L + [""]


def report(model, X, labels, rules, ids, personas, n_ari):
    m = model["metrics"]
    total_m = X[:, M].sum()
    L = ["# Đánh giá mô hình phân nhóm khách hàng (RFM + K-Means)", "",
         f"> Sinh bởi `npm run train:segments` lúc {model['trainedAt']}.",
         f"> {m['nCustomers']} khách có ít nhất một booking đã thanh toán. Đặc trưng: R (số ngày từ lần đặt gần nhất), "
         "F (số booking đã trả), M (tổng chi), chi trung bình mỗi chuyến, tỷ lệ hủy. "
         "R, F, M, chi trung bình biến đổi `log1p`, sau đó chuẩn hoá z-score. K-Means `n_init=20`, `random_state=0`.", "",
         "## 1. Chọn số nhóm k", "", "| k | Silhouette |", "|---:|---:|"]
    for k, s in m["silhouetteByK"].items():
        L.append(f"| {k} | {s:.3f}{' ← chọn' if int(k) == m['k'] else ''} |")
    L += ["", f"Chọn k trong khoảng **4–7** (k = {m['k']}, silhouette cao nhất trong khoảng): admin cần ít nhất 4 nhóm để có "
          "hành động khác nhau; k = 2–3 có thể có silhouette cao hơn nhưng chỉ tách \"mua nhiều / mua ít\", không dùng được.", "",
          "## 2. So với baseline luật RFM", "",
          "| Phương pháp | Silhouette (cùng không gian chuẩn hoá) | ARI so với kiểu hành vi đã sinh |", "|---|---:|---:|",
          f"| Luật RFM ngũ phân vị (baseline) | {num(m['ruleSilhouette'])} | {num(m['ruleAriVsPersona'])} |",
          f"| **K-Means (k = {m['k']})** | {num(m['silhouette'])} | {num(m['ariVsPersona'])} |", "",
          f"ARI tính trên {n_ari} khách có kiểu hành vi trong `personas.json`. **Đây là đáp án do chính script sinh dữ liệu "
          "tạo ra**, chỉ cho biết mô hình tìm lại được cấu trúc đã cài vào, không phải độ chính xác trên khách thật.", "",
          "## 3. Các nhóm (tâm cụm, đơn vị gốc)", "",
          "| Nhóm | Số khách | % doanh thu | R (ngày) | F | M | Chi TB/chuyến | Tỷ lệ hủy | Gợi ý hành động |",
          "|---|---:|---:|---:|---:|---:|---:|---:|---|"]
    for c, name in enumerate(model["names"]):
        idx = [i for i, l in enumerate(labels) if l == name]
        r, f, mm, avg, cr = model["centersOriginal"][c]
        share = X[idx, M].sum() / total_m if total_m else 0
        L.append(f"| {name} | {len(idx)} | {100 * share:.1f}% | {fmt(r)} | {f:.1f} | {fmt(mm)} | {fmt(avg)} | "
                 f"{100 * cr:.1f}% | {model['actions'][c]} |")
    L += ["", "Tâm cụm đổi lại đơn vị gốc từ không gian log1p, nên R/F/M ở đây là trung bình nhân của nhóm, "
          "không phải trung bình cộng.", "", "## 4. Đối chiếu với kiểu hành vi đã sinh", ""]
    L += crosstab(labels, ids, personas, "K-Means") + crosstab(rules, ids, personas, "Luật RFM")
    L += ["## 5. Giới hạn (cần nêu khi trình bày)", "",
          "- Dữ liệu là mô phỏng (`scripts/seed-ml-data.js`), sinh theo 6 kiểu hành vi; nhóm tìm được phản ánh cách sinh dữ liệu.",
          "- Silhouette chỉ đo độ tách giữa các nhóm, không đo nhóm có hữu ích cho kinh doanh hay không.",
          "- Tên nhóm đặt bằng luật trên tâm cụm; khi dữ liệu đổi, tên có thể đổi theo (chạy lại `npm run train:segments`).",
          "- Khách chưa có booking đã thanh toán không vào mô hình, được xếp nhóm \"Chưa đặt tour\".", ""]
    REPORT.write_text("\n".join(L), encoding="utf-8")


if __name__ == "__main__":
    main()
