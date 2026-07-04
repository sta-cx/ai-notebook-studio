import type { AiProvider } from '@/lib/ai/provider';

const BANNED_PHRASES = [
  ['这步棋走得漂亮', '这次动作值得关注'],
  ['这才是真正的', '这是'],
  ['更有说服力的是，', '更具体的是，'],
  ['不难看出，', '可以看到，'],
  ['值得一提的是，', '另外，'],
] as const;

export async function humanizeChineseMarkdown(
  content: string,
  provider?: AiProvider,
): Promise<string> {
  const cleaned = applyRuleBasedHumanizer(content);
  if (!provider || !cleaned.trim()) return cleaned;

  try {
    const rewritten = await provider.generateText({
      prompt: buildHumanizerPrompt(cleaned),
      maxTokens: 4000,
    });
    const normalized = stripCodeFence(rewritten).trim();
    return normalized || cleaned;
  } catch (error) {
    console.warn('Humanizer 失败，使用规则清理结果:', error);
    return cleaned;
  }
}

export function applyRuleBasedHumanizer(content: string): string {
  let next = content;
  for (const [from, to] of BANNED_PHRASES) {
    next = next.split(from).join(to);
  }
  return next
    .replace(/([。！？])\1+/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function buildHumanizerPrompt(content: string): string {
  return `你是中文科技内容编辑。请把下面这篇 Markdown 日报做一次"去 AI 味"润色。

要求：
- 保留所有事实、数字、来源链接、Markdown 图片、标题层级和 :::intro / :::end 块
- 不新增新闻，不删除新闻，不改变立场
- 缩短套话，减少空泛判断；把"我的看法"改得更像真实作者的具体判断
- 句子长短有变化，中文自然，不堆形容词，不使用营销腔
- 只输出润色后的 Markdown 正文，不要解释

正文：
${content}`;
}

function stripCodeFence(text: string): string {
  return text.replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/i, '');
}
