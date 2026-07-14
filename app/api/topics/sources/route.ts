import { handleRoute, ok } from '@/lib/api/respond';
import { listTopicSources } from '@/lib/db/topics';

export function GET() {
  return handleRoute(async () => ok({ items: await listTopicSources() }));
}
