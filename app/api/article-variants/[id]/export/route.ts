import { handleRoute, ApiError } from '@/lib/api/respond';
import { getVariant } from '@/lib/db/articleVariants';
import { parseEntityId } from '@/lib/api/query';

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const v = await getVariant(parseEntityId(id));
    if (!v) throw new ApiError('NOT_FOUND', '改写版本不存在');
    const md = `# ${v.title}\n\n${v.content ?? ''}\n`;
    return new Response(md, {
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="variant-${v.id}.md"`,
      },
    });
  });
}
