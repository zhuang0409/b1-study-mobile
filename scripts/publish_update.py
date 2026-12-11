"""Archive course data locally and optionally upload changed files to private Supabase Storage."""
import argparse
import hashlib
import json
import mimetypes
from pathlib import Path
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
CF = ROOT / ".supabase" / "publish.json"
STATE = ROOT / ".audio-work" / "supabase-published-hashes.json"
BUCKET = "b1-private-content"
PREFIX = "current/"


def files_to_publish():
    files = []
    for name in ["data", "audio", "reading-assets", "listening-assets"]:
        base = DIST / name
        if base.exists(): files.extend(path for path in base.rglob("*") if path.is_file() and ".partial." not in path.name)
    media = [path.relative_to(DIST).as_posix() for path in files if any(path.is_relative_to(DIST / folder) for folder in ["audio", "reading-assets", "listening-assets"])]
    index = DIST / "content-index.json"
    index.write_text(json.dumps(sorted(media), ensure_ascii=False, indent=2) + "\n")
    files.append(index)
    return sorted(files)


def hash_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""): digest.update(block)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description="按日期本机存档课程内容；--upload 才上传变更到私有 Supabase Storage。")
    parser.add_argument("--upload", action="store_true", help="确认后上传到私有课程桶")
    parser.add_argument("--all", action="store_true", help="忽略上传清单，强制重传所有内容")
    parser.add_argument("--date", help="归档日期 YYYY-MM-DD")
    args = parser.parse_args()
    subprocess.run([sys.executable, str(ROOT / "scripts/archive_daily_content.py"), *( ["--date", args.date] if args.date else [])], check=True)
    files = files_to_publish()
    if not args.upload:
        print(f"已准备 {len(files)} 个内容文件。尚未上传。运行时加 --upload 才会写入私有云端。")
        return
    if not CF.is_file(): raise SystemExit("缺少本机私密配置 .supabase/publish.json；请先运行 scripts/configure_supabase.py。")
    config = json.loads(CF.read_text())
    project_url, service_key = config.get("projectUrl", "").rstrip("/"), config.get("serviceRoleKey", "")
    if not project_url.startswith("https://") or not service_key: raise SystemExit("Supabase 本机上传配置无效。")
    previous = {}
    if STATE.exists() and not args.all:
        try: previous = json.loads(STATE.read_text())
        except json.JSONDecodeError: previous = {}
    next_hashes, pending = {}, []
    for path in files:
        key = path.relative_to(DIST).as_posix(); checksum = hash_file(path); next_hashes[key] = checksum
        if previous.get(key) != checksum or args.all: pending.append((key, path))
    pending.sort(key=lambda pair: pair[0] == "content-index.json")
    for key, path in pending:
        if path.stat().st_size > 50 * 1024 * 1024:
            raise SystemExit(f"{key} 超过 Supabase Free 单文件 50 MB 上传上限；请压缩或拆分后再上传。")
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        remote_path = quote(PREFIX + key, safe="/")
        headers = {"apikey": service_key, "Content-Type": content_type, "x-upsert": "true"}
        if not service_key.startswith("sb_secret_"): headers["Authorization"] = f"Bearer {service_key}"
        request = Request(f"{project_url}/storage/v1/object/{BUCKET}/{remote_path}", data=path.read_bytes(), method="POST", headers=headers)
        try:
            with urlopen(request, timeout=180) as response: response.read()
        except HTTPError as error:
            raise SystemExit(f"上传 {key} 失败（HTTP {error.code}）：{error.read(500).decode('utf-8', 'replace')}") from error
        except (URLError, TimeoutError) as error:
            raise SystemExit(f"上传 {key} 失败：{error}") from error
        print("上传：" + key, flush=True)
    stale = sorted(set(previous) - set(next_hashes))
    for key in stale:
        remote_path = quote(PREFIX + key, safe="/")
        headers = {"apikey": service_key}
        if not service_key.startswith("sb_secret_"): headers["Authorization"] = f"Bearer {service_key}"
        request = Request(f"{project_url}/storage/v1/object/{BUCKET}/{remote_path}", method="DELETE", headers=headers)
        try:
            with urlopen(request, timeout=60) as response: response.read()
        except HTTPError as error:
            if error.code != 404: raise SystemExit(f"删除已从本机内容移除的 {key} 失败（HTTP {error.code}）。") from error
        except (URLError, TimeoutError) as error:
            raise SystemExit(f"清理旧内容 {key} 失败：{error}") from error
        print("清理旧文件：" + key, flush=True)
    STATE.parent.mkdir(parents=True, exist_ok=True)
    temp = STATE.with_suffix(".partial.json"); temp.write_text(json.dumps(next_hashes, indent=2) + "\n"); temp.replace(STATE)
    print(f"完成：上传 {len(pending)} 个变更文件，清理 {len(stale)} 个已从当前课程移除的云端文件；学习记录不在上传清单中。")

if __name__ == "__main__": main()
