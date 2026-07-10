import { handleRoute, ApiError } from '@/lib/api/respond';
import { getArticle } from '@/lib/db/articles';
import { parseEntityId } from '@/lib/api/query';

/** 导出文章正文为 Markdown（带 # 标题头）。format 参数保留，目前固定 md。 */
export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id } = await params;
    const a = await getArticle(parseEntityId(id));
    if (!a) throw new ApiError('NOT_FOUND', '文章不存在');
    const md = `# ${a.title}\n\n${a.content ?? ''}\n`;
    return new Response(md, {
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="article-${a.id}.md"`,
      },
    });
  });
}
