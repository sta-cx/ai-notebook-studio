-- Article quality review history and append-only manual resolutions.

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
