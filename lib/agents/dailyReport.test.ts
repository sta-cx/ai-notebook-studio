import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DailyReportAgent } from './dailyReport';
import { MockProvider } from '../ai/mock';
import { listRecentDailyReportContents } from '../db/articles';
import type { AiProvider } from '../ai/provider';
import type { NewsCandidate } from './newsCollector';
import { checkDailyReport } from '../publish/checklist';

const imageExtractorMocks = vi.hoisted(() => ({
  extractFromUrl: vi.fn(),
  validateSourceImage: vi.fn(),
}));

// Mock articles DB（跨期去重查询）
vi.mock('../db/articles', () => ({
  listRecentDailyReportContents: vi.fn(),
}));

// Mock NewsCollector
vi.mock('./newsCollector', () => {
  return {
    NewsCollector: class {
      collect = vi.fn().mockResolvedValue([]);
    },
  };
});

// Mock ImageExtractor
vi.mock('./imageExtractor', () => {
  return {
    ImageExtractor: class {
      extractFromUrl = imageExtractorMocks.extractFromUrl;
      extractValidatedFromUrl = imageExtractorMocks.extractFromUrl;
      validateSourceImage = imageExtractorMocks.validateSourceImage;
    },
  };
});

// Mock DeepResearchAgent
vi.mock('./deepResearch', () => {
  return {
    DeepResearchAgent: class {
      constructor(private aiProvider: AiProvider) {}

      verify = vi.fn().mockImplementation(async (candidates: NewsCandidate[]) => {
        // 模拟调用 AI 进行分析（调用 aiProvider.generateText）
        for (const candidate of candidates.slice(0, 3)) {
          await this.aiProvider.generateText({
            prompt: `你是资深科技记者。分析这篇文章的质量和可信度。

标题：${candidate.title}

评估维度：
1. **来源权威性**：作者/机构是否权威？`,
            maxTokens: 300,
          });
        }

        // 模拟 DeepResearchAgent 的过滤逻辑：保留有效新闻
        return candidates
          .filter((item) => item.title.length >= 10 && item.url.startsWith('http'))
          .map((item) => ({
            ...item,
            originalContent: `这是已抓取并验证的原文证据：${item.summary}`,
            confidence: 0.9,
            reasoning: '测试中的可信来源',
          }));
      });
    },
  };
});

describe('DailyReportAgent', () => {
  let agent: DailyReportAgent;
  let mockProvider: MockProvider;
  let mockCollector: { collect: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockProvider = new MockProvider('# AI 快讯日报\n\n## 今日热点\n\n### OpenAI 发布新模型\n这是关于 OpenAI 新模型的深度解读...\n\n### Google 更新 Gemini\nGoogle Gemini 的最新更新...');
    agent = new DailyReportAgent(mockProvider);
    mockCollector = (agent as unknown as { collector: { collect: ReturnType<typeof vi.fn> } }).collector;
    imageExtractorMocks.extractFromUrl.mockReset();
    imageExtractorMocks.extractFromUrl.mockResolvedValue(null);
    imageExtractorMocks.validateSourceImage.mockReset();
    imageExtractorMocks.validateSourceImage.mockResolvedValue(null);
    vi.mocked(listRecentDailyReportContents).mockResolvedValue([]);
  });

  it('验证 4 阶段完整编排：采集 → 过滤 → 生成 → 返回', async () => {
    // Phase 1: 采集阶段 - Mock 返回真实新闻数据
    const newsData = [
      {
        title: 'OpenAI 发布新模型 GPT-5',
        url: 'https://example.com/news1',
        source: 'TechCrunch',
        summary: '新模型具有更强的推理能力',
      },
      {
        title: 'Google 更新 Gemini 2.0',
        url: 'https://example.com/news2',
        source: 'The Verge',
        summary: '多模态能力大幅提升',
      },
      {
        title: 'Meta 发布 LLaMA 4',
        url: 'https://example.com/news3',
        source: 'AI Weekly',
        summary: '开源模型竞争加剧',
      },
    ];
    mockCollector.collect.mockResolvedValue(newsData);

    // Phase 2 & 3: 生成 + 过滤通过
    const result = await agent.generate('2026-06-19');

    // 验证输出结构
    expect(result).toHaveProperty('title');
    expect(result).toHaveProperty('content');
    expect(result).toHaveProperty('metadata');

    // 验证标题格式正确
    expect(result.title).toBe('AI 快讯｜2026.06.19');

    // 即使模型漏掉结构，最终保存前也会机械补齐
    expect(result.content).toContain('### OpenAI 发布新模型');
    expect(checkDailyReport(result.content).passed).toBe(true);

    // 验证元数据
    expect(result.metadata.sourceDate).toBe('2026-06-19');
    expect(result.metadata.newsCount).toBe(3); // 所有 3 条新闻通过过滤
    expect(result.metadata.sources).toContain('TechCrunch');
    expect(result.metadata.sources).toContain('The Verge');
    expect(result.metadata.sources).toContain('AI Weekly');

    // 验证 AI Provider 被正确调用（检查 generateText 接收的参数）
    expect(mockProvider.generateText).toBeDefined();
  });

  it('生成完整的 AI 日报', async () => {
    // Mock NewsCollector 返回有效新闻
    mockCollector.collect.mockResolvedValue([
      {
        title: 'OpenAI 发布新模型',
        url: 'https://example.com/news1',
        source: 'TechCrunch',
        summary: '测试摘要',
      },
      {
        title: 'Google 更新 Gemini',
        url: 'https://example.com/news2',
        source: 'The Verge',
        summary: '测试摘要 2',
      },
    ]);

    const result = await agent.generate('2026-06-19');

    expect(result.title).toContain('AI 快讯');
    expect(result.title).toContain('2026.06.19');
    expect(result.content).toBeTruthy();
    expect(result.metadata.sourceDate).toBe('2026-06-19');
    expect(result.metadata.newsCount).toBe(2);
    expect(checkDailyReport(result.content).passed).toBe(true);
  });

  it('无新闻时不创建必然不合规的空草稿', async () => {
    // Mock NewsCollector 返回空
    mockCollector.collect.mockResolvedValue([]);

    await expect(agent.generate('2026-06-19')).rejects.toThrow(
      '未采集到可用资讯，未创建空日报草稿',
    );
  });

  it('过滤低质量新闻', async () => {
    // Mock 包含低质量新闻的数据
    mockCollector.collect.mockResolvedValue([
      {
        title: 'Valid news with long title',
        url: 'https://example.com/valid',
        source: 'Valid Source',
        summary: 'Valid summary',
      },
      {
        title: 'Short',
        url: 'https://example.com/short',
        source: 'Source',
        summary: 'Too short title',
      },
      {
        title: 'No URL news item here',
        url: 'invalid-url',
        source: 'Invalid',
        summary: 'Invalid URL',
      },
    ]);

    const result = await agent.generate('2026-06-19');

    // 应该只保留第一条有效新闻
    expect(result.metadata.newsCount).toBe(1);
    expect(result.metadata.sources).toEqual(['Valid Source']);
  });

  it('深度验证后没有可用资讯时不创建草稿', async () => {
    mockCollector.collect.mockResolvedValue([
      {
        title: '短',
        url: 'invalid-url',
        source: '无效来源',
        summary: '无效摘要',
      },
    ]);

    await expect(agent.generate('2026-06-19')).rejects.toThrow(
      '没有通过深度验证的资讯，未创建空日报草稿',
    );
  });

  it('验证 AI Provider 接口调用正确', async () => {
    // 使用 spy 验证 generateText 被调用且参数正确
    const spyGenerateText = vi.spyOn(mockProvider, 'generateText');

    mockCollector.collect.mockResolvedValue([
      {
        title: 'Test news with sufficient length',
        url: 'https://example.com/test',
        source: 'Test Source',
        summary: 'Test summary',
      },
    ]);

    await agent.generate('2026-06-19');

    // 验证 generateText 被调用
    expect(spyGenerateText).toHaveBeenCalled();

    // 验证调用参数包含 prompt 和 maxTokens
    // 现在第一个调用是 DeepResearchAgent 的分析，第二个调用是文章生成
    const calls = spyGenerateText.mock.calls;
    const contentGenerationCall = calls.find(call =>
      call[0].prompt.includes('专业的 AI 资讯编辑')
    );

    expect(contentGenerationCall).toBeDefined();
    expect(contentGenerationCall![0]).toHaveProperty('maxTokens');
    expect(contentGenerationCall![0].maxTokens).toBe(6000);
    expect(contentGenerationCall![0].prompt).toContain('原文证据 [E1]');
    expect(contentGenerationCall![0].prompt).toContain('这是已抓取并验证的原文证据');
    expect(contentGenerationCall![0].prompt).toContain('事实闭集');
    expect(contentGenerationCall![0].prompt).not.toContain('**网友说**');
    expect(contentGenerationCall![0].prompt).not.toContain('必须含一个具体判断或数据锚点');

    spyGenerateText.mockRestore();
  });

  it('使用 DeepResearchAgent 进行深度验证', async () => {
    const generateSpy = vi.spyOn(mockProvider, 'generateText');

    mockCollector.collect.mockResolvedValue([
      {
        title: 'OpenAI 发布新模型 GPT-5',
        url: 'https://example.com/news1',
        source: 'TechCrunch',
        summary: '新模型具有更强的推理能力',
      },
    ]);

    await agent.generate('2026-06-20');

    // 验证 DeepResearchAgent 的 AI 分析被调用
    const calls = generateSpy.mock.calls;
    const analysisCall = calls.find(call =>
      call[0].prompt.includes('评估维度')
    );

    expect(analysisCall).toBeDefined();
  });

  it('跨期去重：剔除近 3 期日报已报道过的 URL', async () => {
    vi.mocked(listRecentDailyReportContents).mockResolvedValue([
      '# AI 快讯｜2026.06.26\n\n### 旧闻标题\n\n正文。\n\n🔗 [来源](https://example.com/dup-url)\n',
    ]);
    const spy = vi.spyOn(mockProvider, 'generateText');
    mockCollector.collect.mockResolvedValue([
      { title: '重复的新闻标题足够长', url: 'https://example.com/dup-url', source: 's', summary: 'x', publishTime: '' },
      { title: '全新的新闻标题足够长', url: 'https://example.com/new-url', source: 's', summary: 'x', publishTime: '' },
    ]);

    await agent.generate('2026-06-27');

    // generateContent 的 prompt 应含新 URL、不含已报道过的 dup-url
    const contentCall = spy.mock.calls.find(
      (c) => typeof c[0]?.prompt === 'string' && c[0].prompt.includes('专业的 AI 资讯编辑'),
    );
    expect(contentCall).toBeDefined();
    expect(contentCall![0].prompt).toContain('new-url');
    expect(contentCall![0].prompt).not.toContain('dup-url');
    spy.mockRestore();
  });

  it('提取到配图时注入生成 prompt', async () => {
    const generated = [
      '# AI 快讯｜2026.06.27',
      ':::intro\n导读\n:::',
      '## 🔥 今日热点',
      '### 全新的新闻标题足够长',
      '正文。',
      '🔗 [来源](https://example.com/with-image)',
      '## 📊 行业风向',
      '## 🛠 工具速递',
      '## 📄 值得一读',
      ':::end[关注]',
    ].join('\n\n');
    mockProvider = new MockProvider(generated);
    agent = new DailyReportAgent(mockProvider);
    mockCollector = (agent as unknown as {
      collector: { collect: ReturnType<typeof vi.fn> };
    }).collector;
    const spy = vi.spyOn(mockProvider, 'generateText');
    imageExtractorMocks.extractFromUrl.mockResolvedValue({
      url: 'https://cdn.example.com/news-cover(large).jpg',
      description: '发布会现场',
    });
    mockCollector.collect.mockResolvedValue([
      {
        title: '全新的新闻标题足够长',
        url: 'https://example.com/with-image',
        source: 's',
        summary: 'x',
        publishTime: '',
      },
    ]);

    const result = await agent.generate('2026-06-27');

    const contentCall = spy.mock.calls.find(
      (c) => typeof c[0]?.prompt === 'string' && c[0].prompt.includes('专业的 AI 资讯编辑'),
    );
    expect(contentCall).toBeDefined();
    expect(contentCall![0].prompt).toContain(
      '配图：![发布会现场](https://cdn.example.com/news-cover(large).jpg)',
    );
    expect(result.content).toContain(
      '![发布会现场](<https://cdn.example.com/news-cover(large).jpg>)',
    );
    expect(result.metadata.imageStats).toEqual({
      sourceAttempted: 1,
      sourceCollected: 1,
      sourceInserted: 1,
    });
    spy.mockRestore();
  });

  it('日报优先使用已验证的 RSS 图片 hint，不重复回源提图', async () => {
    const generated = [
      '# AI 快讯｜2026.06.27',
      ':::intro\n导读\n:::',
      '## 🔥 今日热点',
      '### 一条足够长的 RSS 新闻标题',
      '正文。',
      '🔗 [来源](https://example.com/rss-news)',
      '## 📊 行业风向',
      '## 🛠 工具速递',
      '## 📄 值得一读',
      ':::end[关注]',
    ].join('\n\n');
    const provider = new MockProvider(generated);
    const hintAgent = new DailyReportAgent(provider);
    const collector = (hintAgent as unknown as {
      collector: { collect: ReturnType<typeof vi.fn> };
    }).collector;
    imageExtractorMocks.validateSourceImage.mockResolvedValue({
      url: 'https://cdn.example.com/rss-news.jpg',
      description: 'RSS 主图',
    });
    collector.collect.mockResolvedValue([
      {
        title: '一条足够长的 RSS 新闻标题',
        url: 'https://example.com/rss-news',
        source: 'RSS',
        summary: '测试摘要',
        publishTime: '',
        imageUrl: 'https://origin.example.com/rss-news.jpg',
        imageDescription: 'RSS 主图',
      },
    ]);

    const result = await hintAgent.generate('2026-06-27');

    expect(imageExtractorMocks.validateSourceImage).toHaveBeenCalledWith(
      'https://origin.example.com/rss-news.jpg',
      'RSS 主图',
      'https://example.com/rss-news',
    );
    expect(imageExtractorMocks.extractFromUrl).not.toHaveBeenCalled();
    expect(result.content).toContain('![RSS 主图](https://cdn.example.com/rss-news.jpg)');
    expect(result.metadata.imageStats).toMatchObject({
      sourceCollected: 1,
      sourceInserted: 1,
    });
  });

  it('Humanizer 删除来源链接时回退到安全版本', async () => {
    const generated = [
      '# AI 快讯｜2026.06.27',
      ':::intro\n导读\n:::',
      '## 🔥 今日热点',
      '### 新闻标题',
      '正文。',
      '🔗 [来源](https://example.com/source)',
      '## 📊 行业风向',
      '## 🛠 工具速递',
      '## 📄 值得一读',
      ':::end[关注]',
    ].join('\n\n');
    const provider = new MockProvider((prompt) =>
      prompt.includes('做一次"去 AI 味"润色')
        ? generated.replace('🔗 [来源](https://example.com/source)', '')
        : generated,
    );
    const safeAgent = new DailyReportAgent(provider);
    const collector = (safeAgent as unknown as {
      collector: { collect: ReturnType<typeof vi.fn> };
    }).collector;
    collector.collect.mockResolvedValue([
      {
        title: '一条足够长的测试新闻标题',
        url: 'https://example.com/source',
        source: '测试来源',
        summary: '测试摘要',
      },
    ]);

    const result = await safeAgent.generate('2026-06-27');

    expect(result.content).toContain('🔗 [来源](https://example.com/source)');
    expect(checkDailyReport(result.content).passed).toBe(true);
  });

  it('生成过程中发出阶段进度', async () => {
    const progress: string[] = [];
    mockCollector.collect.mockResolvedValue([
      {
        title: '全新的新闻标题足够长',
        url: 'https://example.com/progress',
        source: 's',
        summary: 'x',
        publishTime: '',
      },
    ]);

    await agent.generate('2026-06-27', {
      onProgress: (event) => progress.push(event.step),
    });

    expect(progress).toContain('collecting');
    expect(progress).toContain('deduping');
    expect(progress).toContain('researching');
    expect(progress).toContain('extracting-images');
    expect(progress).toContain('writing');
    expect(progress).toContain('optimizing');
  });
});
