-- 为已存在的数据库补充信息源主图字段（幂等）
ALTER TABLE topic ADD COLUMN IF NOT EXISTS image_url TEXT;

COMMENT ON COLUMN topic.image_url IS '信息源主图 URL（RSS media/enclosure 或原文 OpenGraph）';
