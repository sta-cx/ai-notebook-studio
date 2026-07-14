#!/usr/bin/env bash
# 起 PostgreSQL 容器 + 建表 + seed（幂等，可重复运行）
set -euo pipefail
cd "$(dirname "$0")/.."   # 切到项目根

PG=ai-notebook-pg
DB=ai_notebook

echo "[db-init] 启动容器..."
docker compose up -d

echo "[db-init] 等待 PG 就绪..."
# postgres 镜像首次初始化会先起临时服务器再重启，pg_isready 可能误报就绪；
# 这里对目标库轮询真实查询，只有真正可用才通过。
ready=0
for _ in $(seq 1 60); do
  if docker exec "$PG" psql -U postgres -d "$DB" -c "SELECT 1" >/dev/null 2>&1; then
    ready=1; break
  fi
  sleep 1
done
[ "$ready" = 1 ] || { echo "[db-init] PG 启动超时（60s）"; exit 1; }

# 建表：核心 4 张表不全才整体建（03-Database.sql 里它们是 CREATE TABLE，不可重复）
TABLES=$(docker exec "$PG" psql -U postgres -d "$DB" -tAc \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('topic','column_config','article','rss_source')")
if [ "${TABLES//[[:space:]]/}" -lt 4 ]; then
  echo "[db-init] 建表 (03-Database.sql)..."
  docker exec -i "$PG" psql -U postgres -d "$DB" < 03-Database.sql
else
  echo "[db-init] 核心四表已存在，跳过整体建表"
fi

# app_config 为后加表，单独幂等补建（03-Database.sql 里是 IF NOT EXISTS，重复跑安全）
echo "[db-init] 确保 app_config 表存在..."
docker exec -i "$PG" psql -U postgres -d "$DB" -c \
  "CREATE TABLE IF NOT EXISTS app_config (key VARCHAR(64) PRIMARY KEY, value TEXT, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);"

# article_variant 为后加表，单独幂等补建（IF NOT EXISTS，重复跑安全）
echo "[db-init] 确保 article_variant 表存在..."
docker exec -i "$PG" psql -U postgres -d "$DB" -c \
  "CREATE TABLE IF NOT EXISTS article_variant (id BIGSERIAL PRIMARY KEY, article_id BIGINT NOT NULL REFERENCES article(id) ON DELETE CASCADE, platform VARCHAR(30) NOT NULL, title VARCHAR(500) NOT NULL, summary TEXT, content TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_variant_article ON article_variant(article_id);"

echo "[db-init] 执行幂等迁移..."
docker exec -i "$PG" psql -U postgres -d "$DB" < scripts/migrate-article-type.sql
docker exec -i "$PG" psql -U postgres -d "$DB" < scripts/migrate-wechat-publish.sql
docker exec -i "$PG" psql -U postgres -d "$DB" < scripts/migrate-publish-history-v2.sql
docker exec -i "$PG" psql -U postgres -d "$DB" < scripts/migrate-daily-report-run.sql
docker exec -i "$PG" psql -U postgres -d "$DB" < scripts/migrate-topic-image.sql
docker exec -i "$PG" psql -U postgres -d "$DB" < scripts/migrate-article-quality-review.sql

# cron 默认计划幂等补入（独立于 seed.sql，确保已有栏目的库也有默认值）
docker exec -i "$PG" psql -U postgres -d "$DB" -c \
  "INSERT INTO app_config (key, value) VALUES ('cron_schedule', '0 8 * * *') ON CONFLICT (key) DO NOTHING;"

# 仅当栏目为空时才 seed（避免重复插入）
COLS=$(docker exec "$PG" psql -U postgres -d "$DB" -tAc "SELECT count(*) FROM column_config")
if [ "${COLS//[[:space:]]/}" -eq 0 ]; then
  echo "[db-init] 写入种子数据 (scripts/seed.sql)..."
  docker exec -i "$PG" psql -U postgres -d "$DB" < scripts/seed.sql
else
  echo "[db-init] 已有栏目数据，跳过 seed"
fi

echo "[db-init] 完成。"
docker exec "$PG" psql -U postgres -d "$DB" -c "\dt"
