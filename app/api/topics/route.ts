import type { NextRequest } from 'next/server';
import { ok, handleRoute } from '@/lib/api/respond';
import { listTopics } from '@/lib/db/topics';

export function GET(req: NextRequest) {
  return handleRoute(async () => {
    const sp = req.nextUrl.searchParams;
    const minScore = sp.get('minScore');
    const { items, total } = await listTopics({
      status: sp.get('status') ?? undefined,
      source: sp.get('source') ?? undefined,
      minScore: minScore != null ? Number(minScore) : undefined,
      page: Number(sp.get('page') ?? '1'),
      pageSize: Number(sp.get('pageSize') ?? '20'),
    });
    return ok({ items, total, page: Number(sp.get('page') ?? '1'), pageSize: Number(sp.get('pageSize') ?? '20') });
  });
}
