-- AI Notebook Studio 初始数据
-- 初始栏目用于快速体验；RSS 源为常见 AI 资讯源（aihot 为主力采集源，RSS 为补充）。

INSERT INTO column_config (name, description, audience, article_length, style_prompt) VALUES
 ('AI日报',     '每日AI圈要闻速览',        'AI内容创作者',        1200, '说人话、点出对创作者/开发者的意义，去AI腔'),
 ('AI编程',     'AI 编程工具与工作流拆解',  '程序员',              2000, '技术拆解、给可复制的命令与配置'),
 ('Agent',      'AI Agent 趋势与实战',     '开发者/独立开发者',    2000, '讲清架构与取舍，少形容词'),
 ('MCP',        'MCP 协议与生态',          '开发者',              1800, '协议视角，配示例'),
 ('AI工具',     'AI 工具实测',             'AI创作者',            1500, '实测体验、优缺点、适用场景'),
 ('AI工程化',   '把AI落地到生产',          '工程师',              2200, '工程视角、踩坑与最佳实践'),
 ('独立开发',   '独立开发者的AI玩法',       '独立开发者',          1800, '实用、可复制、重ROI');

INSERT INTO rss_source (name, url, enabled) VALUES
 ('OpenAI News',      'https://openai.com/news/rss.xml',             true),
 ('Google AI Blog',   'https://blog.google/technology/ai/rss/',      true),
 ('Hacker News Front','https://hnrss.org/frontpage',                 true),
 ('Simon Willison',   'https://simonwillison.net/atom/everything/',  true),  -- LLM/Agent/独立开发
 ('Latent Space',     'https://www.latent.space/feed',               true),  -- AI工程化/Agent
 ('Hugging Face Blog','https://huggingface.co/blog/feed.xml',        true);  -- AI工程化/工具

-- cron 默认计划（每日 08:00）；AI 配置项不 seed，留空回退 env
INSERT INTO app_config (key, value) VALUES
  ('cron_schedule', '0 8 * * *')
ON CONFLICT (key) DO NOTHING;
