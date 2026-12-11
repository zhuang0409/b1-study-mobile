"""Download the cloud learning archive and merge it into the local backup.

Read-only on the cloud side. Locally it goes through ProgressStore.save, so the
existing archive is merged (never replaced), events are de-duplicated by eventId,
and a dated copy is kept in .learning-data/daily/.
"""
import json
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from progress_store import ProgressStore  # noqa: E402


def main():
    config = (ROOT / "dist" / "cloud-config.js").read_text()
    url = re.search(r'projectUrl:\s*"([^"]*)"', config)
    key = re.search(r'anonKey:\s*"([^"]*)"', config)
    token_file = ROOT / ".supabase" / "access-token.txt"
    if not url or not url.group(1) or not key or not key.group(1):
        raise SystemExit("dist/cloud-config.js 尚未配置云端地址；请先运行 scripts/configure_supabase.py。")
    if not token_file.is_file():
        raise SystemExit("缺少 .supabase/access-token.txt；请先运行 scripts/prepare_supabase_secrets.py。")
    request = Request(url.group(1).rstrip("/") + "/functions/v1/b1-api/api/progress",
                      headers={"apikey": key.group(1), "X-B1-Access-Token": token_file.read_text().strip()})
    try:
        with urlopen(request, timeout=60) as response:
            cloud = json.loads(response.read())
    except HTTPError as error:
        raise SystemExit(f"云端读取失败（HTTP {error.code}）。本机记录未改动。") from error
    except (URLError, TimeoutError) as error:
        raise SystemExit(f"无法连接云端：{error}。本机记录未改动。") from error
    state = cloud.get("state")
    if not state:
        print("云端还没有学习档案；本机记录未改动。")
        return
    store = ProgressStore(ROOT / ".learning-data")
    before = {item.get("eventId") for item in store.read().get("log", [])}
    merged = store.save(state, "cloud-pull")
    log = merged.get("log", [])
    fresh = [item for item in log if item.get("eventId") not in before]
    days = sorted({item.get("day") for item in log if item.get("day")})
    print(f"云端第 {cloud.get('revision')} 版（{cloud.get('updatedAt')}）已合并到 {store.folder / 'progress.json'}")
    print(f"本次新增 {len(fresh)} 条记录；合并后共 {len(log)} 条，覆盖 {len(days)} 天（{days[0] if days else '—'} 至 {days[-1] if days else '—'}）。")
    for day in sorted({item.get("day") for item in fresh if item.get("day")}):
        print(f"  {day}：新增 {sum(1 for item in fresh if item.get('day') == day)} 条")


if __name__ == "__main__":
    main()
