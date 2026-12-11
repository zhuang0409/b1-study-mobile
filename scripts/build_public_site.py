"""Build the public GitHub Pages shell without private/copyrighted course content."""
import argparse
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SITE = ROOT / "public-site"
FILES = [
    "index.html", "styles.css", "app.js", "core.js", "dictation.js", "study-engine.js",
    "progress-storage.js", "study-ui.js", "reading-ui.js", "cloud-client.js", "cloud-config.js",
    "sw.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png",
    "apple-touch-icon.png", "apple-touch-icon-precomposed.png", "favicon.ico"
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-url", required=True, help="已部署 Cloudflare Worker 的 HTTPS 地址")
    args = parser.parse_args()
    if not args.api_url.startswith("https://"):
        raise SystemExit("GitHub Pages 必须连接 HTTPS 云端地址。")
    if "REPLACE" in args.api_url:
        raise SystemExit("请替换 Worker 地址占位符。")
    SITE.mkdir(exist_ok=True)
    for name in FILES:
        source = DIST / name
        if not source.is_file():
            raise SystemExit("缺少页面文件：" + str(source))
        shutil.copy2(source, SITE / name)
    config = SITE / "cloud-config.js"
    config.write_text('window.B1CloudConfig = { apiUrl: ' + __import__("json").dumps(args.api_url.rstrip("/")) + ' };\n')
    (SITE / ".nojekyll").touch()
    print(f"已构建公开页面外壳：{SITE}")
    print("未复制题库、原题扫描页、音频、进度、作文或密钥；登录后从受保护的 R2 内容桶读取课程数据。")

if __name__ == "__main__":
    main()
