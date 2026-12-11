# B1 学习页面：免费版部署流程

## 免费服务和数据边界

- GitHub Pages 发布静态页面外壳；免费 Pages 要求公开仓库，所以仓库不包含课程题库、原卷扫描、生成音频、个人作文、口语转写或学习记录。
- Supabase Free 保存私人课程文件和学习档案。当前配额为每项目 500 MB 数据库、1 GB Storage、5 GB egress；低活跃项目可能在一周后暂停，控制台可恢复。使用量到免费上限时会受限，先不要升级付费。[官方价格与配额](https://supabase.com/pricing)
- Groq Free 负责写作/口语点评；Key 只保存在 Supabase Edge Function 的 secrets 中。当前模型额度见 [Groq 控制台限额](https://console.groq.com/docs/rate-limits)。
- LanguageTool 使用自托管服务；不自动调用它的公共 HTTP API。写作的 LanguageTool 检查需稍后在你的电脑安装服务并配置专用 URL；配置好前，口语点评可用，写作点评会提示 LanguageTool 尚未配置。

## 1. 创建 Supabase 项目

1. 在 [Supabase Dashboard](https://supabase.com/dashboard) 注册并登录，选 Free。
2. 新建项目，例如 `b1-study-sync`。欧洲用户建议选 Frankfurt 区域（如果提供）。设置数据库密码并保存在密码管理器；不要发给助手或放进 GitHub。
3. 项目建立后，在 Project Settings → API Keys 页面记下 **Project URL**、公开的 **anon/publishable key** 和 **service_role/secret key**（仅供本机私有上传脚本）。公开 key 与服务端 key 用途不同，不能混用。
4. 在 Storage 建立私有 bucket，名称为 `b1-private-content`，关闭 Public bucket。
5. 在项目 SQL Editor 粘贴并运行 `supabase/migrations/0001_init.sql`。

## 2. 配置本机、部署后端

安装 Supabase CLI（官方安装方式见 [Supabase CLI 文档](https://supabase.com/docs/guides/cli)）。在仓库目录按顺序运行：

```sh
npx supabase login
npx supabase link --project-ref 你的项目ID
npx supabase functions deploy b1-api --no-verify-jwt
```

先运行 `python3 scripts/configure_supabase.py`，按提示粘贴 Project URL、公开 anon/publishable key、以及用于本机上传私有内容的 service role/secret key。密码输入不回显；完整密钥只存入被 Git 忽略、权限设为 600 的 `.supabase/publish.json`。服务端密钥不要发给助手、写进 shell 命令或上传到 GitHub。

Edge Function 还需要两个秘密：`GROQ_API_KEY`（你在 Groq 控制台创建的 key）和 `SYNC_TOKEN`（设备访问学习档案的随机长密码）。可生成本地私密环境文件后部署：

```sh
mkdir -p .supabase
chmod 700 .supabase
```

运行 `python3 scripts/prepare_supabase_secrets.py`，按提示在终端输入 Groq Key；脚本会生成随机 `SYNC_TOKEN`，并将私密 env 文件和设备访问密钥保存在 `.supabase/`（已忽略且设为仅本机用户可读）。它也会配置默认 Pages origin `https://zhuang0409.github.io`。请在本机打开 `.supabase/access-token.txt`，把其中的访问密钥存入密码管理器；不要发给助手、提交 Git 或截屏分享。然后运行：

```sh
npx supabase secrets set --project-ref 你的项目ID --env-file .supabase/functions.env
```

Groq key、service role key、数据库密码和 sync token 都不能放在公开页面或发到聊天。

## 3. 发布 GitHub Pages

在仓库 Settings → Pages 选择 `GitHub Actions`。在 Settings → Secrets and variables → Actions → Variables 建立两个公开配置变量：

- `B1_SUPABASE_URL`：Project URL。
- `B1_SUPABASE_ANON_KEY`：公开 anon/publishable key（绝不能用 service role key）。

推送代码到 `main` 后，Pages 工作流会发布仅含页面壳的站点。第一次部署 Supabase Function 后，设置 Function secret `PAGES_ORIGIN` 为 `https://zhuang0409.github.io` 并重新部署函数；如项目使用自定义 GitHub Pages 域名，则填对应 origin。

本机运行 `python3 scripts/configure_supabase.py` 后会提示输入 Project URL、公开 anon/publishable key 和 service_role JWT，并写入 `dist/cloud-config.js` 及私有上传配置。这个页面配置只含公开 anon key；service role key 只在被忽略的本机文件中。

## 4. 每日内容和进度

- 电脑添加或修改题目、生成音频后，运行 `python3 scripts/publish_update.py` 先按日期在本机归档；确认后运行 `python3 scripts/publish_update.py --upload` 上传有变化的题库、音频和图片到私有 Supabase Storage。不会上传学习记录。
- iPhone Safari 和电脑打开 Pages 地址，输入同一个 `SYNC_TOKEN`。内容由登录后的 Edge Function 从私有桶读取；媒体播放链接有时限，Safari 只有点按后才播放音频。
- Supabase Free 项目低活跃时可能暂停；恢复项目后数据仍保留。学习记录同时可从页面导出 JSON 备份。

## 额度提醒

以上为服务商当前 Free 配额，不承诺永远不变。不要升级付费计划；接近免费用量上限时，先停止上传或请求并检查控制台。Supabase Free 项目达到上限时服务可能暂时失败。Groq 额度以账户控制台为准。
