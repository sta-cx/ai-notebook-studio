-- 幂等迁移：新增 article_type 和 metadata 字段
ALTER TABLE article ADD COLUMN IF NOT EXISTS article_type VARCHAR(50);
ALTER TABLE article ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

-- 添加注释
COMMENT ON COLUMN article.article_type IS '文章类型：daily-report, tutorial, deep-note';
COMMENT ON COLUMN article.metadata IS '扩展元信息，JSON 格式';
