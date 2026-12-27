"""toc-exercises 题库辅助脚本：支持从 60 页矢量分类题集重建 16 张高清配图，以及合并 data/supplements/*.json 增量题库。"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
SUPPLEMENTS_DIR = DATA_DIR / "supplements"
FIG_DIR = ROOT / "app" / "assets" / "figs"

# 16 张客观题高清矢量配图精确裁剪框 (pdf_page_1based, x0, y0, x1, y1)
FIGURE_CROPS: dict[str, tuple[int, float, float, float, float]] = {
    "zq26-q1-03": (6, 174, 120, 422, 254),
    "zq26-q1-04": (6, 174, 444, 422, 566),
    "zq26-q1-07": (7, 48, 254, 530, 417),
    "zq26-q1-08": (8, 174, 118, 422, 240),
    "zq26-q1-09": (8, 48, 434, 514, 658),
    "zq26-q1-10": (9, 48, 121, 530, 277),
    "zq26-q1-11": (9, 174, 413, 422, 502),
    "zq26-q1-12": (10, 174, 134, 422, 278),
    "zq26-q2-05": (28, 48, 106, 506, 275),
    "zq26-q2-06": (28, 260, 380, 336, 480),
    "zq26-q2-07": (29, 196, 104, 400, 184),
    "zq26-q2-08": (29, 164, 360, 432, 484),
    "zq26-q2-12": (30, 48, 121, 506, 290),
    "zq26-q2-14": (38, 48, 134, 466, 231),
    "zq26-q2-19": (39, 140, 134, 456, 340),
    "exam23-tf-f": (55, 175, 283, 435, 335),
}


def crop_figures(source_dir: Path) -> int:
    import fitz
    from PIL import Image

    pdf_path = source_dir / "04_历年真题与小测" / "2017-2027_历年真题与小测考点分类题集_英文详解版.pdf"
    if not pdf_path.exists():
        raise FileNotFoundError(f"未找到分类题集 PDF：{pdf_path.name}")
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    doc = fitz.open(pdf_path)
    total_bytes = 0
    for qid, (pno, x0, y0, x1, y1) in sorted(FIGURE_CROPS.items()):
        pix = doc[pno - 1].get_pixmap(dpi=180, clip=fitz.Rect(x0, y0, x1, y1))
        img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
        out = FIG_DIR / f"{qid}.png"
        img.convert("L").save(out, "PNG", optimize=True)
        total_bytes += out.stat().st_size
    doc.close()
    print(f"已裁剪 {len(FIGURE_CROPS)} 张高清配图（合计 {total_bytes / 1024:.1f} KB）")
    return len(FIGURE_CROPS)


def merge_supplements() -> int:
    bank_path = DATA_DIR / "objective-bank.json"
    manifest_path = DATA_DIR / "manifest.json"
    bank = json.loads(bank_path.read_text(encoding="utf-8"))
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    existing_ids = {q["id"] for q in bank["questions"]}
    added = 0
    merged_sources = set(manifest.get("supplements", []))

    if SUPPLEMENTS_DIR.exists():
        for path in sorted(SUPPLEMENTS_DIR.glob("*.json")):
            payload = json.loads(path.read_text(encoding="utf-8"))
            source_id = payload.get("sourceId") or path.stem
            for q in payload.get("questions", []):
                if q["id"] in existing_ids:
                    continue
                bank["questions"].append(q)
                existing_ids.add(q["id"])
                added += 1
            merged_sources.add(source_id)

    if added > 0:
        bank_path.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        manifest["supplements"] = sorted(merged_sources)
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"增量合并完成：新增 {added} 题，当前客观题总数 {len(bank['questions'])}")
    return added


def main() -> None:
    parser = argparse.ArgumentParser(description="重建配图或合并增量题库")
    parser.add_argument("--source-dir", type=Path, default=ROOT.parents[1] / "final", help="只读资料源目录（默认相对路径 ../../final）")
    parser.add_argument("--crop-figs", action="store_true", help="从源 PDF 重建 16 张配图")
    parser.add_argument("--merge-supplements", action="store_true", help="将 data/supplements/*.json 无损合入 objective-bank.json")
    args = parser.parse_args()

    if not args.crop_figs and not args.merge_supplements:
        merge_supplements()
        return
    if args.crop_figs:
        crop_figures(args.source_dir)
    if args.merge_supplements:
        merge_supplements()


if __name__ == "__main__":
    main()
