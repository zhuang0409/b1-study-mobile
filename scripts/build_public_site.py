"""Build the public GitHub Pages app shell; all learning content stays in private Supabase Storage."""
import argparse
import json
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SITE = ROOT / "public-site"
FILES = ["index.html", "styles.css", "app.js", "core.js", "dictation.js", "study-engine.js", "progress-storage.js", "study-ui.js", "reading-ui.js", "cloud-client.js", "cloud-config.js", "sw.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "apple-touch-icon-precomposed.png", "favicon.ico"]

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--supabase-url", required=True, help="Supabase Project URL")
    parser.add_argument("--anon-key", required=True, help="公开 anon/publishable key，不能用 service_role/secret key")
    args = parser.parse_args()
    url, key = args.supabase_url.strip().rstrip("/"), args.anon_key.strip()
    if not url.startswith("https://") or not key or "REPLACE" in url or key.startswith("sb_secret_") or "service_role" in key.lower():
        raise SystemExit("Supabase Project URL 或公开 anon/publishable key 无效；绝不能将 service_role/secret key 写入页面。")
    SITE.mkdir(exist_ok=True)
    for name in FILES:
        source = DIST / name
        if not source.is_file(): raise SystemExit("缺少页面文件：" + str(source))
        shutil.copy2(source, SITE / name)
    (SITE / "cloud-config.js").write_text("window.B1CloudConfig = { projectUrl: " + json.dumps(url) + ", anonKey: " + json.dumps(key) + " };\n")
    (SITE / ".nojekyll").touch()
    print(f"已构建公开页面外壳：{SITE}")
    print("未复制题库、原题扫描页、音频、进度、作文、服务端密钥；登录后从 Supabase 私有存储读取课程内容。")

if __name__ == "__main__": main()
