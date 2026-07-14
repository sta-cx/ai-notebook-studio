/**
 * POST /api/publish/wechat
 *
 * 将文章发布到微信公众号草稿箱，或执行无发布副作用 dry-run 预检。
 */

import { z } from 'zod';
import { fail, ok } from '@/lib/api/respond';
import { getPool } from '@/lib/db/client';
import { getArticle, updateArticle } from '@/lib/db/articles';
import { insertPublishHistory } from '@/lib/db/publishHistory';
import { createWechatPublisher } from '@/lib/publish/wechat';
import { markdownToWechatHtml } from '@/lib/publish/format';
import { generateCoverDataUrl, buildDailyCoverPrompt, extractH3Titles } from '@/lib/publish/cover';
import {
  contentNeedsWechatFormatter,
  loadWechatPublishPreflightConfig,
  resolveWechatPublishCoverImageUrl,
  runWechatPublishPreflight,
  type PublishPreflightResult,
} from '@/lib/publish/preflight';
import { getArticleQualitySnapshot } from '@/lib/quality/reviewService';

const PublishWechatRequest = z.object({
  articleId: z.number().int().positive(),
  dryRun: z.boolean().optional().default(false),
  coverImageUrl: z.string().trim().min(1).optional(),
});

type PublishWechatBody = z.infer<typeof PublishWechatRequest>;
type PublishStage =
  | 'preflight'
  | 'publish_lock'
  | 'wechat_publisher'
  | 'cover_generation'
  | 'format'
  | 'wechat_draft'
  | 'article_update';

interface PublishHistoryAttempt {
  articleId: number;
  mode: 'dry_run' | 'publish';
  status: 'success' | 'failed';
  stage: PublishStage;
  startedAt: number;
  mediaId?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown>;
}

const WECHAT_PUBLISH_LOCK_NAMESPACE = BigInt(20_260_705);
const ADVISORY_LOCK_KEYSPACE = BigInt(4_294_967_296);
const PUBLISH_IN_PROGRESS_MESSAGE = '该文章正在发布中，请稍后再试';

function preflightMetadata(preflight: PublishPreflightResult): Record<string, unknown> {
  return { preflight };
}

async function recordPublishAttempt(input: PublishHistoryAttempt): Promise<void> {
  await insertPublishHistory({
    article_id: input.articleId,
    platform: 'wechat',
    mode: input.mode,
    status: input.status,
    stage: input.stage,
    media_id: input.mediaId ?? null,
    error_message: input.errorMessage ?? null,
    duration_ms: Math.max(0, Date.now() - input.startedAt),
    metadata: input.metadata ?? {},
  }).catch((err) => {
    console.warn('写入发布历史失败:', err);
  });
}

async function parseBody(req: Request): Promise<PublishWechatBody | null> {
  const json = await req.json().catch(() => null);
  const parsed = PublishWechatRequest.safeParse(json);
  return parsed.success ? parsed.data : null;
}

function publishLockKey(articleId: number): string {
  return (
    WECHAT_PUBLISH_LOCK_NAMESPACE * ADVISORY_LOCK_KEYSPACE +
    BigInt(articleId)
  ).toString();
}

async function tryAcquirePublishLock(articleId: number): Promise<(() => Promise<void>) | null> {
  const client = await getPool().connect();
  const key = publishLockKey(articleId);
  let locked = false;

  try {
    const result = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1::bigint) AS locked',
      [key],
    );
    locked = result.rows[0]?.locked === true;
    if (!locked) {
      client.release();
      return null;
    }
  } catch (err) {
    client.release();
    throw err;
  }

  return async () => {
    if (!locked) return;
    locked = false;
    try {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [key]);
    } catch (err) {
      console.warn('释放微信发布锁失败:', err);
    } finally {
      client.release();
    }
  };
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  let articleId: number | undefined;
  let requestMode: 'dry_run' | 'publish' = 'publish';
  let currentStage: PublishStage = 'preflight';
  let preflight: PublishPreflightResult | undefined;
  let mediaId: string | null = null;
  let imageStats: { replaced: number; failed: number } | undefined;
  let releasePublishLock: (() => Promise<void>) | null = null;

  try {
    const body = await parseBody(req);
    if (!body) {
      return fail('VALIDATION_ERROR', 'articleId 必须为正整数', 400);
    }

    articleId = body.articleId;
    requestMode = body.dryRun ? 'dry_run' : 'publish';

    const article = await getArticle(articleId);
    if (!article) {
      return fail('NOT_FOUND', '文章不存在', 404);
    }

    const [config, quality] = await Promise.all([
      loadWechatPublishPreflightConfig(),
      getArticleQualitySnapshot(article),
    ]);
    preflight = await runWechatPublishPreflight({
      article,
      config,
      quality,
      coverImageUrl: body.coverImageUrl,
    });

    if (!preflight.canPublish) {
      await recordPublishAttempt({
        articleId,
        mode: requestMode,
        status: 'failed',
        stage: 'preflight',
        startedAt,
        errorMessage: preflight.summary,
        metadata: preflightMetadata(preflight),
      });

      if (body.dryRun) {
        return ok({ dryRun: true, preflight });
      }
      return fail('VALIDATION_ERROR', preflight.summary, 400);
    }

    if (body.dryRun) {
      await recordPublishAttempt({
        articleId,
        mode: 'dry_run',
        status: 'success',
        stage: 'preflight',
        startedAt,
        metadata: preflightMetadata(preflight),
      });
      return ok({ dryRun: true, preflight });
    }

    currentStage = 'publish_lock';
    releasePublishLock = await tryAcquirePublishLock(articleId);
    if (!releasePublishLock) {
      await recordPublishAttempt({
        articleId,
        mode: 'publish',
        status: 'failed',
        stage: 'publish_lock',
        startedAt,
        errorMessage: PUBLISH_IN_PROGRESS_MESSAGE,
        metadata: preflightMetadata(preflight),
      });
      return fail('VALIDATION_ERROR', PUBLISH_IN_PROGRESS_MESSAGE, 409);
    }

    currentStage = 'wechat_publisher';
    const publisher = await createWechatPublisher();
    const content = article.content ?? '';

    let finalCoverUrl = resolveWechatPublishCoverImageUrl(article, body.coverImageUrl);
    if (!finalCoverUrl) {
      currentStage = 'cover_generation';
      const keywords = extractH3Titles(content).slice(0, 3);
      finalCoverUrl = await generateCoverDataUrl(buildDailyCoverPrompt(article.title, keywords));
    }

    currentStage = 'format';
    const html = contentNeedsWechatFormatter(content)
      ? await markdownToWechatHtml(content)
      : content;

    currentStage = 'wechat_draft';
    const result = await publisher.publish({
      title: article.title,
      content: html,
      coverImageUrl: finalCoverUrl,
      sourceUrl: '',
    });

    imageStats = result.imageStats;
    if (!result.success) {
      await recordPublishAttempt({
        articleId,
        mode: requestMode,
        status: 'failed',
        stage: 'wechat_draft',
        startedAt,
        errorMessage: result.error ?? '发布失败',
        metadata: {
          ...preflightMetadata(preflight),
          imageStats: result.imageStats ?? null,
        },
      });
      return fail('INTERNAL_ERROR', result.error ?? '发布失败', 500);
    }

    mediaId = result.mediaId ?? null;
    currentStage = 'article_update';
    await updateArticle(articleId, {
      status: 'published',
      publish_status: 'draft',
      wechat_media_id: mediaId,
      wechat_draft_url: 'https://mp.weixin.qq.com',
      published_at: new Date().toISOString(),
    });

    await recordPublishAttempt({
      articleId,
      mode: 'publish',
      status: 'success',
      stage: 'wechat_draft',
      startedAt,
      mediaId,
      metadata: {
        ...preflightMetadata(preflight),
        imageStats: result.imageStats ?? null,
      },
    });

    return ok({
      mediaId: mediaId!,
      imageStats: result.imageStats!,
      preflight,
    });
  } catch (err) {
    console.error('发布到微信失败:', err);
    const msg = err instanceof Error ? err.message : '发布失败';
    if (typeof articleId === 'number') {
      await recordPublishAttempt({
        articleId,
        mode: requestMode,
        status: 'failed',
        stage: currentStage,
        startedAt,
        mediaId,
        errorMessage: msg,
        metadata: {
          ...(preflight ? preflightMetadata(preflight) : {}),
          imageStats: imageStats ?? null,
        },
      });
    }
    return fail('INTERNAL_ERROR', msg, 500);
  } finally {
    if (releasePublishLock) {
      await releasePublishLock();
    }
  }
}
