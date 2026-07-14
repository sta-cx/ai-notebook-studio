import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ArticleRow, TopicRow } from '@/lib/db/types';
import { ArticleImagePanel } from './article-image-panel';
import { DailyReportControl } from './daily-report-control';
import { TopicCard } from './topic-card';

const topic: TopicRow = {
  id: 1,
  title: '来源新闻',
  summary: '摘要',
  raw_content: null,
  source: 'RSS',
  url: 'https://example.com/news',
  image_url: 'https://cdn.example.com/news.jpg',
  score: 80,
  recommended_columns: null,
  status: 'new',
  publish_time: null,
  created_at: '2026-07-12T00:00:00.000Z',
};

const article: ArticleRow = {
  id: 2,
  topic_id: 1,
  column_id: null,
  title: '生成文章',
  summary: null,
  content: '正文',
  keywords: null,
  cover_suggestion: 'https://cdn.example.com/cover.jpg',
  tags: null,
  type: '深度',
  status: 'draft',
  is_favorite: false,
  created_at: '2026-07-12T00:00:00.000Z',
  updated_at: '2026-07-12T01:00:00.000Z',
  version: '101',
};

describe('image UI server-rendered contract', () => {
  it('renders a collected topic image and the article generation trigger', () => {
    const html = renderToStaticMarkup(
      createElement(TopicCard, { topic, columns: [], onGenerate: async () => {} }),
    );

    expect(html).toContain('src="https://cdn.example.com/news.jpg"');
    expect(html).toContain('alt="来源新闻"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('生成文章');
  });

  it('does not create a broken topic image element when no source image exists', () => {
    const html = renderToStaticMarkup(
      createElement(TopicCard, { topic: { ...topic, image_url: null }, columns: [] }),
    );

    expect(html).not.toContain('<img');
    expect(html).toContain('来源新闻');
  });

  it('previews a valid article cover and labels regeneration', () => {
    const html = renderToStaticMarkup(
      createElement(ArticleImagePanel, { article, onGenerated: () => {} }),
    );

    expect(html).toContain('src="https://cdn.example.com/cover.jpg"');
    expect(html).toContain('重新生成封面');
    expect(html).toContain('loading="lazy"');
  });

  it('treats a textual cover suggestion as a prompt rather than an image URL', () => {
    const html = renderToStaticMarkup(
      createElement(ArticleImagePanel, {
        article: { ...article, cover_suggestion: '请画一张机器人封面' },
        onGenerated: () => {},
      }),
    );

    expect(html).not.toContain('<img');
    expect(html).toContain('暂无可预览封面');
    expect(html).toContain('生成 AI 封面');
  });

  it('renders the daily report control in a non-running loading state initially', () => {
    const html = renderToStaticMarkup(createElement(DailyReportControl));

    expect(html).toContain('AI 日报生产');
    expect(html).toContain('正在读取日报状态');
    expect(html).toContain('disabled');
  });
});
