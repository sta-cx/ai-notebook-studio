import type { NextRequest } from 'next/server';
import { ok, handleRoute } from '@/lib/api/respond';
import { listTopics } from '@/lib/db/topics';
import { parseFiniteNumber, parsePageSize, parsePositiveInteger } from '@/lib/api/query';

export function GET(req: NextRequest) {
  return handleRoute(async () => {
    const sp = req.nextUrl.searchParams;
    const page = parsePositiveInteger(sp.get('page'), 'page', 1) ?? 1;
    const pageSize = parsePageSize(sp.get('pageSize'));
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
