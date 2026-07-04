import { NewsCollector, type NewsCandidate } from './newsCollector';
import { ImageExtractor, type ImageResult } from './imageExtractor';
import { DeepResearchAgent } from './deepResearch';
import { humanizeChineseMarkdown } from './humanizer';
import { AiProvider } from '../ai';
import { listRecentDailyReportContents } from '../db/articles';
import { jaccardSimilarity } from '../utils/dedupe';

export interface DailyReportResult {
  title: string;
  content: string;
  metadata: {
    sourceDate: string;
    newsCount: number;
    sources: string[];
  };
}

export type DailyReportProgressStep =
  | 'collecting'
  | 'deduping'
  | 'researching'
  | 'extracting-images'
  | 'writing'
  | 'saving'
  | 'optimizing';

export interface DailyReportProgress {
  step: DailyReportProgressStep;
  message: string;
  current?: number;
  total?: number;
}

export interface DailyReportGenerateOptions {
  onProgress?: (progress: DailyReportProgress) => void;
}

type ReportNewsItem = NewsCandidate & {
  image?: ImageResult | null;
};

export class DailyReportAgent {
  private collector: NewsCollector;
  private imageExtractor: ImageExtractor;
  private deepResearch: DeepResearchAgent;
  private aiProvider: AiProvider;

  constructor(aiProvider: AiProvider) {
    this.collector = new NewsCollector();
    this.imageExtractor = new ImageExtractor();
    this.deepResearch = new DeepResearchAgent(aiProvider);
    this.aiProvider = aiProvider;
  }

  /**
   * 生成 AI 日报
   * @param date YYYY-MM-DD
   */
  async generate(date: string, options: DailyReportGenerateOptions = {}): Promise<DailyReportResult> {
    // Phase 1: 信息采集
    this.emitProgress(options, {
      step: 'collecting',
      message: '正在采集昨日 AI 资讯',
    });
    const candidates = await this.collector.collect(date);

    if (candidates.length === 0) {
      return {
        title: `AI 快讯｜${this.formatDate(date)}`,
        content: '今日暂无重要资讯，请明天再来查看。',
        metadata: {
          sourceDate: date,
          newsCount: 0,
          sources: [],
        },
      };
    }

    // Phase 1.5: 跨期去重——剔除近 3 期日报已报道过的（URL 命中或标题 Jaccard>0.7）
    this.emitProgress(options, {
      step: 'deduping',
      message: `正在和历史日报去重（${candidates.length} 条）`,
      current: candidates.length,
      total: candidates.length,
    });
    const fresh = await this.dedupeAgainstHistory(candidates);
    const toVerify = fresh.length > 0 ? fresh : candidates;

    // Phase 2: 深度调研（爬取原文 + AI 质量分析）
    this.emitProgress(options, {
      step: 'researching',
      message: `正在深度验证 ${toVerify.length} 条候选资讯`,
      total: toVerify.length,
    });
    const verified = await this.deepResearch.verify(toVerify);

    // Phase 2.5: 配图提取（失败降级为无配图，不阻断生成）
    this.emitProgress(options, {
      step: 'extracting-images',
      message: `正在提取前 ${Math.min(verified.length, 6)} 条新闻配图`,
      total: Math.min(verified.length, 6),
    });
    const verifiedWithImages = await this.attachImages(verified, options);

    // Phase 3: 内容生成
    this.emitProgress(options, {
      step: 'writing',
      message: `正在生成日报正文（${verified.length} 条新闻）`,
      total: verified.length,
    });
    const content = await this.generateContent(verifiedWithImages, date);

    // Phase 4: 内容优化（独立 Humanizer pass；失败时使用原文降级）
    this.emitProgress(options, {
      step: 'optimizing',
      message: '正在润色文案，降低 AI 腔',
    });
    const optimized = await humanizeChineseMarkdown(content, this.aiProvider);

    return {
      title: `AI 快讯｜${this.formatDate(date)}`,
      content: optimized,
      metadata: {
        sourceDate: date,
        newsCount: verified.length,
        sources: [...new Set(verified.map(v => v.source))],
      },
    };
  }

  private async generateContent(items: ReportNewsItem[], date: string): Promise<string> {
    const dot = this.formatDate(date);
    const newsList = items
      .map((item, i) => {
        const imageLine = item.image
          ? `\n   配图：![${item.image.description}](${item.image.url})`
          : '';
        return `${i + 1}. ${item.title}\n   来源名：${item.source}\n   链接：${item.url}${imageLine}\n   摘要：${item.summary}`;
      })
      .join('\n\n');

    const prompt = `你是一位专业的 AI 资讯编辑，也是公众号「学习AI笔记本」的主笔。请把以下新闻整理成一篇严格符合公众号规范的 AI 快讯文章。

日期：${date}（标题中显示为 ${dot}）
新闻条数：${items.length}（同一事件可能有多个来源，必须合并为一条，禁止重复报道同一事件）

新闻列表：
${newsList}

## 硬性规范（逐条遵守，缺一不可）
1. 第一行标题必须是：# AI 快讯｜${dot}（用全角｜，日期用点分；不要写成"AI 资讯日报"或任何其他形式）
2. 紧接引导块：
   :::intro
   2-3 句总览今日 AI 圈动态 + "关注「学习AI笔记本」，不错过重要进展"
   :::
3. 四个板块按此固定顺序，每个用 ## 二级标题（某板块确无内容也保留标题，写"本期暂无"）：
   ## 🔥 今日热点   （模型发布、重大事件、监管政策）
   ## 📊 行业风向   （市场数据、融资、投资、产业趋势）
   ## 🛠 工具速递   （新产品、工具更新、开源项目）
   ## 📄 值得一读   （深度文章、观点、研究）
4. 每条新闻用 ### 三级标题，结构固定：
   - 1-2 段正文（合计 150-200 字，说清事实）
   - 若新闻列表提供"配图"，在第一段正文后插入该 Markdown 图片；未提供则不要编造图片
   - 引用块 > **网友说**：「短评1」「短评2」「短评3」（加粗，2-3 条）
   - 引用块 > **我的看法**：你的观点（80-120 字，必须含一个具体判断或数据锚点）
   - 🔗 [来源名](URL)（必须是 markdown 链接格式；禁止写成"来源：URL"纯文字）
5. 结尾：:::end[关注「学习AI笔记本」，每天获取 AI 最新资讯 📚]
6. 总字数 2500-3500 字，精选 5-6 条核心新闻（按重要性取舍，宁缺毋滥）
7. 同一事件多个来源 → 合并成一条，在"我的看法"中综合多源信息

## 去 AI 味（必须遵守）
- 禁用套话："这步棋走得漂亮""比任何 XX 都更有说服力""越被 XX 越 XX""这才是真正的 XX"
- 不堆砌形容词、不三段式排比、不滥用破折号
- "我的看法"必须有具体观点，不要就事论事的空泛点评
- 信任读者，直接陈述事实；变化句子长度和节奏

只输出 Markdown 正文，不要任何解释、前后缀或代码块包裹。`;

    const response = await this.aiProvider.generateText({ prompt, maxTokens: 4000 });
    return response;
  }

  private async attachImages(
    items: NewsCandidate[],
    options: DailyReportGenerateOptions,
  ): Promise<ReportNewsItem[]> {
    const imageLimit = 6;
    const attached: ReportNewsItem[] = [];
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      if (index >= imageLimit) {
        attached.push(item);
        continue;
      }
      const image = await this.imageExtractor.extractFromUrl(item.url).catch(() => null);
      attached.push({ ...item, image });
      this.emitProgress(options, {
        step: 'extracting-images',
        message: `已处理配图 ${index + 1}/${Math.min(items.length, imageLimit)}`,
        current: index + 1,
        total: Math.min(items.length, imageLimit),
      });
    }
    return attached;
  }

  private emitProgress(
    options: DailyReportGenerateOptions,
    progress: DailyReportProgress,
  ): void {
    options.onProgress?.(progress);
  }

  private formatDate(date: string): string {
    // 2026-06-19 → 2026.06.19
    return date.replace(/-/g, '.');
  }

  /**
   * 跨期去重：剔除近 3 期日报已报道过的候选（URL 命中或标题 Jaccard>0.7）。
   * DB 不可用时降级返回原列表（不阻断生成）。
   */
  private async dedupeAgainstHistory(candidates: NewsCandidate[]): Promise<NewsCandidate[]> {
    try {
      const history = await listRecentDailyReportContents(3);
      if (!history.length) return candidates;

      const historyUrls = new Set<string>();
      const historyTitles: string[] = [];
      for (const c of history) {
        if (!c) continue;
        for (const m of c.matchAll(/\]\((https?:[^)\s]+)\)/g)) {
          historyUrls.add(this.normUrl(m[1]));
        }
        for (const m of c.matchAll(/^###\s+(.+)$/gm)) {
          historyTitles.push(m[1].trim());
        }
      }

      return candidates.filter((c) => {
        const u = this.normUrl(c.url);
        if (u && historyUrls.has(u)) return false;
        for (const ht of historyTitles) {
          if (jaccardSimilarity(c.title, ht) > 0.7) return false;
        }
        return true;
      });
    } catch {
      return candidates; // DB 不可用 → 跳过跨期去重
    }
  }

  private normUrl(url: string): string {
    try {
      const u = new URL(url);
      return (u.origin + u.pathname).toLowerCase().replace(/\/$/, '');
    } catch {
      return (url || '').toLowerCase();
    }
  }
}
