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
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_daily_report_run_source_date
  ON daily_report_run (source_date, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_report_run_status
  ON daily_report_run (status, updated_at DESC);

COMMENT ON TABLE daily_report_run IS 'AI 日报生成运行记录，用于首页生产控制台与失败恢复';
COMMENT ON COLUMN daily_report_run.source_date IS '日报对应的信息日期，格式 YYYY-MM-DD，默认是中国时区昨日';
COMMENT ON COLUMN daily_report_run.status IS 'running | completed | failed';
COMMENT ON COLUMN daily_report_run.current_step IS 'collecting | deduping | researching | extracting-images | writing | optimizing | saving';
COMMENT ON COLUMN daily_report_run.article_id IS '生成成功后关联 article.id';
COMMENT ON COLUMN daily_report_run.metadata IS '生成结果元信息，如 newsCount 和 sources';
