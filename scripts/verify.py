"""toc-exercises 全量静态验证：结构/答案合法性、零图灵班超纲断言、KaTeX 全公式实渲染、零隐私泄露扫描。"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
FIG_DIR = ROOT / "app" / "assets" / "figs"
IGNORED_DIRS = {"vendor", ".git", "dist", "__pycache__", "_work"}


def load_json(name: str):
    path = DATA_DIR / name
    if not path.exists():
        raise AssertionError(f"缺少数据文件: {name}")
    return json.loads(path.read_text(encoding="utf-8"))


def walk_strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for child in value.values():
            yield from walk_strings(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk_strings(child)


def validate_objective(payload: dict) -> None:
    questions = payload.get("questions")
    assert isinstance(questions, list) and len(questions) >= 138, f"objective 题数不足: {len(questions) if isinstance(questions, list) else None}"
    ids = [q["id"] for q in questions]
    assert len(ids) == len(set(ids)), "objective 存在重复 ID"

    required = (
        [f"gs26-q1-{i:02d}" for i in range(1, 11)]
        + [f"gs26-q2-{i:02d}" for i in range(1, 11)]
        + [f"zq26-q1-{i:02d}" for i in range(1, 21)]
        + [f"zq26-q2-{i:02d}" for i in range(1, 21)]
        + [f"zq26-q3-{i:02d}" for i in range(1, 19)]
        + ["zq26-q3-21", "zq26-q3-22a", "zq26-q3-22b"]
        + [f"exam17-tf-{c}" for c in "abcdefghijkl"]
        + [f"exam19-tf-{c}" for c in "abcdefghijkl"]
        + [f"exam23-tf-{c}" for c in "abcdefgh"]
        + [f"exam23-mc-{c}" for c in "abcd"]
        + ["exam25t-tf-a", "exam25t-tf-d", "exam25t-tf-e", "exam25t-tf-f"]
        + [f"exam25-tf-{i:02d}" for i in range(1, 8)]
        + [f"jxg24-mid-{i:02d}" for i in range(1, 5)]
        + [f"exam21-tf-{i:02d}" for i in range(1, 7)]
    )
    missing = sorted(set(required) - set(ids))
    assert not missing, f"缺少必需题号: {missing}"

    # 必须保留 p.50 郑乾 Quiz 2 原题 20
    q20 = next(q for q in questions if q["id"] == "zq26-q2-20")
    assert q20.get("pdfPage") == 50 and "n^5" in q20["explanation"], "zq26-q2-20 (p.50) 校验失败"

    # 严禁混入图灵班超纲 6 题（p.49 WSAT、p.58-59 1b/1c/1g/1h/1i/1j）及郑乾 Q3 P/NP 超纲拓展（Q19–Q20）
    forbidden_ids = {"exam25t-tf-b", "exam25t-tf-c", "exam25t-tf-g", "exam25t-tf-h", "exam25t-tf-i", "exam25t-tf-j", "zq26-q3-19", "zq26-q3-20"}
    assert not (forbidden_ids & set(ids)), f"混入禁止的超纲题 ID: {forbidden_ids & set(ids)}"
    forbidden_pat = re.compile(r"\bWSAT\b|\bBPP\b|\{OR,\s*NOT\}|error rate at most|probabilistic Turing machine|m2\^n|f,\s*g\s*\\in\s*P", re.I)
    leaking = [q["id"] for q in questions if forbidden_pat.search(" ".join(walk_strings(q)))]
    assert not leaking, f"客观题中检测到图灵班超纲内容: {leaking}"

    # 校验每一题字段、全英题干选项（零汉字）与合法答案
    cjk_pat = re.compile(r"[\u4e00-\u9fff]")
    for q in questions:
        assert q["type"] in {"tf", "single", "multi", "fill"}, f"非法题型: {q['id']}"
        assert q["chapter"] in {"Ch1", "Ch2", "Ch3", "Ch4", "Ch5"}, f"非法章节: {q['id']}"
        assert q["stem"].strip() and q["explanation"].strip(), f"题干或解析为空: {q['id']}"
        assert not cjk_pat.search(q["stem"]), f"题干含中文字符（须全英文闭卷口径）: {q['id']}"
        opts = q["options"]
        assert isinstance(opts, list)
        for o in opts:
            assert not cjk_pat.search(o["text"]), f"选项含中文字符（须全英文闭卷口径）: {q['id']} {o['key']}"
        keys = {o["key"] for o in opts}
        if q["type"] == "tf":
            assert q["answer"] in {"T", "F"} and keys == {"T", "F"}, f"判断题格式错: {q['id']}"
        elif q["type"] == "single":
            assert isinstance(q["answer"], str) and q["answer"] in keys and len(opts) >= 2, f"单选题格式错: {q['id']}"
        elif q["type"] == "multi":
            assert isinstance(q["answer"], list) and len(q["answer"]) >= 1 and set(q["answer"]).issubset(keys), f"多选题格式错: {q['id']}"
        else:
            assert opts == [] and isinstance(q["answer"], str) and q["answer"].strip(), f"填空题格式错: {q['id']}"
        if q.get("figure"):
            assert (ROOT / "app" / q["figure"]).is_file(), f"缺少配图: {q['figure']}"

    joined = "\n".join(walk_strings(payload))
    assert "p.46" in joined and "p.37" in joined and "nofound404" in joined, "客观题库缺少完整勘误清单"


def validate_classify(payload: dict) -> None:
    langs = payload.get("languages", [])
    assert len(langs) >= 40, f"分类语言数不足: {len(langs)}"
    ids = [x["id"] for x in langs]
    assert len(ids) == len(set(ids)), "分类题 ID 重复"
    assert len({x["language"] for x in langs}) == len(langs), "分类题存在重复语言表达式"
    valid_cats = {"Regular", "CFL (非正则)", "Recursive (非CFL)", "RE (非Recursive)", "non-RE"}
    assert set(x["category"] for x in langs) == valid_cats, "分类档位不完整或含非法档位"

    cm = payload.get("closureMatrix", {})
    assert len(cm) == 12, f"封闭性运算数量应为 12，实际 {len(cm)}"
    # 数学关键红线断言：RE 对对称差不封闭；全部四类对无限并不封闭；CFL 对交/补/差/对称差/R-L 不封闭
    sym_key = next(k for k in cm if "对称差" in k)
    inf_key = next(k for k in cm if "无限并" in k)
    assert cm[sym_key]["RE"]["closed"] is False, "数学错误：RE 对对称差不封闭"
    for cls_name in ("Regular", "CFL", "Recursive", "RE"):
        assert cm[inf_key][cls_name]["closed"] is False, f"数学错误：{cls_name} 对任意无限并不封闭"


def validate_cards(payload: dict) -> None:
    cards = payload.get("cards", [])
    assert len(cards) == 18, f"证明卡数量应为 18，实际 {len(cards)}"
    ids = [c["id"] for c in cards]
    assert len(ids) == len(set(ids)), "证明卡 ID 重复"
    assert sum(1 for c in cards if c["kind"] == "theorem") == 8
    assert sum(1 for c in cards if c["kind"] == "mechanism") == 2
    assert sum(1 for c in cards if c["kind"] == "reduction") == 8
    # 检查三带 UTM 必须严格遵循 Lewis 5.2 节（带 1 模拟纸带，带 2 机器编码）
    utm = next(c for c in cards if c["id"] == "card-mech-01")
    assert "带 1 = 模拟纸带" in " ".join(utm.get("keyPoints", [])) and "带 2 = 机器编码" in " ".join(utm.get("keyPoints", [])), "UTM 卡片未正确标注 Lewis 5.2 节带 1/带 2 约定"
    # 检查每张归约卡必须具备结构化五要素
    for c in cards:
        assert len(c.get("englishSkeleton", "")) >= 120, f"卡片骨架过于单薄: {c['id']}"
        if c["kind"] == "reduction":
            fe = c.get("fiveElements", {})
            for field in ("verdict", "baselineAndDirection", "construction", "malformedInput", "equivalence"):
                assert fe.get(field), f"归约卡 {c['id']} 缺少五要素字段 {field}"


def privacy_scan(target_dir: Path = ROOT) -> None:
    unix_pat = "|".join(re.escape(v) for v in ["/" + "Users/", "/" + "home/"])
    patterns = [
        ("Windows 绝对路径", re.compile(r"(?i)(?<![A-Za-z0-9_])[A-Z]:(?:\\|/(?:desk|Users|Documents|Windows|Program)/)")),
        ("Unix 家目录路径", re.compile(r"(?<!\w)(?:" + unix_pat + r")[^/\s\"']+/")),
        ("访问令牌/密钥", re.compile(r"\b(?:github_pat_[A-Za-z0-9_]{10,}|ghp_[A-Za-z0-9]{10,}|gho_[A-Za-z0-9]{10,})\b")),
        ("长数字疑似学号", re.compile(r"(?<![\d.])3\d{9}(?![\d.])")),
    ]
    username = os.environ.get("USERNAME", "").strip()
    if len(username) >= 4:
        patterns.append(("本机用户名", re.compile(re.escape(username), re.I)))

    hits: list[str] = []
    for path in sorted(target_dir.rglob("*")):
        if not path.is_file():
            continue
        rel_parts = path.relative_to(target_dir).parts
        if any(part in IGNORED_DIRS for part in rel_parts):
            continue
        if path.suffix.lower() not in {".html", ".js", ".mjs", ".cjs", ".css", ".json", ".md", ".py", ".yml", ".yaml", ".txt"}:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        # 对 JSON 文件解码字符串后再检查，避免合法换行转义触发盘符误报
        scan_targets = [text]
        if path.suffix.lower() == ".json":
            try:
                parsed = json.loads(text)
                scan_targets = list(walk_strings(parsed))
            except Exception:
                scan_targets = [text]
        matched = False
        for segment in scan_targets:
            for label, pat in patterns:
                if pat.search(segment):
                    hits.append(f"{path.relative_to(target_dir).as_posix()}: 命中{label}（已脱敏）")
                    matched = True
                    break
            if matched:
                break
    assert not hits, "隐私扫描失败:\n  " + "\n  ".join(hits[:10])


def latex_check(payloads: list[dict]) -> int:
    formulas: list[str] = []
    token = re.compile(r"\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$")
    for payload in payloads:
        for text in walk_strings(payload):
            for m in token.finditer(text):
                formulas.append(m.group(1) if m.group(1) is not None else m.group(2))

    node_script = """
const fs = require('fs');
const vm = require('vm');
const source = fs.readFileSync('./vendor/katex/katex.min.js', 'utf8');
const mod = { exports: {} };
vm.runInNewContext(source, { module: mod, exports: mod.exports, console });
const katex = mod.exports;
const formulas = JSON.parse(fs.readFileSync(0, 'utf8'));
for (let i = 0; i < formulas.length; i++) {
  try {
    katex.renderToString(formulas[i], { throwOnError: true });
  } catch (err) {
    console.error(`Formula #${i} failed: ${formulas[i]} => ${err.message}`);
    process.exit(1);
  }
}
console.log(formulas.length);
"""
    proc = subprocess.run(
        ["node", "-e", node_script],
        cwd=ROOT,
        input=json.dumps(formulas, ensure_ascii=False),
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if proc.returncode != 0:
        raise AssertionError(f"KaTeX 公式校验失败:\n{proc.stderr.strip()}")
    return int(proc.stdout.strip() or 0)


def main() -> None:
    objective = load_json("objective-bank.json")
    classify = load_json("classify-bank.json")
    cards = load_json("proof-cards.json")
    load_json("manifest.json")

    validate_objective(objective)
    validate_classify(classify)
    validate_cards(cards)
    privacy_scan(ROOT)
    formula_count = latex_check([objective, classify, cards])

    dist_types: dict[str, int] = {}
    for q in objective["questions"]:
        dist_types[q["type"]] = dist_types.get(q["type"], 0) + 1
    figs = len(list(FIG_DIR.glob("*.png")))
    print("VERDICT: PASS")
    print(f"objective={len(objective['questions'])} classify={len(classify['languages'])} cards={len(cards['cards'])}")
    print(f"types={json.dumps(dist_types, ensure_ascii=False, sort_keys=True)} figures={figs} latex={formula_count}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"VERDICT: BLOCK\n{exc}", file=sys.stderr)
        sys.exit(1)
