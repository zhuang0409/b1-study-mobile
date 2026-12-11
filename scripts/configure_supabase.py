"""Save Supabase public app configuration and a private local upload credential."""
import getpass
import base64
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
url = input("Supabase Project URL: ").strip().rstrip("/")
anon_key = getpass.getpass("Supabase anon/publishable key (hidden): ").strip()
service_key = getpass.getpass("Supabase service_role/secret key for private content uploads (hidden): ").strip()
if not re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co", url): raise SystemExit("Project URL 格式应类似 https://abcdefgh.supabase.co")
def jwt_role(value):
    try:
        part = value.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))).get("role")
    except Exception:
        return None

if not anon_key or anon_key.startswith("sb_secret_") or jwt_role(anon_key) == "service_role": raise SystemExit("请提供公开 anon/publishable key，不能把服务端密钥放进页面。")
if not service_key or (not service_key.startswith("sb_secret_") and jwt_role(service_key) != "service_role"): raise SystemExit("请提供服务端 Secret key，或旧版 service_role JWT。它只保存在本机忽略文件中。")
(ROOT / "dist" / "cloud-config.js").write_text("/* anon/publishable key is public; no server secrets here. */\nwindow.B1CloudConfig = { projectUrl: " + json.dumps(url) + ", anonKey: " + json.dumps(anon_key) + " };\n")
secret_dir = ROOT / ".supabase"; secret_dir.mkdir(mode=0o700, exist_ok=True)
secret_file = secret_dir / "publish.json"
secret_file.write_text(json.dumps({"projectUrl": url, "serviceRoleKey": service_key}, indent=2) + "\n")
secret_file.chmod(0o600)
print("已写入本机页面配置和权限为 600 的私有上传配置。服务端密钥不会打印或加入 Git。")
print("GitHub Pages 构建时使用变量 B1_SUPABASE_URL 和 B1_SUPABASE_ANON_KEY；不要创建 service role 变量。")
