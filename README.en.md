# AI Notebook Studio

[中文](./README.md) | English

AI Notebook Studio is a self-hosted editorial workspace for AI creators and small content teams. It pulls fresh stories from AIhot and RSS, helps you triage what is worth covering, turns selected topics into long-form drafts, manages rewrites, and prepares WeChat-friendly outputs from one local app.

The product is currently Chinese-first in its interface and publishing flow. The codebase itself is standard TypeScript + Next.js, so it is still approachable if you want to adapt it to another language, market, or content pipeline.

## Highlights

- Collect AI news from AIhot and custom RSS feeds
- Score, filter, and deduplicate topics before writing
- Generate daily reports, deep dives, tutorials, reviews, and commentary
- Keep drafts in a searchable local article library
- Create rewrite variants for different publishing channels
- Prepare WeChat-ready drafts with optional cover generation
- Manage feeds, AI gateways, schedules, image settings, and WeChat credentials from one settings surface

## Product Tour

The README currently highlights the two screens that best represent the core workflow: topic discovery and centralized configuration.

### Hot topics workbench

![Topics workbench](./public/readme/topics-workbench.png)

Collect, score, filter, and deduplicate stories before you commit to writing.

### Settings control plane

![Settings control plane](./public/readme/settings-control-plane.png)

Configure feeds, AI gateways, scheduling, image generation, and WeChat-related options in one place.

## Typical Workflow

1. Open `设置` and configure feeds plus your AI provider.
2. Visit `热点中心` to collect and review stories from AIhot and RSS.
3. Generate a draft from a topic and save it into `内容库`.
4. Rewrite, export, favorite, or prepare a WeChat-ready version.
5. The app collects topics automatically while it is running; manual collection remains available in `热点中心`.

## Who This Is For

- Solo creators publishing AI daily reports, tutorials, deep dives, or commentary
- Small editorial teams that want a self-hosted workflow instead of juggling prompts, docs, and publishing tools
- Developers who want a real content pipeline they can extend, localize, or self-host

## Tech Stack

- Next.js 16 App Router
- React 19 and TypeScript
- PostgreSQL via `pg`
- Tailwind CSS 4 and local UI components
- Anthropic-compatible text generation via `@anthropic-ai/sdk`
- OpenAI-compatible image generation API for optional covers
- Vitest, ESLint, and a CI workflow for baseline quality checks

## Quick Start

### Requirements

- Node.js 20.9+
- Docker with Docker Compose
- A Bash-compatible shell for `scripts/db-init.sh`

### 1. Install dependencies

```bash
npm install
```

### 2. Create a local environment file

```bash
cp .env.example .env.local
```

You can launch the UI without AI credentials, but generation, rewriting, style training, and parts of the publishing flow stay unavailable until a model provider is configured.

### 3. Start and initialize PostgreSQL

```bash
./scripts/db-init.sh
```

This script starts the local PostgreSQL container, creates missing tables, runs idempotent migrations, and seeds default RSS sources. It is safe to rerun.

If you only want the database container without initialization, use:

```bash
docker compose up -d
```

### 4. Start the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Configuration

Copy `.env.example` to `.env.local` and fill only the values you need.

| Variable | When you need it | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Always | PostgreSQL connection string for local or hosted DB |
| `ANTHROPIC_API_KEY` | Text generation | Direct API key auth for an Anthropic-compatible provider |
| `ANTHROPIC_BASE_URL` | Text generation | Optional gateway endpoint for a compatible provider |
| `ANTHROPIC_AUTH_TOKEN` | Text generation | Bearer token used with `ANTHROPIC_BASE_URL` |
| `AI_MODEL` | Text generation | Model ID used for draft generation and rewrites |
| `AIHOT_API_BASE` | Topic collection | Base URL for the AIhot source |
| `CRON_SCHEDULE` | Background collection | Cron expression used by the in-app scheduler |
| `GPT_IMAGE_API_KEY` | Cover generation | Optional key for an OpenAI-compatible image API |
| `GPT_IMAGE_ENDPOINT` | Cover generation | Defaults to an `/images/generations`-compatible endpoint |
| `GPT_IMAGE_MODEL` | Cover generation | Image model ID |
| `WECHAT_FORMATTER_SCRIPT` | WeChat publishing | Local formatter script path used before publish |

Choose one text-generation auth mode:

- direct API key via `ANTHROPIC_API_KEY`
- compatible gateway via `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`

Most feeds, AI settings, cron values, image options, and WeChat credentials can also be managed from the in-app `设置` page. Keep `.env.local` out of Git.

## Using The App

Recommended first-run path:

1. `/settings`: add feeds, AI gateway credentials, and optional WeChat or image settings.
2. `/topics`: collect and filter stories from AIhot and RSS.
3. `/articles`: review generated drafts, search past content, and manage article status.
4. `/columns`: adjust column configuration and defaults.
5. `/`: generate a daily report from the dashboard entrypoint.

Key routes:

| Route | Purpose |
| --- | --- |
| `/` | Dashboard and daily report entrypoint |
| `/topics` | Topic collection, scoring, filters, and triage |
| `/articles` | Searchable article library |
| `/columns` | Editorial configuration |
| `/settings` | Feeds, AI, cron, image, and WeChat settings |

## Self-Hosted Deployment

This project is ready for private or team-internal deployment. It is not yet hardened for anonymous public internet exposure.

Recommended production shape:

- run PostgreSQL in a private network or managed service
- run the Next.js app as a long-lived Node.js process
- let the topic scheduler start with the Next.js app; no separate worker is required
- place the app behind Nginx, Caddy, Tailscale, Cloudflare Access, or another authenticated reverse proxy
- store secrets in environment variables or a secret manager
- keep the database inaccessible from the public internet

For a fresh production database, initialize the schema, follow-up migrations, and default seed data before the first app boot:

```bash
psql "$DATABASE_URL" -f 03-Database.sql
psql "$DATABASE_URL" -f scripts/migrate-article-type.sql
psql "$DATABASE_URL" -f scripts/migrate-wechat-publish.sql
psql "$DATABASE_URL" -f scripts/seed.sql
```

`./scripts/db-init.sh` is a local Docker convenience wrapper for the bundled `docker compose` database. For hosted PostgreSQL or a private production database, use the SQL files above directly.

Production bootstrap:

```bash
npm install
cp .env.example .env.local
npm run build
npm start
```

The app collects once at startup, then follows the schedule configured in Settings or `CRON_SCHEDULE`. Scheduled collection only runs while the app process is alive. `npm run cron` remains available as a compatibility entrypoint for a standalone worker, but it should not normally run alongside the in-app scheduler.

Builds do not depend on fetching Google Fonts. The app uses a local system font stack.

## Publishing Notes

WeChat publishing is optional. It requires:

- WeChat AppID and AppSecret in Settings
- an image provider for cover generation
- a local Markdown-to-WeChat formatter script referenced by `WECHAT_FORMATTER_SCRIPT` or stored in app config

The publish flow performs preflight checks and records failures in `publish_history`. The formatter remains external to this repository on purpose, so you can keep your own local publishing toolchain private.

## How It Is Built

This project is a vibe coding experiment: the author is a Java backend engineer and does not hand-write or maintain the TypeScript in this repository. Development runs end to end through Claude Code on a GLM Coding Plan — specs are written before implementation, and every commit lands only with a green test suite. Iterations since August 2026 are driven by GLM-5.3. Choosing a single-language Next.js stack over the author's more familiar Spring Boot follows the same reasoning: pick what the AI writes most reliably.

## Development And Quality

```bash
npm run dev
npm run lint
npm test
npm run test:integration
npm run build
```

`npm run test:integration` is gated by `RUN_INTEGRATION_TESTS=1` and expects the relevant local services and credentials to be available.

CI lives in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml).

## Project Layout

```text
app/                     Next.js routes
components/              UI and editor workflow components
scripts/                 database bootstrap, migrations, compatibility cron worker
docs/wechat-publish-guide.md
03-Database.sql          base schema
prompts/                 writing, rewriting, and style training prompts
lib/                     business logic, database access, AI provider, publishing helpers
```

## Current Limitations

- No built-in user authentication yet
- Designed for local use or trusted self-hosting
- Secrets can be stored in the local database, so deployment hygiene matters
- WeChat publishing depends on an external local formatter script
- The interface is currently Chinese-first

## Security

This app can store API keys and WeChat credentials in the local database. Do not expose it directly to the public internet without adding authentication, HTTPS, and secret management.

See [SECURITY.md](./SECURITY.md) for the security policy.

## License

MIT
