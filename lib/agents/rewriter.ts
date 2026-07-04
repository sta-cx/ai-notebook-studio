import type { ArticleRow } from '@/lib/db/types';
import { type AiProvider } from '@/lib/ai';
import { loadPrompt, fillTemplate } from '@/lib/prompts';
import { withRetry } from './retry';
import { extractJson, asStr } from './parse';

export const SUPPORTED_PLATFORMS = ['wechat'] as const;

export interface RewriteInput {
  source: Pick<ArticleRow, 'title' | 'content' | 'summary'>;
  platform: string;
}

/** 解析改写输出为 {title, content, summary}；非 JSON 回退 content=raw、title=fallback、summary=''。 */
export function parseRewrite(
  raw: string,
  fallbackTitle: string,
): { title: string; content: string; summary: string } {
  const o = extractJson(raw) as Record<string, unknown> | null;
  if (o && typeof o === 'object') {
    const title = asStr(o.title).trim();
    const content = asStr(o.content).trim();
    if (title || content) {
      return {
        title: title || fallbackTitle,
        content: content || raw.trim(),
        summary: asStr(o.summary),
      };
    }
  }
  return { title: fallbackTitle, content: raw.trim(), summary: '' };
}

/** 按平台改写源文章。platform 不在白名单抛 Error；AI 重试 2 次后冒泡 AiProviderError。 */
export async function rewriteArticle(
  input: RewriteInput,
  provider: AiProvider,
): Promise<{ title: string; content: string; summary: string }> {
  if (!(SUPPORTED_PLATFORMS as readonly string[]).includes(input.platform)) {
    throw new Error(`不支持的平台：${input.platform}`);
  }
  const tpl = loadPrompt(`rewrite-${input.platform}`);
  const prompt = fillTemplate(tpl, {
    source_title: input.source.title,
    source_content: input.source.content ?? '',
    source_summary: input.source.summary ?? '',
  });
  const raw = await withRetry(() => provider.generateText({ prompt }), 2);
  return parseRewrite(raw, input.source.title);
}
