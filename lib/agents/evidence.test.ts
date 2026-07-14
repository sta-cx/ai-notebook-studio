import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TopicRow } from '@/lib/db/types';
import { fetchArticleContent } from '@/lib/utils/web-scraper';
import { buildEvidencePack, formatEvidencePack } from './evidence';

vi.mock('@/lib/utils/web-scraper', () => ({
  fetchArticleContent: vi.fn(),
}));

const topic: TopicRow = {
  id: 1,
  title: '证据测试热点',
  summary: '摘要',
  raw_content: '数据库原始正文',
  source: '官方博客',
  url: 'https://example.com/news',
  score: 90,
  recommended_columns: null,
  status: 'new',
  publish_time: null,
  created_at: '2026-07-13',
};

describe('buildEvidencePack', () => {
  beforeEach(() => {
    vi.mocked(fetchArticleContent).mockReset();
  });

  it('优先抓取 URL 正文并传递参数化上限', async () => {
    vi.mocked(fetchArticleContent).mockResolvedValue('在线原文'.repeat(80));

    const pack = await buildEvidencePack(topic, { maxContentChars: 800 });

    expect(fetchArticleContent).toHaveBeenCalledWith(topic.url, { maxChars: 800 });
    expect(pack.status).toBe('ready');
    expect(pack.sources[0]).toMatchObject({
      id: 'E1',
      title: topic.title,
      publisher: topic.source,
      url: topic.url,
      fetchStatus: 'fetched',
    });
    expect(pack.sources[0].fetchedAt).toBeTruthy();
  });

  it('抓取失败时保留 raw_content fallback', async () => {
    vi.mocked(fetchArticleContent).mockResolvedValue(null);

    const pack = await buildEvidencePack(topic);

    expect(pack.status).toBe('insufficient');
    expect(pack.sources[0]).toMatchObject({
      content: '数据库原始正文',
      fetchStatus: 'fallback',
    });
    expect(pack.warnings.join(' ')).toContain('raw_content');
  });

  it('完全无资料时返回 failed 来源和 insufficient 状态', async () => {
    vi.mocked(fetchArticleContent).mockResolvedValue(null);

    const pack = await buildEvidencePack({ ...topic, raw_content: null });

    expect(pack.status).toBe('insufficient');
    expect(pack.sources[0]).toMatchObject({ content: '', fetchStatus: 'failed' });
    expect(formatEvidencePack(pack)).toContain('[证据 E1]');
    expect(formatEvidencePack(pack)).toContain('禁止补写未知事实');
  });
});
