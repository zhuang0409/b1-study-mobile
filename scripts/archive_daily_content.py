"""Make an immutable local snapshot of course content without learner progress."""
import argparse
from datetime import datetime
import os
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
ARCHIVE = ROOT / "local-content-archive"


def copy_snapshot(src: Path, dst: Path):
    if src.is_dir():
        for path in sorted(src.rglob("*")):
            if not path.is_file() or ".partial." in path.name:
                continue
            target = dst / path.relative_to(src)
            target.parent.mkdir(parents=True, exist_ok=True)
            try:
                os.link(path, target)
            except OSError:
                shutil.copy2(path, target)
    elif src.is_file():
        dst.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(src, dst)
        except OSError:
            shutil.copy2(src, dst)


def main():
    parser = argparse.ArgumentParser(description="按日期在电脑上归档课程题库和音频；不复制学习档案。")
    parser.add_argument("--date", help="日期 YYYY-MM-DD；默认本机日期")
    args = parser.parse_args()
    stamp = args.date or datetime.now().astimezone().date().isoformat()
    datetime.strptime(stamp, "%Y-%m-%d")
    target = ARCHIVE / stamp
    if target.exists():
        target = ARCHIVE / (stamp + "-revision-" + datetime.now().astimezone().strftime("%H%M%S"))
    target.mkdir(parents=True)
    for name in ["data", "audio", "reading-assets", "listening-assets"]:
        source = DIST / name
        if source.exists():
            copy_snapshot(source, target / name)
    print(f"已在本机保存内容快照：{target}")
    print("学习记录未复制到内容快照。")

if __name__ == "__main__":
    main()
