# B1 学习应用部署交接手册

> 本文给另一个 AI 或技术协作者直接执行。代码和课程文件在本机项目目录，不要把本文当作代码包。请在有项目文件访问权的环境中，从下方目录继续。

## 一、任务目标

将当前 B1 学习应用发布为 iPhone Safari 可用的 PWA：GitHub Pages 提供公开页面外壳；Supabase Free 的私有 Storage 保存课程数据/音频/图片，数据库保存跨设备合并的学习档案；Supabase Edge Function 代理 Groq 点评。用户每天在电脑更新课程、保留本机日期档案，再手动上传当前内容。不能把私有题库或用户学习资料发布到公开 GitHub。

用户已有：

- GitHub 账号 `zhuang0409`，公开仓库：<https://github.com/zhuang0409/b1-study-mobile>
- Groq API Key（用户说已创建并保存；不要索要或让用户贴到聊天）
- Supabase Free 项目（用户说已创建；项目 URL、Project Ref 和 API keys 尚未提供给本机配置）

用户要全部用免费方案。不要配置付费套餐或引导升级。Supabase Free 当前含 500 MB 数据库、1 GB 文件存储和 5 GB 流量，低活跃项目可能一周后暂停；使用量到免费上限时会受限。具体额度会变化，部署时以控制台为准：<https://supabase.com/pricing>。Groq `qwen/qwen3.8-27b` 当前文档显示每天 1,000 次请求基线，实际以用户控制台为准：<https://console.groq.com/docs/rate-limits>。

## 二、本机项目和 Git 状态

- 项目目录：`germanlearning/b1-study-mobile`
- 当前分支：`main`
- 已配置远端：`origin https://github.com/zhuang0409/b1-study-mobile.git`
- 本机提交：`527c447`（初始页面/Cloudflare 草案）、`6f19814`（改为 Supabase Free）。第二个提交已经删除当前代码中的 Cloudflare 实现；第一个历史提交没有密钥、题库或学习记录，但保留了早期 Cloudflare 源码历史。不要 force push。
- 上次从 AI 执行环境 `git push` 因 DNS 无法解析 `github.com` 而失败。用户自己的 Mac 终端曾成功完成 `gh auth login`，但此执行环境仍显示旧凭据无效。先检查 `gh auth status` 和 `git ls-remote origin`；若网络/DNS仍失败，请让用户在 Mac 终端运行最终 push，不要索要密码、验证码或 token。
- 当前本地改动可能有新提交；先查看 `git status --short`、`git log`，不要重置、清理或 force push。

## 三、现有实现

- GitHub Pages 自动发布工作流：`.github/workflows/pages.yml`。
- 公开页面构建：`scripts/build_public_site.py`。只复制页面代码、样式和图标，并从 GitHub Actions Variables 注入 Project URL 与公开 anon/publishable key。
- 浏览器云端客户端：`dist/cloud-client.js`；配置模板：`dist/cloud-config.js`。
- Supabase Edge Function：`supabase/functions/b1-api/index.ts`，处理进度同步、私有题库读取、限时音频/图片签名链接和 Groq 写作/口语点评。
- 数据表迁移：`supabase/migrations/0001_init.sql`；函数 JWT 校验关闭配置：`supabase/config.toml`。函数内部用自定义随机 `SYNC_TOKEN` 校验访问，公开 anon/publishable key 不是用户密码。
- Supabase 私有文件上传：`scripts/publish_update.py`。先做本机日期归档；指定 `--upload` 才上传变更；只上传当前题库、音频、图片并清理本机发布清单中不再存在的旧文件，不上传学习进度。
- 本地交互式配置：`scripts/configure_supabase.py`（输入 Project URL、公开 anon/publishable key 和服务端 Secret/service_role key；敏感输入不回显；写入的服务端 key 放进 `.supabase/publish.json`，目录被 Git 忽略且限制权限）。
- Edge Function secrets 配置辅助脚本：`scripts/prepare_supabase_secrets.py`（隐藏输入 Groq key，生成随机设备访问 token，保存在 `.supabase/` 忽略目录）。
- 所有设备使用同一个 `SYNC_TOKEN`；用户需将 `.supabase/access-token.txt` 存入密码管理器，并在每台设备首次打开时输入。不能把该值写入网站配置或 Git。
- 当前课程内容文件总量约 143 MB；已检查没有单个文件超过 45 MB，适合 Supabase Free 的 1 GB 存储/单文件上传限制。但 5 GB 月流量是主要的长期约束；保持按需播放，不要预取所有音频。
- 写作的 LanguageTool 需要后续在用户电脑自托管并通过 HTTPS 隧道接入；未设置前写作 AI 点评会提示未配置。不得自动请求 LanguageTool 公共接口。口语 AI 点评不依赖 LanguageTool。

## 四、绝不能上传/公开的内容

公开 GitHub Pages 仓库只能有页面外壳和部署代码。必须确认以下路径处于忽略状态，且不在 staged/commit/Pages artifact 中：

- `.learning-data/`、`.voice-references/`、`.audio-work/`、`.supabase/`
- `local-content-archive/`
- `dist/data/`、`dist/audio/`、`dist/reading-assets/`、`dist/listening-assets/`
- 作文、口语转写、教师点评、错题档案、下载题目原卷和任何学习记录
- Supabase service role/secret key、Groq API Key、`SYNC_TOKEN`、数据库密码、GitHub token

`.gitignore` 已设置这些忽略项；不要为了让部署通过而移除它们。`dist/cloud-config.js` 只允许 Project URL 和公开 anon/publishable key，不能有服务端 key。Pages 页面公开；课程文件要存 Supabase 私有 bucket `b1-private-content`。

检查示例：

```sh
git status --short
git check-ignore -v .learning-data/progress.json dist/data/vocabulary.json dist/audio/example.mp3 .supabase/publish.json
git ls-files | rg '(^\.learning-data|^\.supabase|^dist/(data|audio|reading-assets|listening-assets)/|teacher-feedback|\.env|token|secret)'
```

最后一条命令若匹配到被忽略目录或密钥，先调查再推送；不能因“文件名看起来安全”就忽略内容检查。

## 五、执行完整部署

### A. 先完成 GitHub 推送

1. 检查远端和分支；仓库创建时用户说过要建空仓库，但仍需确认远端状态。
2. 如果远端为空且本地提交正确，推送 `main`：

   ```sh
   git push -u origin main
   ```

3. 如果 AI 环境无法解析 GitHub，给用户上面命令，让她在 Mac“终端”执行。不得索取 GitHub 密码、验证码或 PAT。若远端已有独立 README 提交，先检查并安全整合，不得 force push。

初次推送时 Pages 工作流在未设置 Supabase Variables 时只会显示“waiting for settings”，不会发布坏配置。

### B. 配 Supabase 项目

用户已有 Supabase 项目。让用户在自己的终端执行本机脚本，密钥由用户直接输入；不要让用户发给 AI：

```sh
cd germanlearning/b1-study-mobile
python3 scripts/configure_supabase.py
```

输入 Project URL、公开 anon/publishable key、服务端 Secret key（`sb_secret_...`）或旧版 `service_role` JWT。服务端 key 只存本机 `.supabase/publish.json`，不能提交。

在 Supabase Dashboard：

1. Storage 创建私有 bucket，准确命名 `b1-private-content`，关闭 Public bucket。
2. SQL Editor 打开本仓库 `supabase/migrations/0001_init.sql` 并运行，建立开启 RLS 且没有 anon/authenticated policy 的 `learner_state` 表。Edge Function 使用服务端 key 绕过 RLS。
3. Project Ref 可从 Dashboard URL `https://supabase.com/dashboard/project/<PROJECT_REF>` 查看。

### C. 配 Edge Function secrets 并部署

本机需 Node/npm。用户在终端运行 CLI 登录（浏览器授权码只在本机输入）：

```sh
npx supabase login
npx supabase link --project-ref PROJECT_REF
python3 scripts/prepare_supabase_secrets.py
npx supabase secrets set --project-ref PROJECT_REF --env-file .supabase/functions.env
npx supabase functions deploy b1-api --project-ref PROJECT_REF
```

`prepare_supabase_secrets.py` 会隐藏接收 Groq Key、生成随机 `SYNC_TOKEN`、设置 Pages Origin `https://zhuang0409.github.io`，保存在 `.supabase/functions.env` 与 `.supabase/access-token.txt`（私密忽略目录）。用户只需自己打开 token 文件并存密码管理器，不能让她粘贴进聊天。

确认函数使用配置 `verify_jwt=false`，由函数内的 `X-B1-Access-Token` 检查 `SYNC_TOKEN`。Supabase 的服务端 Secret Key 只能留在 Supabase Edge Function 默认环境和本机上传配置，不能放浏览器变量。

### D. 配 GitHub Pages Variables

在 GitHub 仓库 Settings：

1. Pages → Build and deployment → Source 选择 **GitHub Actions**。
2. Secrets and variables → Actions → Variables 新建：
   - `B1_SUPABASE_URL` = Supabase Project URL。
   - `B1_SUPABASE_ANON_KEY` = 公开 anon/publishable key。
3. 不能将 `service_role`、`sb_secret`、Groq key 或 `SYNC_TOKEN` 加成 Variables/Secrets 给 Pages。
4. 推送到 `main` 或手动触发 Pages workflow，确认 GitHub Actions 成功。

预期 Pages 地址：<https://zhuang0409.github.io/b1-study-mobile/>。

### E. 上传当前课程内容并接入进度

在本机运行 `scripts/configure_supabase.py` 时已配置上传 credential。之后：

```sh
python3 scripts/publish_update.py
python3 scripts/publish_update.py --upload
```

第一条只归档/准备；第二条才上传当前内容到私有 bucket。不要把本机日期归档同步到 GitHub。脚本按 hash 跳过未变内容，并清理其本机记录过、但已从当前课程移除的远端文件。

首次从 Mac 打开新 Pages 页面时，用 `.supabase/access-token.txt` 的 token 登录；应用会把云端、本地浏览器和现有本地进度备份合并后上传。学习记录不应清空或覆盖。然后用同一 URL 在 iPhone Safari 打开、输入同一 token，并添加到主屏幕。

### F. 本机日常更新

- 编辑电脑 `dist/data/` 内容、生成新增音频；记录由 `scripts/archive_daily_content.py` 保存在 `local-content-archive/`。
- 执行 `python3 scripts/publish_update.py --upload` 发布变更至私有 Supabase。
- 若修改了页面程序，提交并推送 GitHub `main` 触发 Pages 自动构建；GitHub 只收到页面源代码，不收题库或进度。
- 新机器上可 clone 仓库；用户在本机重新运行配置脚本并从 Supabase 下载/访问内容，不复制原机器 secret 文件。

## 六、验证清单

按项目根级 `AGENTS.md` 的用户要求执行应用既有验证，不要删改用户记录：

```sh
node scripts/validate.cjs
node scripts/validate_adaptive.cjs
node scripts/smoke_app.cjs
python3 scripts/test_progress_store.py
```

另需检查：

- GitHub Pages workflow 成功且公开页面加载；开发者工具 Network 中课程 JSON 从 Supabase Function 返回，媒体链接为带时限的 Supabase signed URL。
- 未输入 token 时不能读取题库、进度或点评；错误 token 被拒绝；正确 token 在两台设备可以恢复同一学习档案。
- 词汇单词音频和例句音频都由用户点击播放，iPhone 无自动播放。
- 写作 / 口语点评来自 Edge Function，Groq Key 只在服务端；作文/转写/点评保存在 Supabase 进度 JSON。LanguageTool 未配置时不要宣称已完成写作语法预检。
- 浏览器清理本地数据后，重新输入 token 能从云端恢复；仍保留定期导出 JSON 的建议。
- 检查公共仓库树、Pages artifact 和 Actions 日志，确认没有题库、学习记录或任何 secret。

用户的本地学习服务器目前正在使用；不要杀掉其 8765 端口进程。验证浏览器备份需重启新版 `启动学习页面.command` 时，先告知用户并用她可控的终端重启。

## 七、交给执行 AI 的简短任务

请先读取本项目根目录 `AGENTS.md` 和本手册，然后在 `germanlearning/b1-study-mobile` 继续。Supabase 和 Groq 账户已由用户创建；不要索要密码、Groq Key、Supabase service key、GitHub token 或 `SYNC_TOKEN`。只让用户在本机交互脚本/服务商控制台输入秘密。完成 Supabase 私有 bucket、表迁移、Edge Function secrets/deploy、GitHub Pages Variables/source、课程私有上传和双设备同步验证。只推送安全代码与部署文件；绝不上传 `.learning-data`、题库/扫描/音频、作文/口语、`.supabase` 或服务密钥。如果执行环境 DNS/凭据不允许 push，保留本地提交，给用户准确的一条本机终端命令并说明原因；不要 force push。
