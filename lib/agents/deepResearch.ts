import { AiProvider } from '../ai';
import { fetchArticleContent } from '../utils/web-scraper';
import type { NewsCandidate } from './newsCollector';

/**
 * 新闻验证结果
 */
export interface VerificationResult {
  /** 新闻条目 */
  news: NewsCandidate;
  /** 是否通过验证 */
  isVerified: boolean;
  /** 置信度 (0-1) */
  confidence: number;
  /** 验证理由 */
  reasoning: string;
}

interface ContentAnalysis {
  score: number;
  reasoning: string;
}

/**
 * Deep Research Agent
 * 负责爬取原文并使用 AI 分析新闻质量
 */
export class DeepResearchAgent {
  constructor(private aiProvider: AiProvider) {}

  /**
   * 验证新闻候选列表，返回高质量新闻
   * @param candidates 候选新闻列表
   * @returns 验证通过的新闻列表
   */
  async verify(candidates: NewsCandidate[]): Promise<NewsCandidate[]> {
    // 优先验证前 20 条
    const priority = candidates.slice(0, 20);
    const rest = candidates.slice(20);

    // 批量验证，最多 5 个并发
    const results = await this.verifyBatch(priority, 2);

    // 过滤出通过验证的高质量新闻
    const verified = results
      .filter(r => r.isVerified && r.confidence > 0.7)
      .map(r => r.news);

    // 降级：剩余新闻简单过滤（标题长度 + URL 格式）
    const fallback = rest.filter(
      n => n.title.length >= 10 && n.url.startsWith('http')
    );

    return [...verified, ...fallback.slice(0, 10)];
  }

  /**
   * 批量验证新闻，控制并发数
   * @param items 待验证新闻列表
   * @param concurrency 并发数
   * @returns 验证结果列表
   */
  private async verifyBatch(
    items: NewsCandidate[],
    concurrency: number
  ): Promise<VerificationResult[]> {
    const results: VerificationResult[] = [];

    for (let i = 0; i < items.length; i += concurrency) {
      const batch = items.slice(i, i + concurrency);
      const batchResults = await Promise.all(
        batch.map(news => this.verifyOne(news))
      );
      results.push(...batchResults);
    }

    return results;
  }

  /**
   * 验证单条新闻
   * @param news 待验证新闻
   * @returns 验证结果
   */
  private async verifyOne(news: NewsCandidate): Promise<VerificationResult> {
    const content = await fetchArticleContent(news.url);

    if (!content) {
      return {
        news,
        isVerified: false,
        confidence: 0.3,
        reasoning: '无法访问原文',
      };
    }

    try {
      const analysis = await this.analyzeContent(news, content);
      return {
        news,
        isVerified: analysis.score > 0.7,
        confidence: analysis.score,
        reasoning: analysis.reasoning,
      };
    } catch (error) {
      console.warn('AI 分析失败', error);
      return {
        news,
        isVerified: false,
        confidence: 0.5,
        reasoning: 'AI 分析异常',
      };
    }
  }

  /**
   * 使用 AI 分析内容质量
   * @param news 新闻条目
   * @param content 原文内容
   * @returns 分析结果 (score + reasoning)
   */
  private async analyzeContent(
    news: NewsCandidate,
    content: string
  ): Promise<ContentAnalysis> {
    const truncated = content.slice(0, 5000);

    const prompt = `你是资深科技记者。分析这篇文章的质量和可信度。

标题：${news.title}
来源：${news.source}
原文（前 5000 字符）：
${truncated}

评估维度：
1. **来源权威性**：作者/机构是否权威？
2. **内容完整性**：是否为一手信息？有无引用来源？
3. **论证质量**：论据是否充分？逻辑是否清晰？
4. **时效性**：信息是否最新？有无明确发布时间？

输出 JSON（严格遵守格式）：
{
  "score": 0.85,
  "reasoning": "OpenAI 官方博客，一手信息，有详细数据和基准测试，权威可信"
}`;

    const response = await this.aiProvider.generateText({
      prompt,
      maxTokens: 300,
    });

    const result = this.extractJson(response);
    return {
      score: Math.min(Math.max(result.score ?? 0.5, 0), 1),
      reasoning: result.reasoning || '分析完成',
    };
  }

  /**
   * 从 AI 响应中提取 JSON
   * @param text AI 响应文本
   * @returns 解析后的对象
   */
  private extractJson(text: string): ContentAnalysis {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]) as Partial<ContentAnalysis>;
        return {
          score: typeof parsed.score === 'number' ? parsed.score : 0.5,
          reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning : '分析完成',
        };
      } catch {
        return { score: 0.5, reasoning: '解析失败' };
      }
    }
    return { score: 0.5, reasoning: '未找到 JSON' };
  }
}
