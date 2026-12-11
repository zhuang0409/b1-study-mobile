"""Prepare private Edge Function secrets locally without printing API credentials."""
import getpass
from pathlib import Path
import secrets
import sys

ROOT = Path(__file__).resolve().parents[1]
directory = ROOT / ".supabase"
directory.mkdir(mode=0o700, exist_ok=True)
groq = getpass.getpass("Groq API Key (hidden; do not paste into chat): ").strip()
if not groq: raise SystemExit("Groq API Key cannot be empty.")
sync_token = secrets.token_urlsafe(36)
origin = input("GitHub Pages origin [https://zhuang0409.github.io]: ").strip() or "https://zhuang0409.github.io"
if not origin.startswith("https://"): raise SystemExit("Pages origin must start with https://")
env_file = directory / "functions.env"
env_file.write_text(f"GROQ_API_KEY={groq}\nSYNC_TOKEN={sync_token}\nPAGES_ORIGIN={origin}\nREVIEW_MODEL=qwen/qwen3.8-27b\n")
env_file.chmod(0o600)
token_file = directory / "access-token.txt"
token_file.write_text(sync_token + "\n")
token_file.chmod(0o600)
print("已生成本机私密配置 .supabase/functions.env 和设备访问密钥 .supabase/access-token.txt。")
print("请把 access-token.txt 中的密钥存进密码管理器；不要发给助手、提交 Git 或截屏分享。")
print("部署命令：npx supabase secrets set --project-ref 你的项目ID --env-file .supabase/functions.env")
