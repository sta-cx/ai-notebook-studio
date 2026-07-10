import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NewsCollector } from './newsCollector';
import * as aihot from '../sources/aihot';
import * as rss from '../sources/rss';

vi.mock('../sources/aihot');
vi.mock('../sources/rss');

describe('NewsCollector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('从 AIhot 精选 + RSS 源采集新闻', async () => {
    vi.mocked(aihot.fetchAihotForDate).mockResolvedValue([
      { title: 'News 1', summary: 'Summary 1', url: 'https://a.com', source: 'aihot', publishTime: '2026-06-19', rawContent: 'Summary 1' },
    ]);
    vi.mocked(aihot.fetchAihotAllNews).mockResolvedValue([]);
    vi.mocked(rss.fetchRssSources).mockResolvedValue([
      { title: 'News 2', rawContent: 'Content 2', url: 'https://b.com', source: 'openai-blog', publishTime: '2026-06-19' },
    ]);

    const collector = new NewsCollector();
    const result = await collector.collect('2026-06-19');

    expect(aihot.fetchAihotForDate).toHaveBeenCalledWith('2026-06-19', 'selected');
    expect(rss.fetchRssSources).toHaveBeenCalledWith('2026-06-19');
    expect(result).toHaveLength(2);
    expect(result[0].title).toBe('News 1');
    expect(result[1].title).toBe('News 2');
  });

  it('自动去重相同 URL 的新闻', async () => {
    vi.mocked(aihot.fetchAihotForDate).mockResolvedValue([
      { title: 'Duplicate', url: 'https://same.com', summary: 'A', source: 'aihot', publishTime: '2026-06-19', rawContent: 'A' },
    ]);
    vi.mocked(aihot.fetchAihotAllNews).mockResolvedValue([
      { title: 'Duplicate', url: 'https://same.com', summary: 'B', source: 'aihot-all', publishTime: '2026-06-19', rawContent: 'B' },
    ]);
    vi.mocked(rss.fetchRssSources).mockResolvedValue([]);

    const collector = new NewsCollector();
    const result = await collector.collect('2026-06-19');

    expect(result).toHaveLength(1);
  });
});
