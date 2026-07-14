import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewTopic } from '@/lib/db/topics';
import type { TopicRow } from '@/lib/db/types';
import type { NormalizedItem } from '@/lib/sources/types';
import type { CollectProgress } from './hotTopic';

const mocks = vi.hoisted(() => ({
  fetchAihot: vi.fn(),
  fetchRss: vi.fn(),
  listRssSources: vi.fn(),
  listColumns: vi.fn(),
  existingTopicKeys: vi.fn(),
  insertTopic: vi.fn(),
  listTopics: vi.fn(),
  listTopicsMissingImages: vi.fn(),
  updateTopic: vi.fn(),
  getProvider: vi.fn(),
  isRateLimitError: vi.fn(),
  classifyTopic: vi.fn(),
  validateSourceImage: vi.fn(),
  extractValidatedFromUrl: vi.fn(),
  connect: vi.fn(),
  clientQuery: vi.fn(),
  release: vi.fn(),
}));

vi.mock('@/lib/sources/aihot', () => ({ fetchAihot: mocks.fetchAihot }));
vi.mock('@/lib/sources/rss', () => ({ fetchRss: mocks.fetchRss }));
vi.mock('@/lib/db/rssSources', () => ({ listRssSources: mocks.listRssSources }));
vi.mock('@/lib/db/columns', () => ({ listColumns: mocks.listColumns }));
vi.mock('@/lib/db/topics', () => ({
  existingTopicKeys: mocks.existingTopicKeys,
  insertTopic: mocks.insertTopic,
  listTopics: mocks.listTopics,
  listTopicsMissingImages: mocks.listTopicsMissingImages,
  updateTopic: mocks.updateTopic,
}));
vi.mock('@/lib/db/client', () => ({
  getPool: () => ({ connect: mocks.connect }),
}));
vi.mock('@/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ai')>();
  return {
    ...actual,
    getProvider: mocks.getProvider,
    isRateLimitError: mocks.isRateLimitError,
  };
});
vi.mock('./classification', () => ({ classifyTopic: mocks.classifyTopic }));
vi.mock('./imageExtractor', () => ({
  ImageExtractor: class {
    validateSourceImage(
      value: string | null | undefined,
      description?: string,
      baseUrl?: string,
    ) {
      return mocks.validateSourceImage(value, description, baseUrl);
    }

    extractValidatedFromUrl(url: string) {
      return mocks.extractValidatedFromUrl(url);
    }
  },
}));

import { runCollect } from './runCollect';

function historicalTopic(id: number, url: string): TopicRow {
  return {
    id,
    title: `历史热点 ${id}`,
    summary: '历史摘要',
    raw_content: '历史正文',
    source: '历史来源',
    url,
    score: 70,
    recommended_columns: null,
    status: 'new',
    publish_time: '2026-07-10T00:00:00.000Z',
    image_url: null,
    created_at: '2026-07-10T01:00:00.000Z',
  };
}

describe('runCollect source image orchestration', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.clientQuery.mockImplementation(async (sql: string) => ({
      rows: sql.includes('pg_try_advisory_lock') ? [{ locked: true }] : [],
    }));
    mocks.connect.mockResolvedValue({
      query: mocks.clientQuery,
      release: mocks.release,
    });
    mocks.getProvider.mockReturnValue({
      generateText: vi.fn(async () => '{"summary":"摘要","score":60}'),
    });
    mocks.isRateLimitError.mockReturnValue(false);
    mocks.fetchAihot.mockResolvedValue([]);
    mocks.fetchRss.mockResolvedValue([]);
    mocks.listRssSources.mockResolvedValue([]);
    mocks.existingTopicKeys.mockResolvedValue(new Set());
    mocks.insertTopic.mockResolvedValue(undefined);
    mocks.listTopicsMissingImages.mockResolvedValue([]);
    mocks.listColumns.mockResolvedValue([]);
    mocks.listTopics.mockResolvedValue({ items: [], total: 0 });
    mocks.updateTopic.mockResolvedValue(null);
    mocks.validateSourceImage.mockResolvedValue(null);
    mocks.extractValidatedFromUrl.mockResolvedValue(null);
  });

  it('validates and persists new source images, then backfills at most 20 historical topics', async () => {
    const inserted: NewTopic[] = [];
    const progress: CollectProgress[] = [];
    const fresh: NormalizedItem[] = [
      {
        title: '带 RSS 图片的新热点',
        url: 'https://news.example/new-with-hint',
        source: 'RSS',
        rawContent: '正文一',
        summary: '摘要一',
        score: 80,
        imageUrl: 'https://origin.example/hint.jpg',
        imageDescription: 'RSS 主图',
      },
      {
        title: '需要回源提图的新热点',
        url: 'https://news.example/new-from-page',
        source: 'AIhot',
        rawContent: '正文二',
        summary: '摘要二',
        score: 75,
      },
      {
        title: '无有效图片的新热点',
        url: 'https://news.example/new-without-image',
        source: 'RSS',
        rawContent: '正文三',
        summary: '摘要三',
        score: 70,
        imageUrl: 'https://origin.example/broken.jpg',
      },
    ];
    const oldWithImage = historicalTopic(101, 'https://news.example/history-101');
    const oldWithoutImage = historicalTopic(102, 'https://news.example/history-102');

    mocks.fetchAihot.mockResolvedValue(fresh);
    mocks.insertTopic.mockImplementation(async (topic: NewTopic) => {
      inserted.push(topic);
    });
    mocks.validateSourceImage.mockImplementation(async (value: string | undefined) =>
      value === 'https://origin.example/hint.jpg'
        ? { url: 'https://cdn.example/validated-hint.jpg', description: 'RSS 主图' }
        : null,
    );
    mocks.extractValidatedFromUrl.mockImplementation(async (url: string) => {
      const images: Record<string, { url: string; description: string } | null> = {
        'https://news.example/new-from-page': {
          url: 'https://cdn.example/new-from-page.jpg',
          description: '网页主图',
        },
        'https://news.example/new-without-image': null,
        'https://news.example/history-101': {
          url: 'https://cdn.example/history-101.jpg',
          description: '历史主图',
        },
        'https://news.example/history-102': null,
      };
      return images[url] ?? null;
    });
    mocks.listTopicsMissingImages.mockResolvedValue([oldWithImage, oldWithoutImage]);
    mocks.updateTopic.mockImplementation(async (id: number, patch: { image_url?: string | null }) =>
      id === oldWithImage.id ? { ...oldWithImage, image_url: patch.image_url ?? null } : null,
    );

    const result = await runCollect({
      sourceNames: ['aihot'],
      onProgress: (event) => progress.push(event),
    });

    expect(inserted.map((topic) => topic.image_url)).toEqual([
      'https://cdn.example/validated-hint.jpg',
      'https://cdn.example/new-from-page.jpg',
      null,
    ]);
    expect(mocks.validateSourceImage).toHaveBeenCalledWith(
      'https://origin.example/hint.jpg',
      'RSS 主图',
      'https://news.example/new-with-hint',
    );
    expect(mocks.extractValidatedFromUrl).toHaveBeenCalledWith(
      'https://news.example/new-from-page',
    );
    expect(mocks.listTopicsMissingImages).toHaveBeenCalledWith(20);
    expect(mocks.updateTopic).toHaveBeenCalledTimes(1);
    expect(mocks.updateTopic).toHaveBeenCalledWith(101, {
      image_url: 'https://cdn.example/history-101.jpg',
    });
    expect(result).toMatchObject({
      inserted: 3,
      skipped: 0,
      classified: 0,
      imagesCollected: 3,
    });

    const backfillProgress = progress.filter(
      (event) => event.message === '正在为历史热点补采来源图',
    );
    expect(backfillProgress[0]).toMatchObject({ current: 0, total: 2 });
    expect(backfillProgress.at(-1)).toMatchObject({ current: 2, total: 2 });
    expect(progress.at(-1)?.message).toContain('采集来源图 3 张');
    expect(mocks.clientQuery).toHaveBeenCalledWith(
      'SELECT pg_advisory_unlock($1, $2)',
      expect.any(Array),
    );
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('continues historical backfill when extraction or persistence fails and counts only saved images', async () => {
    const progress: CollectProgress[] = [];
    const extractFailure = historicalTopic(201, 'https://news.example/history-extract-fails');
    const updateFailure = historicalTopic(202, 'https://news.example/history-update-fails');
    const success = historicalTopic(203, 'https://news.example/history-success');

    mocks.listTopicsMissingImages.mockResolvedValue([extractFailure, updateFailure, success]);
    mocks.extractValidatedFromUrl.mockImplementation(async (url: string) => {
      if (url === extractFailure.url) throw new Error('image host unavailable');
      return {
        url: `https://cdn.example/${url.split('/').at(-1)}.jpg`,
        description: '历史主图',
      };
    });
    mocks.updateTopic.mockImplementation(async (id: number, patch: { image_url?: string | null }) => {
      if (id === updateFailure.id) throw new Error('database unavailable');
      return { ...success, image_url: patch.image_url ?? null };
    });

    const result = await runCollect({
      sourceNames: ['aihot'],
      onProgress: (event) => progress.push(event),
    });

    expect(mocks.listTopicsMissingImages).toHaveBeenCalledWith(20);
    expect(mocks.extractValidatedFromUrl).toHaveBeenCalledTimes(3);
    expect(mocks.updateTopic).toHaveBeenCalledTimes(2);
    expect(result.imagesCollected).toBe(1);
    expect(
      progress.filter((event) => event.message === '正在为历史热点补采来源图').at(-1),
    ).toMatchObject({ current: 3, total: 3 });
    expect(progress.at(-1)).toMatchObject({ step: 'done' });
  });
});
