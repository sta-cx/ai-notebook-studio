import { z } from 'zod';
import { ok, handleRoute, ApiError } from '@/lib/api/respond';
import { getTopic, updateTopic } from '@/lib/db/topics';
import { getColumn } from '@/lib/db/columns';
import { getArticle, insertArticle, updateArticle } from '@/lib/db/articles';
import { generateArticle } from '@/lib/agents/writer';
import { getProvider, AiProviderError } from '@/lib/ai';
import { ImageExtractor } from '@/lib/agents/imageExtractor';
import {
  insertLeadSourceImage,
  restoreDailyReportSourceImages,
} from '@/lib/articles/sourceImages';
import { generateOptionalArticleCover } from '@/lib/articles/generatedImages';
import { buildTopicEvidencePack } from '@/lib/agents/evidence';
import {
  getArticleQualitySnapshot,
  runArticleQualityReview,
} from '@/lib/quality/reviewService';

const Body = z.object({
  topicId: z.number().int().positive(),
  columnId: z.number().int().positive(),
  type: z.string().min(1),
  generateImage: z.boolean().optional().default(true),
});

/**
 * 核心：根据热点 + 栏目生成文章并入库（status=draft），同时标记热点 used。
 * 校验失败 → VALIDATION_ERROR；AI 不可用/失败 → AI_PROVIDER_ERROR(502)。
 */
export function POST(req: Request) {
  return handleRoute(async () => {
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new ApiError('VALIDATION_ERROR', 'topicId / columnId / type 必填');
    const { topicId, columnId, type, generateImage } = parsed.data;

    const [topic, column] = await Promise.all([getTopic(topicId), getColumn(columnId)]);
    if (!topic) throw new ApiError('VALIDATION_ERROR', '热点不存在');
    if (!column) throw new ApiError('VALIDATION_ERROR', '栏目不存在');

    const provider = getProvider();
    const evidence = await buildTopicEvidencePack(topic, { maxContentChars: 10_000 });
    let draft;
    try {
      draft = await generateArticle({ topic, column, type, evidence }, provider);
    } catch (e) {
      if (e instanceof AiProviderError) throw new ApiError('AI_PROVIDER_ERROR', e.message);
      throw e;
    }

    const imageExtractor = new ImageExtractor();
    const sourceImage =
      (await imageExtractor.validateSourceImage(topic.image_url, topic.title, topic.url ?? undefined)) ??
      (topic.url ? await imageExtractor.extractValidatedFromUrl(topic.url) : null);
    const withSourceImage = sourceImage
      ? type === '日报'
        ? restoreDailyReportSourceImages(draft.content, [
            {
              url: sourceImage.url,
              alt: sourceImage.description,
              sourceUrl: topic.url ?? undefined,
              title: topic.title,
            },
          ])
        : insertLeadSourceImage(draft.content, {
            url: sourceImage.url,
            alt: sourceImage.description,
            sourceUrl: topic.url ?? undefined,
            title: topic.title,
          })
      : { content: draft.content, inserted: false };

    let article = await insertArticle({
      topic_id: topic.id,
      column_id: column.id,
      title: draft.title,
      summary: draft.summary || null,
      content: withSourceImage.content || null,
      keywords: draft.keywords || null,
      cover_suggestion: sourceImage?.url || draft.cover_suggestion || null,
      type,
      status: 'draft',
    });

    // 标记热点已使用（失败不影响已生成的文章）
    await updateTopic(topic.id, {
      status: 'used',
      ...(sourceImage ? { image_url: sourceImage.url } : {}),
    }).catch(() => {});

    let cover = generateImage
      ? await generateOptionalArticleCover({
          title: article.title,
          content: article.content ?? '',
          summary: article.summary,
          suggestion: draft.cover_suggestion,
          dailyReport: type === '日报',
        })
      : { status: 'skipped_disabled' as const };
    if (cover.dataUrl) {
      try {
        const updated = await updateArticle(article.id, { cover_suggestion: cover.dataUrl });
        if (updated) {
          article = updated;
        } else {
          cover = { status: 'failed', message: 'AI 封面已生成，但保存失败' };
        }
      } catch (error) {
        cover = {
          status: 'failed',
          message: `AI 封面已生成，但保存失败：${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
    }

    let quality = null;
    try {
      quality = await runArticleQualityReview(article.id, provider, { evidence });
    } catch (error) {
      console.warn('[articles/generate] 自动事实审校失败，草稿已保留', error);
      const latest = await getArticle(article.id);
      if (latest) quality = await getArticleQualitySnapshot(latest);
    }

    return ok({
      article: {
        id: article.id,
        title: article.title,
        updatedAt: article.updated_at,
      },
      images: {
        sourceInserted: sourceImage && withSourceImage.inserted ? 1 : 0,
        cover: { status: cover.status, message: cover.message },
      },
      quality: quality ? {
        state: quality.state,
        summary: quality.review?.summary ?? quality.review?.error_message ?? null,
      } : null,
    });
  });
}
