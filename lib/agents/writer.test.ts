import { beforeEach, describe, it, expect, vi } from 'vitest';
import { parseArticle, generateArticle } from './writer';
import { MockProvider } from '@/lib/ai/mock';
import type { AiProvider } from '@/lib/ai';
import type { TopicRow, ColumnRow } from '@/lib/db/types';
import { checkDailyReport } from '@/lib/publish/checklist';
import { fetchArticleContent } from '@/lib/utils/web-scraper';

vi.mock('@/lib/utils/web-scraper', () => ({
  fetchArticleContent: vi.fn(),
}));

const topic: TopicRow = {
  id: 1,
  title: '某热点标题',
  summary: '热点摘要',
  raw_content: '原文内容',
  source: 'aihot',
  url: 'http://x/1',
  score: 80,
  recommended_columns: null,
  status: 'new',
  publish_time: null,
  created_at: '2026-06-19',
};

const column: ColumnRow = {
  id: 2,
  name: 'AI日报',
  description: null,
  audience: 'AI从业者',
  article_length: 800,
  style_prompt: '简洁有料',
  prompt_template: null,
  created_at: '2026-06-19',
};

describe('parseArticle', () => {
  it('parses valid JSON (even with surrounding text) into structured fields', () => {
    const raw =
      '前言 {"title":"T","summary":"S","content":"# 正文","keywords":"a,b","cover_suggestion":"封面"} 后缀';
    expect(parseArticle(raw, 'fallback')).toEqual({
      title: 'T',
      summary: 'S',
      content: '# 正文',
      keywords: 'a,b',
      cover_suggestion: '封面',
    });
  });

  it('falls back to raw text as content when output is not JSON', () => {
    const raw = '# 这是一篇 Markdown 日报\n没有 JSON。';
    expect(parseArticle(raw, '日报标题')).toEqual({
      title: '日报标题',
      summary: '',
      content: '# 这是一篇 Markdown 日报\n没有 JSON。',
      keywords: '',
      cover_suggestion: '',
    });
  });

  it('uses fallback title when JSON omits title', () => {
    const r = parseArticle('{"content":"只有正文"}', 'FB');
    expect(r.title).toBe('FB');
    expect(r.content).toBe('只有正文');
  });
});

describe('generateArticle', () => {
  beforeEach(() => {
    vi.mocked(fetchArticleContent).mockReset();
    vi.mocked(fetchArticleContent).mockResolvedValue(
      '这是从热点 URL 抓取到的原文证据。'.repeat(20),
    );
  });

  it('returns parsed article from provider JSON (非日报 → column-writer)', async () => {
    const mock = new MockProvider(
      '{"title":"深度标题","summary":"摘要","content":"正文","keywords":"k","cover_suggestion":"封面建议"}',
    );
    const r = await generateArticle({ topic, column, type: '深度' }, mock);
    expect(r.title).toBe('深度标题');
    expect(r.content).toBe('正文');
  });

  it('injects style_prompt / audience / article_length / title into the prompt', async () => {
    let seen = '';
    const spy: AiProvider = {
      async generateText({ prompt }) {
        seen = prompt;
        return '{"title":"t","content":"c"}';
      },
    };
    await generateArticle({ topic, column, type: '深度' }, spy);
    expect(seen).toContain('简洁有料'); // style_prompt
    expect(seen).toContain('AI从业者'); // audience
    expect(seen).toContain('800'); // article_length
    expect(seen).toContain('某热点标题'); // topic.title
    expect(seen).toContain('[证据 E1]');
    expect(seen).toContain('http://x/1');
    expect(seen).toContain('这是从热点 URL 抓取到的原文证据');
    expect(seen).toContain('事实闭集');
  });

  it('接受复用的 evidence，资料不足时仍生成并注入禁止补写约束', async () => {
    let seen = '';
    const spy: AiProvider = {
      async generateText({ prompt }) {
        seen = prompt;
        return '{"title":"t","content":"仅陈述已知事实"}';
      },
    };

    const result = await generateArticle({
      topic,
      column,
      type: '深度',
      evidence: {
        status: 'insufficient',
        warnings: ['只有标题资料'],
        sources: [{
          id: 'E9',
          title: topic.title,
          publisher: '测试来源',
          url: 'https://example.com/e9',
          content: '仅有一句资料',
          fetchStatus: 'fallback',
        }],
      },
    }, spy);

    expect(result.content).toBe('仅陈述已知事实');
    expect(seen).toContain('证据状态：insufficient');
    expect(seen).toContain('[证据 E9]');
    expect(seen).toContain('不得为了达到目标字数补写未知事实');
    expect(fetchArticleContent).not.toHaveBeenCalled();
  });

  it('日报生成后自动补齐统一结构', async () => {
    let seen = '';
    const spy: AiProvider = {
      async generateText({ prompt }) {
        seen = prompt;
        return '# 今日 AI 日报\n正文 markdown';
      },
    };
    const r = await generateArticle({ topic, column, type: '日报' }, spy);
    expect(seen).toContain('今日热点'); // daily-report 模板特征
    expect(seen).toContain('某热点标题'); // topics 数组含该标题
    expect(r.title).toBe('AI 快讯｜2026.06.19');
    expect(r.content).toContain('正文 markdown');
    expect(checkDailyReport(r.content).passed).toBe(true);
  });
});
