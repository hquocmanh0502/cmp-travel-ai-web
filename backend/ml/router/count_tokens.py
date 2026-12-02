"""Uoc tinh token tiet kiem nho bo dinh tuyen (khong goi OpenAI).

    python backend/ml/router/count_tokens.py

Token dau vao cua 1 lan goi model = prompt he thong + spec cac cong cu duoc gui
(12 cong cu khi di duong lui, hoac route.tools). KHONG tinh lich su hoi thoai va
ket qua cong cu, nen muc tiet kiem thuc te tren moi cau tra loi se nho hon.
Quyet dinh dinh tuyen lay tu router.js that (dump_prompt.js).
Ghi bang vao muc 2 cua backend/reports/chat-router-eval.md.
"""
import json
import subprocess
import sys
from pathlib import Path

import tiktoken

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parent.parent
REPORT = BACKEND / "reports" / "chat-router-eval.md"
# Ban tiktoken cai san (0.5.2) chua co o200k_base cua gpt-4o -> dung cl100k_base (GPT-4).
# So token tuyet doi lech mot it, ti le tiet kiem gan nhu khong doi.
ENC = tiktoken.get_encoding("cl100k_base")
SECTION = "## 2. Token ước tính (không gọi OpenAI)"


def load(name):
    rows = [json.loads(l) for l in (HERE / "data" / name).read_text(encoding="utf-8").splitlines() if l.strip()]
    for r in rows:
        r["hasHistory"] = r["label"] == "context"  # cau tiep noi chi xuat hien khi da co luot truoc
    return rows


def dump(rows):
    res = subprocess.run(["node", str(HERE / "dump_prompt.js")], input=json.dumps(rows), capture_output=True,
                         text=True, encoding="utf-8", cwd=BACKEND, check=True)
    return json.loads(res.stdout)


def tok(obj):
    return len(ENC.encode(obj if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False)))


def summarize(name, rows, routes, sys_tokens, tool_tokens):
    all_tools = sum(tool_tokens.values())
    full = sys_tokens + all_tools
    sent, upper, reasons = [], [], {}
    for r, route in zip(rows, routes):
        reasons[route["reason"]] = reasons.get(route["reason"], 0) + 1
        tools = route["tools"] if not route["fallback"] else list(tool_tokens)
        sent.append(sys_tokens + sum(tool_tokens[t] for t in tools))
        # Can tren: neu moi cau deu duoc dinh tuyen theo nhan cua mo hinh
        label_tools = LABELS["tools"].get(route["label"]) if route["label"] else None
        upper.append(sys_tokens + sum(tool_tokens[t] for t in (label_tools or tool_tokens)))
    n = len(rows)
    routed = sum(1 for x in routes if not x["fallback"])
    avg = sum(sent) / n
    avg_upper = sum(upper) / n
    tool_part = avg - sys_tokens
    return {
        "name": name, "n": n, "routed": routed, "reasons": reasons, "full": full, "avg": avg,
        "saved_total": 1 - avg / full, "saved_tools": 1 - tool_part / all_tools,
        "avg_upper": avg_upper, "saved_upper": 1 - avg_upper / full,
    }


def main():
    rows = {n: load(n) for n in ("test_real.jsonl", "test_handwritten.jsonl")}
    flat = [r for rs in rows.values() for r in rs]
    d = dump(flat)
    sys_tokens = tok(d["systemPrompt"])
    tool_tokens = {t["name"]: tok(t["spec"]) for t in d["tools"]}
    out, i = [], 0
    for name, rs in rows.items():
        out.append(summarize(name, rs, d["routes"][i:i + len(rs)], sys_tokens, tool_tokens))
        i += len(rs)

    L = [SECTION, "",
         "> Sinh bởi `python backend/ml/router/count_tokens.py`. Đếm bằng `tiktoken` `cl100k_base` (bộ mã GPT-4; bản tiktoken trên máy chưa có `o200k_base` của gpt-4o, nên số token tuyệt đối lệch một ít, tỉ lệ tiết kiệm gần như không đổi).",
         "> Quyết định định tuyến lấy từ `router.js` thật (ngưỡng + câu tiếp nối + câu ghép). Câu nhãn `context` được coi là đã có lượt trước.",
         "> **Chỉ tính prompt hệ thống + mô tả công cụ** của một lần gọi model. Lịch sử hội thoại và kết quả công cụ không đổi theo router nên không tính; vì vậy % tiết kiệm trên mỗi câu trả lời thật sẽ nhỏ hơn. Số thật đo ở `scripts/eval-chat-router.js` khi có credit OpenAI.",
         "",
         f"Prompt hệ thống: **{sys_tokens}** token. Mô tả 12 công cụ: **{sum(tool_tokens.values())}** token. Gửi đủ (như hiện tại): **{sys_tokens + sum(tool_tokens.values())}** token mỗi lần gọi.",
         "",
         "| Tập | Số câu | Được định tuyến | Lý do đi đường lui | Token TB/lần gọi (hiện tại → có router) | Tiết kiệm phần công cụ | Tiết kiệm cả prompt | Cận trên (mọi câu được định tuyến) |",
         "|---|---|---|---|---|---|---|---|"]
    for s in out:
        fb = ", ".join(f"{k}: {v}" for k, v in sorted(s["reasons"].items()) if k not in ("confident", "two intents")) or "—"
        L.append(f"| {s['name']} | {s['n']} | {s['routed']} ({s['routed'] / s['n']:.0%}) | {fb} | {s['full']} → {s['avg']:.0f} | "
                 f"{s['saved_tools']:.1%} | {s['saved_total']:.1%} | {s['saved_upper']:.1%} |")
    top = sorted(tool_tokens.items(), key=lambda kv: -kv[1])
    L += ["", "Mô tả công cụ lớn nhất: " + ", ".join(f"`{k}` {v}" for k, v in top[:3]) + " token.", ""]
    section = "\n".join(L)

    text = REPORT.read_text(encoding="utf-8")
    text = text.split(SECTION)[0].rstrip() + "\n\n" + section
    REPORT.write_text(text, encoding="utf-8")
    print(section)


LABELS = json.loads((HERE / "labels.json").read_text(encoding="utf-8"))

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
