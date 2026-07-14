import type { NextRequest } from 'next/server';
import { ApiError, ok, handleRoute } from '@/lib/api/respond';
import { listTopics } from '@/lib/db/topics';
import { parseFiniteNumber, parsePageSize, parsePositiveInteger } from '@/lib/api/query';

export function GET(req: NextRequest) {
  return handleRoute(async () => {
    const sp = req.nextUrl.searchParams;
    const page = parsePositiveInteger(sp.get('page'), 'page', 1) ?? 1;
    const pageSize = parsePageSize(sp.get('pageSize'));
    if (!Number.isSafeInteger((page - 1) * pageSize)) {
      throw new ApiError('VALIDATION_ERROR', 'Invalid query parameter: page');
    }
    const { items, total } = await listTopics({
      status: sp.get('status') ?? undefined,
      source: sp.get('source') ?? undefined,
      minScore: parseFiniteNumber(sp.get('minScore'), 'minScore'),
      page,
      pageSize,
    });
    return ok({ items, total, page, pageSize });
  });
}
