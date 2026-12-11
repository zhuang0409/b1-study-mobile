# B1 学习页面：云端部署

## 数据边界

GitHub Pages 只托管页面代码、样式和图标。题库、生成的 MP3、扫描图片、作文、口语转写与学习进度不进入公开仓库：课程内容和学习档案放在需要个人访问密钥的 Cloudflare R2 中；同步索引放在 D1。Groq 密钥只保存在 Worker secret。所有设备使用同一个个人访问密钥，云端按记录合并进度。

## 一次性配置

需要 GitHub、Cloudflare 和 Groq 账户。Pages 免费方案需要公开 GitHub 仓库，因此仓库只允许发布页面外壳；不要更改 `.gitignore` 的课程/档案排除项，也不要提交 `.learning-data`、`dist/data`、`dist/audio`、`dist/*-assets`、`.openai` 或任何密钥。

1. 在 GitHub 新建**公开**空仓库，把本目录推送到 `main`。在仓库 `Settings → Pages → Build and deployment` 中选择 `GitHub Actions`。
2. 在 Cloudflare 登录后，于本目录运行：

   ```sh
   cd cloudflare
   npx wrangler d1 create german-b1-progress
   npx wrangler r2 bucket create german-b1-content
   ```

   把 D1 命令返回的 ID 填入 `cloudflare/wrangler.toml` 的 `database_id`。然后创建表并部署 Worker：

   ```sh
   npx wrangler d1 migrations apply german-b1-progress --remote
   npx wrangler deploy
   ```

3. 生成随机密钥并逐个存入 Worker。每条命令会等待你粘贴密钥：

   ```sh
   openssl rand -hex 32 | npx wrangler secret put SYNC_TOKEN
   openssl rand -hex 32 | npx wrangler secret put MEDIA_SIGNING_KEY
   npx wrangler secret put GROQ_API_KEY
   ```

   将 `SYNC_TOKEN` 的值另存到密码管理器；在 iPhone 和每台电脑第一次打开学习页面时输入同一个值。不要把它发给别人或写入仓库。Groq Key 在 Groq 控制台创建。

4. 将 Worker 的 HTTPS 地址填入 `cloudflare/wrangler.toml` 的 `PAGES_ORIGIN`：GitHub 仓库名为 `NAME` 时通常是 `https://USERNAME.github.io`；若发布在项目子路径，也仍是这个 origin。执行 `npx wrangler deploy` 更新。然后在 GitHub 仓库 `Settings → Secrets and variables → Actions → Variables` 添加 `B1_API_URL`，值为 Worker 根地址，例如 `https://german-b1-private-sync.ACCOUNT.workers.dev`。推送到 `main` 即发布 Pages。
5. 在本机运行 `python3 scripts/configure_cloud.py --api-url https://你的-worker地址`，以后本机打开的页面也会接入同一云端。
6. 每次编辑题库并生成新音频后，先运行 `python3 scripts/publish_update.py`（只归档到本机 `local-content-archive/`），确认无误后再运行 `python3 scripts/publish_update.py --upload` 上传当前内容到私有 R2。脚本按文件哈希跳过未变内容；学习档案不会随课程内容上传。

## 写作与口语点评

模型由 `cloudflare/wrangler.toml` 的 `REVIEW_PROVIDER`、`REVIEW_MODEL` 控制；更换模型供应商时更新这两项并设置对应 Worker secret。当前默认 Groq。请先核对供应商当前免费额度及其数据保留选项；不要提交 API Key。

写作流程要求自托管 LanguageTool。Worker 不会请求 LanguageTool 的公共免费 HTTP 接口。把自己的 LanguageTool `/v2/check` HTTPS 地址写入 secret `LANGUAGETOOL_URL`；如地址前有认证代理，也设置 `LANGUAGETOOL_ACCESS_TOKEN`。未配置时写作点评会明确报错，口语点评仍可用。个人电脑上的临时 Cloudflare Tunnel 可以转发本机 LanguageTool，但需要电脑、LanguageTool 服务和隧道持续运行，隧道 URL 变化时要更新 Worker secret。

## 每日使用与设备同步

- 电脑上添加/修改当天题目，生成新音频，脚本在本机按日期保留内容快照。
- 上传内容后，手机 Safari 打开 Pages 地址，输入个人访问密钥。Safari 的音频只在点击播放时启动。
- 在“添加到主屏幕”后可像应用一样打开。另一台电脑也输入同一个访问密钥。
- 进度保存在云端并与设备合并；本机仍有浏览器缓存并可导出 JSON 备份。建议定期从“学习记录”导出备份。

## 当前服务的免费层限制

Worker、R2、D1、GitHub Pages 和点评模型都受各自账户的免费额度/使用条款约束，额度会调整；部署前查看服务商控制台。音频文件走私有 R2，播放链接限时签名。不要在公开 Issues、日志或截图中贴访问密钥、作文或学习档案。
