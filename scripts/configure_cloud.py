"""Configure the public Cloudflare Worker URL in the local development copy."""
import argparse
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--api-url", required=True, help="例如 https://german-b1-private-sync.<你的账号>.workers.dev")
args = parser.parse_args()
url = args.api_url.strip().rstrip("/")
if not url.startswith("https://") or "REPLACE" in url:
    raise SystemExit("请输入真实的 HTTPS Worker 地址。")
(root / "dist/cloud-config.js").write_text("/* 公开地址；这里不能放访问密钥。 */\nwindow.B1CloudConfig = { apiUrl: " + json.dumps(url) + " };\n")
print("本机学习页面已配置云端地址。密钥仍只在浏览器单独输入，不会写入此文件。")
