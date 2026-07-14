-- AI Notebook Studio 数据库 DDL（PostgreSQL）
-- 核心模块：热点中心 / 栏目管理 / 文章生成 / 内容库 / 设置 / 发布辅助
-- 风格训练当前使用栏目级 style_prompt，不引入 pgvector 风格记忆表。

-- 热点表
CREATE TABLE topic (
  id BIGSERIAL PRIMARY KEY,
  title VARCHAR(500) NOT NULL,
  summary TEXT,
  raw_content TEXT,                       -- 采集原文
  source VARCHAR(200),
  url TEXT,                               -- 原文链接
  image_url TEXT,                         -- 信息源主图（RSS media / OpenGraph）
  score INT DEFAULT 0,                    -- 热度评分 0-100
  recommended_columns JSONB,             -- 分类结果 [{columnId, score}]
  status VARCHAR(20) DEFAULT 'new',       -- new | used | ignored
  publish_time TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_topic_score_time ON topic (score DESC, publish_time DESC);
CREATE INDEX idx_topic_status ON topic (status);

-- 栏目配置表
CREATE TABLE column_config (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  audience VARCHAR(200),
  article_length INT,                     -- 目标字数
  style_prompt TEXT,
  prompt_template TEXT,                   -- 栏目专属生成模板
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 文章表
CREATE TABLE article (
  id BIGSERIAL PRIMARY KEY,
  topic_id BIGINT REFERENCES topic(id),
  column_id BIGINT REFERENCES column_config(id),
  title VARCHAR(500) NOT NULL,
  summary TEXT,
  content TEXT,
  keywords TEXT,                          -- 逗号分隔或 JSON
  cover_suggestion TEXT,                  -- 配图建议
  tags TEXT[],                            -- 标签搜索（GIN 索引）
  type VARCHAR(30),                       -- 日报|深度|教程|观点|测评|周报
  status VARCHAR(20) DEFAULT 'draft',     -- draft | published | archived
  is_favorite BOOLEAN DEFAULT FALSE,      -- 「收藏」横切标记
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_article_status ON article (status);
CREATE INDEX idx_article_column ON article (column_id);
CREATE INDEX idx_article_tags ON article USING GIN (tags);

-- RSS 源表
CREATE TABLE rss_source (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  url TEXT NOT NULL,
  enabled BOOLEAN DEFAULT TRUE
);

-- 应用配置表（Settings 页可写配置：AI 网关/key/模型、cron 计划）
CREATE TABLE IF NOT EXISTS app_config (
  key         VARCHAR(64) PRIMARY KEY,
  value       TEXT,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 文章平台改写版本（子版本，挂在源文章下；源文章删除级联）
CREATE TABLE IF NOT EXISTS article_variant (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES article(id) ON DELETE CASCADE,
  platform VARCHAR(30) NOT NULL,        -- wechat | (future: xhs/zhihu/juejin)
  title VARCHAR(500) NOT NULL,
  summary TEXT,
  content TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_variant_article ON article_variant(article_id);

-- 数据库扩展（Task 1）：新增字段支持日报功能
ALTER TABLE article ADD COLUMN IF NOT EXISTS article_type VARCHAR(50);
ALTER TABLE article ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
ALTER TABLE article ADD COLUMN IF NOT EXISTS publish_status VARCHAR(20);
ALTER TABLE article ADD COLUMN IF NOT EXISTS wechat_media_id VARCHAR(64);
ALTER TABLE article ADD COLUMN IF NOT EXISTS wechat_draft_url TEXT;
ALTER TABLE article ADD COLUMN IF NOT EXISTS published_at TIMESTAMP;

-- 添加注释
COMMENT ON COLUMN article.article_type IS '文章类型：daily-report, tutorial, deep-note';
COMMENT ON COLUMN article.metadata IS '扩展元信息，JSON 格式';
COMMENT ON COLUMN article.publish_status IS '发布状态：unpublished(未发布) | draft(草稿箱) | published(已发布)';
COMMENT ON COLUMN article.wechat_media_id IS '微信草稿 media_id';
COMMENT ON COLUMN article.wechat_draft_url IS '微信草稿箱链接';
COMMENT ON COLUMN article.published_at IS '实际发布时间';

CREATE TABLE IF NOT EXISTS publish_config (
  id SERIAL PRIMARY KEY,
  platform VARCHAR(20) NOT NULL UNIQUE,
  app_id VARCHAR(64),
  app_secret VARCHAR(128),
  author VARCHAR(50),
  enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS publish_history (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES article(id) ON DELETE CASCADE,
  platform VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL,
  media_id VARCHAR(64),
  error_message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE publish_history ADD COLUMN IF NOT EXISTS mode VARCHAR(20) DEFAULT 'publish';
ALTER TABLE publish_history ADD COLUMN IF NOT EXISTS stage VARCHAR(40);
ALTER TABLE publish_history ADD COLUMN IF NOT EXISTS duration_ms INT;
ALTER TABLE publish_history ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

UPDATE publish_history SET mode = 'publish' WHERE mode IS NULL;
UPDATE publish_history SET metadata = '{}'::jsonb WHERE metadata IS NULL;

ALTER TABLE publish_history ALTER COLUMN mode SET NOT NULL;
ALTER TABLE publish_history ALTER COLUMN metadata SET NOT NULL;

ALTER TABLE publish_history
  DROP CONSTRAINT IF EXISTS publish_history_mode_check;
ALTER TABLE publish_history
  ADD CONSTRAINT publish_history_mode_check
  CHECK (mode IN ('dry_run', 'publish'));

ALTER TABLE publish_history
  DROP CONSTRAINT IF EXISTS publish_history_status_check;
ALTER TABLE publish_history
  ADD CONSTRAINT publish_history_status_check
  CHECK (status IN ('success', 'failed'));

ALTER TABLE publish_history
  DROP CONSTRAINT IF EXISTS publish_history_duration_ms_check;
ALTER TABLE publish_history
  ADD CONSTRAINT publish_history_duration_ms_check
  CHECK (duration_ms IS NULL OR duration_ms >= 0);

CREATE INDEX IF NOT EXISTS idx_publish_history_article_created
  ON publish_history(article_id, created_at DESC);

COMMENT ON COLUMN publish_history.mode IS '发布尝试模式：dry_run(仅检查) | publish(真实推送草稿箱)';
COMMENT ON COLUMN publish_history.stage IS '发布失败或成功停留阶段';
COMMENT ON COLUMN publish_history.duration_ms IS '发布尝试耗时（毫秒）';
COMMENT ON COLUMN publish_history.metadata IS '结构化发布检查/图片处理/平台响应摘要';

CREATE INDEX IF NOT EXISTS idx_publish_history_article ON publish_history(article_id);
CREATE INDEX IF NOT EXISTS idx_publish_history_platform ON publish_history(platform, created_at DESC);

CREATE TABLE IF NOT EXISTS daily_report_run (
  id BIGSERIAL PRIMARY KEY,
  source_date VARCHAR(10) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'running',
  current_step VARCHAR(40),
  message TEXT,
  progress_current INT,
  progress_total INT,
  article_id BIGINT REFERENCES article(id) ON DELETE SET NULL,
  error_code VARCHAR(80),
  error_message TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT daily_report_run_status_check
    CHECK (status IN ('running', 'completed', 'failed')),
  CONSTRAINT daily_report_run_current_step_check
    CHECK (
      current_step IS NULL OR current_step IN (
        'collecting',
        'deduping',
        'researching',
        'extracting-images',
        'writing',
        'optimizing',
        'saving'
      )
    ),
  CONSTRAINT daily_report_run_progress_current_check
    CHECK (progress_current IS NULL OR progress_current >= 0),
  CONSTRAINT daily_report_run_progress_total_check
    CHECK (progress_total IS NULL OR progress_total >= 0)
);

CREATE INDEX IF NOT EXISTS idx_daily_report_run_source_date
  ON daily_report_run (source_date, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_report_run_status
  ON daily_report_run (status, updated_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_report_run_running_source_date
  ON daily_report_run (source_date)
  WHERE status = 'running';

-- 文章质量审校记录（同一文章可保留多次运行，用正文哈希和 Prompt 版本复用有效结果）
CREATE TABLE IF NOT EXISTS article_quality_review (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES article(id) ON DELETE CASCADE,
  content_hash VARCHAR(64) NOT NULL,
  prompt_version VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'running',
  verdict VARCHAR(20),
  summary TEXT,
  findings JSONB NOT NULL DEFAULT '[]'::jsonb,
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  model VARCHAR(200),
  error TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT article_quality_review_status_check
    CHECK (status IN ('running', 'completed', 'failed')),
  CONSTRAINT article_quality_review_verdict_check
    CHECK (verdict IS NULL OR verdict IN ('pass', 'warning', 'block'))
);

CREATE INDEX IF NOT EXISTS idx_article_quality_review_article_created
  ON article_quality_review (article_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_article_quality_review_valid_hash
  ON article_quality_review (
    article_id,
    content_hash,
    prompt_version,
    created_at DESC,
    id DESC
  )
  WHERE status = 'completed' AND verdict IS NOT NULL;

-- 人工处理采用追加记录，保留问题接受/重新打开的完整审计轨迹
CREATE TABLE IF NOT EXISTS article_quality_resolution (
  id BIGSERIAL PRIMARY KEY,
  review_id BIGINT NOT NULL REFERENCES article_quality_review(id) ON DELETE CASCADE,
  finding_id VARCHAR(200) NOT NULL,
  decision VARCHAR(20) NOT NULL,
  note TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT article_quality_resolution_decision_check
    CHECK (decision IN ('accepted', 'reopened'))
);

CREATE INDEX IF NOT EXISTS idx_article_quality_resolution_review_created
  ON article_quality_resolution (review_id, created_at, id);

COMMENT ON TABLE article_quality_review IS '文章事实与内容质量审校运行历史';
COMMENT ON COLUMN article_quality_review.content_hash IS '审校时正文的 SHA-256 十六进制摘要';
COMMENT ON COLUMN article_quality_review.prompt_version IS '用于判定缓存能否复用的审校 Prompt 版本';
COMMENT ON COLUMN article_quality_review.findings IS '结构化审校问题列表';
COMMENT ON COLUMN article_quality_review.sources IS '审校使用的证据来源列表';
COMMENT ON TABLE article_quality_resolution IS '对单条审校问题的追加式人工处理记录';
