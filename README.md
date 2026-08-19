# AI Notebook Studio

中文 | [English](./README.en.md)

AI Notebook Studio 是一个面向 AI 内容创作者与小型内容团队的自托管编辑工作台。它把 AIhot 与 RSS 选题采集、热点筛选、长文生成、改写管理，以及面向微信公众号的发布准备整合到一个本地优先的应用里。

当前产品界面与发布流程以中文场景为主。代码层面仍然是标准的 TypeScript + Next.js 项目，如果你想把它改造成别的语言、垂直领域或内容生产流程，整体上是容易继续演进的。

## 功能亮点

- 从 AIhot 和自定义 RSS 源采集 AI 资讯
- 在写作前完成热点评分、筛选与去重
- 生成日报、深度稿、教程、评测、评论等不同类型文章
- 写作前抓取原文证据，生成后自动核对文章主张与现有来源
- 在本地内容库中统一搜索和管理已生成稿件
- 为不同发布渠道生成改写版本
- 支持面向微信公众号的发布准备与可选封面生成
- 在同一个设置页里集中管理 RSS、AI 网关、定时采集、生图配置和公众号参数

## 产品预览

当前 README 先展示两个最能代表主工作流的核心页面：选题工作台与统一设置面板。

### 热点中心

![热点中心](./public/readme/topics-workbench.png)

用于采集、评分、筛选和去重，帮助你先判断什么值得写，再进入生成阶段。

### 设置中心

![设置中心](./public/readme/settings-control-plane.png)

集中配置 RSS、AI 网关、定时任务、生图能力与微信公众号相关参数。

## 典型工作流

1. 先进入 `设置`，配置 RSS 源、AI 提供商以及可选的发布参数。
2. 打开 `热点中心`，从 AIhot 和 RSS 拉取并筛选值得跟进的选题。
3. 从热点生成文章草稿；系统会保留证据并自动运行事实审校。
4. 在 `内容库` 处理审校风险、改写、导出或收藏文章。
5. 应用运行时会自动采集热点；也可以随时在热点中心手动触发。

## 适合谁使用

- 持续产出 AI 日报、教程、深度稿、评论内容的个人创作者
- 希望把内容流程自托管，而不是散落在提示词、文档和发布工具之间的小团队
- 想基于真实内容工作流继续二次开发、做定制化扩展的开发者

## 技术栈

- Next.js 16 App Router
- React 19 + TypeScript
- PostgreSQL（通过 `pg` 访问）
- Tailwind CSS 4 与本地 UI 组件
- 基于 `@anthropic-ai/sdk` 的 Anthropic 兼容文本生成能力
- OpenAI 兼容图片生成接口，用于可选封面生成
- Vitest、ESLint 与 CI 工作流，用于基础质量校验

## 快速开始

### 环境要求

- Node.js 20.9+
- Docker 与 Docker Compose
- 可执行 `scripts/db-init.sh` 的 Bash 兼容 shell

### 1. 安装依赖

```bash
npm install
```

### 2. 创建本地环境文件

```bash
cp .env.example .env.local
```

即使没有 AI 凭证，界面也可以启动；但文章生成、改写、风格训练以及部分发布能力会保持不可用，直到你配置好模型提供商。

### 3. 启动并初始化 PostgreSQL

```bash
./scripts/db-init.sh
```

这个脚本会启动本地 PostgreSQL 容器、创建缺失表、执行幂等迁移，并写入默认 RSS 种子数据。重复执行是安全的。

如果你只想先启动数据库容器，不做初始化，也可以直接运行：

```bash
docker compose up -d
```

### 4. 启动应用

```bash
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000)。

## 配置说明

复制 `.env.example` 为 `.env.local`，只填写你实际需要的项即可。

| 变量 | 何时需要 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | 始终需要 | 本地或远程 PostgreSQL 连接串 |
| `ANTHROPIC_API_KEY` | 文本生成 | 直连 Anthropic 兼容服务时使用的 API Key |
| `ANTHROPIC_BASE_URL` | 文本生成 | 兼容网关地址 |
| `ANTHROPIC_AUTH_TOKEN` | 文本生成 | 与 `ANTHROPIC_BASE_URL` 搭配使用的 Bearer Token |
| `AI_MODEL` | 文本生成 | 用于生成与改写的模型 ID |
| `AI_MAX_CONCURRENT` | 文本生成 | 可选，AI 调用客户端并发上限，默认 1 |
| `AI_MIN_INTERVAL_MS` | 文本生成 | 可选，两次 AI 调用最小间隔毫秒数，默认 1200 |
| `AIHOT_API_BASE` | 热点采集 | AIhot 数据源基地址 |
| `CRON_SCHEDULE` | 后台采集 | 应用内定时采集使用的 cron 表达式 |
| `GPT_IMAGE_API_KEY` | 封面生成 | OpenAI 兼容图片接口的可选 API Key |
| `GPT_IMAGE_ENDPOINT` | 封面生成 | 默认为兼容 `/images/generations` 的接口地址 |
| `GPT_IMAGE_MODEL` | 封面生成 | 图片模型 ID |
| `WECHAT_FORMATTER_SCRIPT` | 微信发布 | 发布前本地 Markdown 排版脚本路径 |

文本生成支持两种认证方式，二选一即可：

- 使用 `ANTHROPIC_API_KEY` 直连
- 使用 `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` 连接兼容网关

大多数 RSS、AI、定时、生图和微信公众号设置，也都可以直接在应用内的 `设置` 页面完成。`.env.local` 不应提交到 Git。

## 如何使用

推荐首次使用路径：

1. 访问 `/settings`，填写 RSS、AI 网关，以及可选的公众号/图片设置。
2. 访问 `/topics`，采集并筛选来自 AIhot 与 RSS 的选题。
3. 访问 `/articles`，查看生成结果、搜索旧稿并管理文章状态。
4. 访问 `/columns`，调整栏目配置与默认写作参数。
5. 回到 `/`，从首页入口生成日报。

主要路由：

| 路由 | 作用 |
| --- | --- |
| `/` | 首页概览与日报入口 |
| `/topics` | 热点采集、评分、筛选与选题分发 |
| `/articles` | 可搜索的内容库 |
| `/columns` | 栏目配置 |
| `/settings` | RSS、AI、cron、生图与公众号设置 |

## 自部署说明

这个项目已经适合部署在私有环境或团队内部环境中使用，但还没有为匿名公网访问做好安全加固。

推荐的生产部署形态：

- PostgreSQL 放在私有网络或托管数据库服务中
- Next.js 应用作为长期运行的 Node.js 进程部署
- 热点采集器随 Next.js 应用启动，无需额外运行 worker
- 用 Nginx、Caddy、Tailscale、Cloudflare Access 等带认证能力的反向代理对外暴露
- 敏感信息通过环境变量或专门的 Secret Manager 管理
- 数据库不要直接暴露到公网

如果是全新的生产数据库，请在第一次启动应用前先执行基础 schema、后续迁移和默认 seed：

```bash
psql "$DATABASE_URL" -f 03-Database.sql
psql "$DATABASE_URL" -f scripts/migrate-article-type.sql
psql "$DATABASE_URL" -f scripts/migrate-wechat-publish.sql
psql "$DATABASE_URL" -f scripts/migrate-topic-image.sql
psql "$DATABASE_URL" -f scripts/seed.sql
```

`./scripts/db-init.sh` 是给仓库内置 `docker compose` 数据库准备的本地便捷脚本。部署到托管 PostgreSQL 或私有生产数据库时，请直接执行上面的 SQL 文件。

生产环境启动流程：

```bash
npm install
cp .env.example .env.local
npm run build
npm start
```

应用启动时会立即采集一次热点，之后按设置页或 `CRON_SCHEDULE` 中的计划执行。只有应用进程保持运行时，定时采集才会执行。`npm run cron` 仅作为兼容的独立 worker 入口保留，正常部署不要与应用内调度器同时启动。

当前构建流程不会再依赖拉取 Google Fonts，应用已改为使用本地系统字体栈。

## 发布说明

微信公众号发布是可选能力，启用前需要准备：

- 在设置页中填写 WeChat AppID 与 AppSecret
- 配置一个可用的封面生图提供商
- 通过 `WECHAT_FORMATTER_SCRIPT` 或应用配置指定本地 Markdown 转微信排版脚本

发布流程会先检查当前标题与正文是否有有效的事实审校结果；缺失、过期、失败或仍有未复核阻断项时不会推送。人工接受风险需要逐项填写备注并保留记录。之后才会检查排版、封面和微信公众号配置，失败记录写入 `publish_history`。排版脚本故意保持在仓库外部，这样你可以继续沿用自己的本地发布工具链，而不把它公开出去。

## 开发方式

这个项目是 vibe coding 的产物：作者本人是 Java 后端工程师，不逐行编写或维护本仓库的 TypeScript 代码。开发全程通过 GLM Coding Plan 接入 Claude Code 完成，先写规格文档再生成实现，每个提交都要求测试全绿后合入；2026 年 8 月起的迭代由 GLM-5.3 驱动。选 Next.js 单语言全栈而非作者更熟悉的 Spring Boot，也是出于「让 AI 写起来最稳」的同一考量。

## 开发与质量

```bash
npm run dev
npm run lint
npm test
npm run test:integration
npm run build
```

`npm run test:integration` 需要显式设置 `RUN_INTEGRATION_TESTS=1`，并要求相关本地服务和凭证已经可用。

CI 配置位于 [`.github/workflows/ci.yml`](./.github/workflows/ci.yml)。

## 项目结构

```text
app/                     Next.js 路由
components/              UI 与编辑工作流组件
scripts/                 数据库初始化、迁移、兼容 cron worker
docs/wechat-publish-guide.md
03-Database.sql          基础数据库 schema
prompts/                 写作、改写与风格训练提示词
lib/                     业务逻辑、数据库访问、AI provider 与发布工具
```

## 当前限制

- 还没有内建用户认证
- 默认面向本地使用或可信内网自部署
- API Key 等敏感信息可能保存在本地数据库中，部署时需要额外注意安全隔离
- 微信公众号发布依赖仓库外部的本地排版脚本
- 事实审校只判断现有来源能否支持正文，不替代人工核查，也不会自动搜索开放互联网补全证据
- 当前界面以中文为主

## 安全

应用可能在本地数据库里保存 API Key 和微信公众号凭证。在没有额外增加认证、HTTPS 和 Secret 管理之前，不要直接暴露到公网。

详见 [SECURITY.md](./SECURITY.md)。

## 许可证

MIT
