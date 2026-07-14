import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArticleRow, ColumnRow, TopicRow } from '@/lib/db/types';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  extractValidatedFromUrl: vi.fn(),
  generateArticle: vi.fn(),
  generateOptionalArticleCover: vi.fn(),
  getColumn: vi.fn(),
  getProvider: vi.fn(),
  getTopic: vi.fn(),
  insertArticle: vi.fn(),
  updateArticle: vi.fn(),
  updateTopic: vi.fn(),
  validateSourceImage: vi.fn(),
  buildTopicEvidencePack: vi.fn(),
  runArticleQualityReview: vi.fn(),
  getArticleQualitySnapshot: vi.fn(),
  getArticle: vi.fn(),
}));

vi.mock('@/lib/agents/imageExtractor', () => ({
  ImageExtractor: class {
    validateSourceImage = mocks.validateSourceImage;
    extractValidatedFromUrl = mocks.extractValidatedFromUrl;
  },
}));
vi.mock('@/lib/agents/writer', () => ({ generateArticle: mocks.generateArticle }));
vi.mock('@/lib/agents/evidence', () => ({ buildTopicEvidencePack: mocks.buildTopicEvidencePack }));
vi.mock('@/lib/quality/reviewService', () => ({
  runArticleQualityReview: mocks.runArticleQualityReview,
  getArticleQualitySnapshot: mocks.getArticleQualitySnapshot,
}));
vi.mock('@/lib/articles/generatedImages', () => ({
  generateOptionalArticleCover: mocks.generateOptionalArticleCover,
}));
vi.mock('@/lib/ai', () => ({
  AiProviderError: class AiProviderError extends Error {},
  getProvider: mocks.getProvider,
}));
vi.mock('@/lib/db/topics', () => ({ getTopic: mocks.getTopic, updateTopic: mocks.updateTopic }));
vi.mock('@/lib/db/columns', () => ({ getColumn: mocks.getColumn }));
vi.mock('@/lib/db/articles', () => ({
  getArticle: mocks.getArticle,
  insertArticle: mocks.insertArticle,
  updateArticle: mocks.updateArticle,
}));

const topic: TopicRow = {
  id: 1,
  title: '来源新闻',
  summary: '摘要',
  raw_content: '原文',
  source: 'RSS',
  url: 'https://example.com/news',
  image_url: 'https://cdn.example.com/source.jpg',
  score: 80,
  recommended_columns: null,
  status: 'new',
  publish_time: '2026-07-12T00:00:00.000Z',
  created_at: '2026-07-12T00:00:00.000Z',
};

const column: ColumnRow = {
  id: 2,
  name: '栏目',
  description: null,
  audience: null,
  article_length: 1000,
  style_prompt: null,
  prompt_template: null,
  created_at: '2026-07-12T00:00:00.000Z',
};

const article: ArticleRow = {
  id: 3,
  topic_id: 1,
  column_id: 2,
  title: '生成文章',
  summary: '摘要',
  content: '# 生成文章\n\n正文',
  keywords: null,
  cover_suggestion: 'https://cdn.example.com/source.jpg',
  tags: null,
  type: '深度',
  status: 'draft',
  is_favorite: false,
  created_at: '2026-07-12T01:00:00.000Z',
  updated_at: '2026-07-12T01:00:00.000Z',
};

describe('POST /api/articles/generate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTopic.mockResolvedValue(topic);
    mocks.getColumn.mockResolvedValue(column);
    mocks.getProvider.mockReturnValue({});
    mocks.buildTopicEvidencePack.mockResolvedValue({
      status: 'ready', warnings: [], sources: [{
        id: 'E1', title: topic.title, publisher: 'RSS', url: topic.url,
        content: topic.raw_content, fetchStatus: 'fetched',
      }],
    });
    mocks.generateArticle.mockResolvedValue({
      title: article.title,
      summary: article.summary,
      content: article.content,
      keywords: '',
      cover_suggestion: '',
    });
    mocks.validateSourceImage.mockResolvedValue({
      url: topic.image_url,
      description: topic.title,
    });
    mocks.insertArticle.mockImplementation(async (input) => ({ ...article, ...input }));
    mocks.updateTopic.mockResolvedValue(topic);
    mocks.generateOptionalArticleCover.mockResolvedValue({
      status: 'generated',
      dataUrl: 'data:image/png;base64,abc',
    });
    mocks.updateArticle.mockResolvedValue({
      ...article,
      cover_suggestion: 'data:image/png;base64,abc',
    });
    mocks.runArticleQualityReview.mockResolvedValue({
      state: 'passed', review: null, resolutions: [],
    });
    mocks.getArticle.mockResolvedValue(article);
  });

  it('确定性插入来源图，并在正文落库后生成 AI 封面', async () => {
    const response = await POST(
      new Request('http://localhost/api/articles/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topicId: 1, columnId: 2, type: '深度', generateImage: true }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.insertArticle).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('![来源新闻](https://cdn.example.com/source.jpg)'),
        cover_suggestion: 'https://cdn.example.com/source.jpg',
      }),
    );
    expect(mocks.insertArticle.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.generateOptionalArticleCover.mock.invocationCallOrder[0],
    );
    expect(mocks.updateArticle).toHaveBeenCalledWith(3, {
      cover_suggestion: 'data:image/png;base64,abc',
    });
    await expect(response.json()).resolves.toMatchObject({
      data: {
        article: { id: 3, title: '生成文章' },
        images: { sourceInserted: 1, cover: { status: 'generated' } },
      },
    });
  });

  it('关闭 AI 生图时仍保留来源图', async () => {
    const response = await POST(
      new Request('http://localhost/api/articles/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topicId: 1, columnId: 2, type: '深度', generateImage: false }),
      }),
    );
    expect(mocks.generateOptionalArticleCover).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      data: { images: { sourceInserted: 1, cover: { status: 'skipped_disabled' } } },
    });
  });

  it('AI 封面生成失败时仍返回已保存的正文草稿', async () => {
    mocks.generateOptionalArticleCover.mockResolvedValue({
      status: 'failed',
      message: 'image gateway down',
    });

    const response = await POST(
      new Request('http://localhost/api/articles/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topicId: 1, columnId: 2, type: '深度', generateImage: true }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.insertArticle).toHaveBeenCalledTimes(1);
    expect(mocks.updateArticle).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      data: {
        article: { id: 3, title: '生成文章' },
        images: {
          sourceInserted: 1,
          cover: { status: 'failed', message: 'image gateway down' },
        },
      },
    });
  });
});
