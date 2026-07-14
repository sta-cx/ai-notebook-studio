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
      maxTokens: 6000,
    });
    const normalized = stripCodeFence(rewritten).trim();
    if (!normalized) return cleaned;
    if (!preservesFactAnchors(cleaned, normalized)) {
      console.warn('Humanizer 改动了事实锚点，使用规则清理结果');
      return cleaned;
    }
    return normalized;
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
- 这是语言润色，不是重新写作：不得新增、删除或改写任何事实性主张，不得改变数字、日期、专有型号、证据编号或不确定性表述
- 不得把“可能”“尚未披露”“据来源称”等有限结论改成确定事实，也不得补充原文中没有的解释、因果或背景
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

function preservesFactAnchors(before: string, after: string): boolean {
  const original = collectFactAnchors(before);
  const rewritten = collectFactAnchors(after);
  return (
    original.length === rewritten.length &&
    original.every((anchor, index) => anchor === rewritten[index])
  );
}

function collectFactAnchors(content: string): string[] {
  const anchors = [
    ...(content.match(/https?:\/\/[^\s<>\])]+/g) ?? []).map((value) => `url:${value}`),
    ...(content.match(/\[E\d+]/gi) ?? []).map((value) => `evidence:${value.toUpperCase()}`),
    ...(content.match(/[\p{L}]+(?:[-_.]?\d[\p{L}\d%％./:+-]*)+|\d[\p{L}\d%％.,:/+-]*/gu) ?? [])
      .map((value) => `number:${value}`),
  ];
  return anchors.sort();
}
