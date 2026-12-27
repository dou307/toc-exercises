"""打包干净的静态发布目录 dist/（根目录直达 index.html，包含 data/ 与离线 vendor/katex/）并执行二次隐私扫描。"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

from verify import privacy_scan

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"
DATA = ROOT / "data"
VENDOR = ROOT / "vendor"
DIST = ROOT / "dist"


def copy_tree(source: Path, target: Path, ignore_names: set[str] | None = None) -> None:
    ignore_names = ignore_names or set()
    for path in source.rglob("*"):
        if any(part in ignore_names for part in path.relative_to(source).parts):
            continue
        dest = target / path.relative_to(source)
        if path.is_dir():
            dest.mkdir(parents=True, exist_ok=True)
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, dest)


def main() -> None:
    subprocess.run([sys.executable, str(ROOT / "scripts" / "verify.py")], cwd=ROOT, check=True)
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)

    copy_tree(APP, DIST)
    copy_tree(DATA, DIST / "data", ignore_names={"supplements"})
    copy_tree(VENDOR, DIST / "vendor")
    (DIST / ".nojekyll").write_text("", encoding="utf-8")

    # 断言关键运行文件均已落盘
    for required in ("index.html", "styles.css", "js/main.js", "data/objective-bank.json", "data/classify-bank.json", "data/proof-cards.json", "data/manifest.json", "vendor/katex/katex.min.js"):
        assert (DIST / required).is_file(), f"dist 缺少关键文件: {required}"

    privacy_scan(DIST)
    file_count = sum(1 for p in DIST.rglob("*") if p.is_file())
    print(f"VERDICT: PASS\ndist ready ({file_count} files, privacy scan passed)")


if __name__ == "__main__":
    main()
