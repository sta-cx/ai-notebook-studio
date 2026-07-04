import type { TopicRow, ColumnRow } from '@/lib/db/types';
import type { AiProvider } from '@/lib/ai';
import { loadPrompt, fillTemplate } from '@/lib/prompts';
import { withRetry } from './retry';
import { extractJson, asStr } from './parse';

export interface ParsedArticle {
  title: string;
  summary: string;
  content: string;
  keywords: string;
  cover_suggestion: string;
}

export interface GenerateInput {
  topic: TopicRow;
  column: ColumnRow;
  type: string;
}

/**
 * 解析模型输出为文章结构（纯函数）。
 * 优先抽取 JSON 对象；非 JSON（如日报 Markdown）则回退为纯文本 content + fallbackTitle。
 */
export function parseArticle(raw: string, fallbackTitle: string): ParsedArticle {
  const o = extractJson(raw) as Record<string, unknown> | null;
  if (o && typeof o === 'object') {
    const title = asStr(o.title).trim();
    const content = asStr(o.content).trim();
    if (title || content) {
      return {
        title: title || fallbackTitle,
        summary: asStr(o.summary),
        content: content || raw.trim(),
        keywords: asStr(o.keywords),
        cover_suggestion: asStr(o.cover_suggestion),
      };
    }
  }
  return {
    title: fallbackTitle,
    summary: '',
    content: raw.trim(),
    keywords: '',
    cover_suggestion: '',
  };
}

/**
 * 按栏目风格生成文章：选模板（日报→daily-report，其余→column-writer）→ 填充 → AI → 解析。
 * AI 重试 2 次；解析失败回退为纯文本 content（见 parseArticle）。
 */
export async function generateArticle(
  input: GenerateInput,
  provider: AiProvider,
): Promise<ParsedArticle> {
  const { topic, column, type } = input;
  const templateName = type === '日报' ? 'daily-report' : 'column-writer';
  const tpl = loadPrompt(templateName);

  const prompt = fillTemplate(tpl, {
    title: topic.title,
    summary: topic.summary ?? '',
    raw_content: topic.raw_content ?? '',
    column_name: column.name,
    audience: column.audience ?? '',
    type,
    article_length: column.article_length ?? '',
    style_prompt: column.style_prompt ?? '',
    // daily-report 模板用 {{topics}}：把单条热点作为一元数组喂入，保持模板语义完整。
    topics: JSON.stringify([
      {
        title: topic.title,
        summary: topic.summary ?? '',
        source: topic.source ?? '',
        url: topic.url ?? '',
      },
    ]),
  });

  const raw = await withRetry(() => provider.generateText({ prompt }), 2);
  return parseArticle(raw, topic.title);
}
