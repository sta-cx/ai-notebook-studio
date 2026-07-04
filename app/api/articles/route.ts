import type { NextRequest } from 'next/server';
import { ok, handleRoute } from '@/lib/api/respond';
import { listArticles } from '@/lib/db/articles';

export function GET(req: NextRequest) {
  return handleRoute(async () => {
    const sp = req.nextUrl.searchParams;
    const columnId = sp.get('columnId');
    const isFav = sp.get('isFavorite');
    const page = Number(sp.get('page') ?? '1');
    const pageSize = Number(sp.get('pageSize') ?? '20');
    const { items, total } = await listArticles({
      q: sp.get('q') ?? undefined,
      tag: sp.get('tag') ?? undefined,
      columnId: columnId != null ? Number(columnId) : undefined,
      status: sp.get('status') ?? undefined,
      isFavorite: isFav == null ? undefined : isFav === 'true',
      page,
      pageSize,
    });
    return ok({ items, total, page, pageSize });
  });
}
