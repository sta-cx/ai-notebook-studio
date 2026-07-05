-- Publish history v2: dry-run, stage, timing and structured metadata.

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
