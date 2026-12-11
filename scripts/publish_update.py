"""Archive local content, then optionally upload the current pack to private R2."""
import argparse
import hashlib
import json
import mimetypes
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
CF = ROOT / "cloudflare"
STATE = ROOT / ".audio-work" / "r2-published-hashes.json"
BUCKET = "german-b1-content"
PREFIX = "current/"


def files_to_publish():
    files = []
    for name in ["data", "audio", "reading-assets", "listening-assets"]:
        base = DIST / name
        if base.exists():
            files.extend(path for path in base.rglob("*") if path.is_file() and ".partial." not in path.name)
    media = [path.relative_to(DIST).as_posix() for path in files if path.is_relative_to(DIST / "audio") or path.is_relative_to(DIST / "reading-assets") or path.is_relative_to(DIST / "listening-assets")]
    index = DIST / "content-index.json"
    index.write_text(json.dumps(sorted(media), ensure_ascii=False, indent=2) + "\n")
    files.append(index)
    return sorted(files)


def hash_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description="本机按日期存档课程内容；--upload 会把当前题库传到私有 Cloudflare R2。")
    parser.add_argument("--upload", action="store_true", help="确认后上传到已登录 Cloudflare 账号的 R2")
    parser.add_argument("--all", action="store_true", help="忽略本机上传清单，强制重传所有内容")
    parser.add_argument("--date", help="归档日期 YYYY-MM-DD")
    args = parser.parse_args()
    subprocess.run([sys.executable, str(ROOT / "scripts/archive_daily_content.py"), *( ["--date", args.date] if args.date else [])], check=True)
    files = files_to_publish()
    if not args.upload:
        print(f"已准备 {len(files)} 个内容文件。尚未上传。运行时加 --upload 才会写入云端。")
        return
    if not (CF / "wrangler.toml").is_file():
        raise SystemExit("找不到 cloudflare/wrangler.toml。")
    previous = {}
    if STATE.exists() and not args.all:
        try: previous = json.loads(STATE.read_text())
        except json.JSONDecodeError: previous = {}
    next_hashes = {}
    pending = []
    for path in files:
        key = path.relative_to(DIST).as_posix()
        checksum = hash_file(path)
        next_hashes[key] = checksum
        if previous.get(key) != checksum or args.all:
            pending.append((key, path))
    # Upload data/media first; publish the signed media index last.
    pending.sort(key=lambda pair: pair[0] == "content-index.json")
    for key, path in pending:
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        target = f"{BUCKET}/{PREFIX}{key}"
        command = ["npx", "wrangler", "r2", "object", "put", target, "--file", str(path), "--content-type", content_type, "--remote", "--config", str(CF / "wrangler.toml")]
        print("上传：" + key, flush=True)
        subprocess.run(command, cwd=CF, check=True)
    STATE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE.with_suffix(".partial.json")
    tmp.write_text(json.dumps(next_hashes, indent=2) + "\n")
    tmp.replace(STATE)
    print(f"完成：上传 {len(pending)} 个变更文件；其余文件未重传。未上传学习进度。")

if __name__ == "__main__":
    main()
