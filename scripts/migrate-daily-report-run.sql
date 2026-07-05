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

WITH ranked_running AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY source_date
      ORDER BY started_at DESC, id DESC
    ) AS running_rank
  FROM daily_report_run
  WHERE status = 'running'
)
UPDATE daily_report_run run
SET status = 'failed',
    message = '生成失败：检测到重复运行，请查看最新任务',
    error_code = 'DUPLICATE_RUNNING_RUN',
    error_message = '检测到同一日期存在更新的运行任务，已自动标记失败',
    finished_at = CURRENT_TIMESTAMP,
    updated_at = CURRENT_TIMESTAMP
FROM ranked_running ranked
WHERE run.id = ranked.id
  AND ranked.running_rank > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_report_run_running_source_date
  ON daily_report_run (source_date)
  WHERE status = 'running';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'daily_report_run_status_check'
      AND conrelid = 'daily_report_run'::regclass
  ) THEN
    ALTER TABLE daily_report_run
      ADD CONSTRAINT daily_report_run_status_check
      CHECK (status IN ('running', 'completed', 'failed'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'daily_report_run_current_step_check'
      AND conrelid = 'daily_report_run'::regclass
  ) THEN
    ALTER TABLE daily_report_run
      ADD CONSTRAINT daily_report_run_current_step_check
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
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'daily_report_run_progress_current_check'
      AND conrelid = 'daily_report_run'::regclass
  ) THEN
    ALTER TABLE daily_report_run
      ADD CONSTRAINT daily_report_run_progress_current_check
      CHECK (progress_current IS NULL OR progress_current >= 0);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'daily_report_run_progress_total_check'
      AND conrelid = 'daily_report_run'::regclass
  ) THEN
    ALTER TABLE daily_report_run
      ADD CONSTRAINT daily_report_run_progress_total_check
      CHECK (progress_total IS NULL OR progress_total >= 0);
  END IF;
END $$;

COMMENT ON TABLE daily_report_run IS 'AI 日报生成运行记录，用于首页生产控制台与失败恢复';
COMMENT ON COLUMN daily_report_run.source_date IS '日报对应的信息日期，格式 YYYY-MM-DD，默认是中国时区昨日';
COMMENT ON COLUMN daily_report_run.status IS 'running | completed | failed';
COMMENT ON COLUMN daily_report_run.current_step IS 'collecting | deduping | researching | extracting-images | writing | optimizing | saving';
COMMENT ON COLUMN daily_report_run.article_id IS '生成成功后关联 article.id';
COMMENT ON COLUMN daily_report_run.metadata IS '生成结果元信息，如 newsCount 和 sources';
