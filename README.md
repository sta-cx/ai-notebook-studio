# AI Notebook Studio

AI Notebook Studio is a self-hosted content workspace for AI creators. It helps you collect hot topics, organize columns, draft long-form articles, rewrite variants for different channels, and prepare WeChat publishing drafts from one local app.

## Features

- Topic discovery from AIhot and RSS sources
- Column management with configurable audience, length, and style prompts
- Article generation for daily reports, deep dives, tutorials, opinions, reviews, and weekly reports
- Article library with search, filters, editing, favorites, export, and deletion
- Platform rewrite variants, including WeChat-ready versions
- Daily AI report workflow with collection, deduplication, research, image extraction, humanizing, and SSE progress
- Optional WeChat draft publishing with cover generation and a configurable Markdown formatter

## Safety Notice

This project is designed for local use or trusted self-hosting. The settings page can store API keys and WeChat credentials in the local database, and the app does not include user authentication yet. Do not expose it directly to the public internet without adding authentication, HTTPS, and proper secret management.

## Tech Stack

- Next.js 16 App Router
- React 19 and TypeScript
- PostgreSQL via `pg`
- Tailwind CSS 4 and local UI components
- Anthropic-compatible text generation via `@anthropic-ai/sdk`
- OpenAI-compatible image generation API for optional covers
- Vitest for unit and gated integration tests

## Quick Start

Requirements:

- Node.js 20+
- Docker with Docker Compose

```bash
npm install
docker compose up -d
./scripts/db-init.sh
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The app can start without AI credentials, but article generation, rewriting, style training, and some publishing helpers require a configured model provider.

## Configuration

Copy `.env.example` to `.env.local` and fill only the values you need.

Common variables:

- `DATABASE_URL`: PostgreSQL connection string
- `ANTHROPIC_API_KEY`: API key for Anthropic-compatible text generation
- `ANTHROPIC_BASE_URL`: optional compatible gateway endpoint
- `ANTHROPIC_AUTH_TOKEN`: optional Bearer token for compatible gateways
- `AI_MODEL`: text model id
- `AIHOT_API_BASE`: topic source base URL
- `GPT_IMAGE_API_KEY`: optional key for cover generation
- `GPT_IMAGE_ENDPOINT`: optional OpenAI-compatible image endpoint
- `GPT_IMAGE_MODEL`: optional image model id
- `WECHAT_FORMATTER_SCRIPT`: optional local formatter script used before WeChat publishing

Most AI, image, WeChat, and cron settings can also be managed from the in-app Settings page. Local `.env.local` is ignored by Git and should never be committed.

## Database

The bundled compose file starts PostgreSQL on port `5432` and stores data in a Docker volume.

```bash
docker compose up -d
./scripts/db-init.sh
```

`scripts/db-init.sh` applies the base schema and idempotent migrations, then seeds default columns and RSS sources.

## Commands

```bash
npm run dev
npm run lint
npm test
npm run test:integration
npm run build
npm run cron
```

Integration tests are gated by `RUN_INTEGRATION_TESTS=1` and require the relevant local services and credentials.

## Publishing

WeChat publishing is optional. It requires:

- WeChat AppID and AppSecret in Settings
- A cover image provider, configured through Settings or environment variables
- A local Markdown-to-WeChat formatter script path via `WECHAT_FORMATTER_SCRIPT` or the `format_script_path` app config key

The publishing route performs preflight checks and records failures in `publish_history`.

## License

MIT
