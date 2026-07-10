import type { NextRequest } from 'next/server';
import { ok, handleRoute } from '@/lib/api/respond';
import { listArticles } from '@/lib/db/articles';
import { parseBoolean, parsePageSize, parsePositiveInteger } from '@/lib/api/query';

export function GET(req: NextRequest) {
  return handleRoute(async () => {
    const sp = req.nextUrl.searchParams;
    const page = parsePositiveInteger(sp.get('page'), 'page', 1) ?? 1;
    const pageSize = parsePageSize(sp.get('pageSize'));
    const { items, total } = await listArticles({
      q: sp.get('q') ?? undefined,
      tag: sp.get('tag') ?? undefined,
      columnId: parsePositiveInteger(sp.get('columnId'), 'columnId'),
      status: sp.get('status') ?? undefined,
      isFavorite: parseBoolean(sp.get('isFavorite'), 'isFavorite'),
      page,
      pageSize,
    });
    return ok({ items, total, page, pageSize });
  });
}
