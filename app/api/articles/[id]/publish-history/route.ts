import { ApiError, handleRoute, ok } from '@/lib/api/respond';
import { listPublishHistory } from '@/lib/db/publishHistory';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function parseArticleId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError('VALIDATION_ERROR', '文章 ID 必须为正整数');
  }
  return id;
}

function parseLimit(req: Request): number {
  const raw = new URL(req.url).searchParams.get('limit');
  if (raw === null || raw.trim() === '') return DEFAULT_LIMIT;

  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new ApiError('VALIDATION_ERROR', 'limit 必须为正整数');
  }
  return Math.min(limit, MAX_LIMIT);
}

export function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const articleId = parseArticleId(rawId);
    const history = await listPublishHistory(articleId, parseLimit(req));
    return ok({ items: history });
  });
}
