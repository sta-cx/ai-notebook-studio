-- 微信公众号发布功能数据库扩展

-- 1. article 表新增发布字段
ALTER TABLE article ADD COLUMN IF NOT EXISTS publish_status VARCHAR(20);
ALTER TABLE article ADD COLUMN IF NOT EXISTS wechat_media_id VARCHAR(64);
ALTER TABLE article ADD COLUMN IF NOT EXISTS wechat_draft_url TEXT;
ALTER TABLE article ADD COLUMN IF NOT EXISTS published_at TIMESTAMP;

COMMENT ON COLUMN article.publish_status IS '发布状态：unpublished(未发布) | draft(草稿箱) | published(已发布)';
COMMENT ON COLUMN article.wechat_media_id IS '微信草稿 media_id';
COMMENT ON COLUMN article.wechat_draft_url IS '微信草稿箱链接';
COMMENT ON COLUMN article.published_at IS '实际发布时间';

-- 2. 发布配置表（存储多平台凭证）
CREATE TABLE IF NOT EXISTS publish_config (
  id SERIAL PRIMARY KEY,
  platform VARCHAR(20) NOT NULL UNIQUE,  -- 'wechat', 'xiaohongshu', 'zhihu', 'juejin'
  app_id VARCHAR(64),
  app_secret VARCHAR(128),
  author VARCHAR(50),
  enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE publish_config IS '多平台发布凭证配置';

-- 3. 发布历史表
CREATE TABLE IF NOT EXISTS publish_history (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES article(id) ON DELETE CASCADE,
  platform VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL,          -- 'success' | 'failed'
  media_id VARCHAR(64),                 -- 平台返回的 ID
  error_message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_publish_history_article ON publish_history(article_id);
CREATE INDEX IF NOT EXISTS idx_publish_history_platform ON publish_history(platform, created_at DESC);

COMMENT ON TABLE publish_history IS '文章发布历史记录';
