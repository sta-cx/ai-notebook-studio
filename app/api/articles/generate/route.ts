import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getTopic, updateTopic } from '@/lib/db/topics';
import { getColumn } from '@/lib/db/columns';
import { insertArticle } from '@/lib/db/articles';
import { generateArticle } from '@/lib/agents/writer';
import { getProvider, AiProviderError } from '@/lib/ai';

const Body = z.object({
  topicId: z.number().int().positive(),
  columnId: z.number().int().positive(),
  type: z.string().min(1),
});

/**
 * 核心：根据热点 + 栏目生成文章并入库（status=draft），同时标记热点 used。
 * 校验失败 → VALIDATION_ERROR；AI 不可用/失败 → AI_PROVIDER_ERROR(502)。
 */
export function POST(req: Request) {
  return handleRoute(async () => {
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', 'topicId / columnId / type 必填');
    const { topicId, columnId, type } = parsed.data;

    const [topic, column] = await Promise.all([getTopic(topicId), getColumn(columnId)]);
    if (!topic) throw new ApiError('VALIDATION_ERROR', '热点不存在');
    if (!column) throw new ApiError('VALIDATION_ERROR', '栏目不存在');

    let draft;
    try {
      draft = await generateArticle({ topic, column, type }, getProvider());
    } catch (e) {
      if (e instanceof AiProviderError) throw new ApiError('AI_PROVIDER_ERROR', e.message);
      throw e;
    }

    const article = await insertArticle({
      topic_id: topic.id,
      column_id: column.id,
      title: draft.title,
      summary: draft.summary || null,
      content: draft.content || null,
      keywords: draft.keywords || null,
      cover_suggestion: draft.cover_suggestion || null,
      type,
      status: 'draft',
    });

    // 标记热点已使用（失败不影响已生成的文章）
    await updateTopic(topic.id, { status: 'used' }).catch(() => {});

    return ok(article);
  });
}
