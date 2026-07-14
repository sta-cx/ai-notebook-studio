import { ApiError, handleRoute, ok } from '@/lib/api/respond';
import { getArticle } from '@/lib/db/articles';
import {
  loadWechatPublishPreflightConfig,
  runWechatPublishPreflight,
} from '@/lib/publish/preflight';
import { getArticleQualitySnapshot } from '@/lib/quality/reviewService';

function parseArticleId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError('VALIDATION_ERROR', '文章 ID 必须为正整数');
  }
  return id;
}

function readCoverImageUrl(req: Request): string | undefined {
  const value = new URL(req.url).searchParams.get('coverImageUrl')?.trim();
  return value ? value : undefined;
}

export function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const articleId = parseArticleId(rawId);
    const article = await getArticle(articleId);
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');

    const [config, quality] = await Promise.all([
      loadWechatPublishPreflightConfig(),
      getArticleQualitySnapshot(article),
    ]);
    const result = await runWechatPublishPreflight({
      article,
      config,
      quality,
      coverImageUrl: readCoverImageUrl(req),
    });

    return ok(result);
  });
}
