import { z } from 'zod';
import { ApiError, handleRoute, ok } from '@/lib/api/respond';
import { parseEntityId } from '@/lib/api/query';
import { getArticle, updateArticleContentIfUnchanged } from '@/lib/db/articles';
import {
  repairDailyReportStructure,
  resolveDailyReportDateLabel,
} from '@/lib/publish/dailyReportRepair';

function isDailyReport(article: {
  title: string;
  content: string | null;
  type: string | null;
  article_type?: string | null;
}): boolean {
  const normalizedType = `${article.article_type ?? ''}`.toLowerCase().replace(/[-_\s]/g, '');
  return (
    article.type === '日报' ||
    normalizedType === 'dailyreport' ||
    normalizedType === 'daily' ||
    article.title.includes('AI 快讯') ||
    /^#\s+AI\s*快讯\s*[｜|]/m.test(article.content ?? '') ||
    /:::intro\b|:::end\b/.test(article.content ?? '')
  );
}

const Body = z.object({ expectedVersion: z.string().regex(/^\d+$/) });

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRoute(async () => {
    const { id: rawId } = await params;
    const id = parseEntityId(rawId);
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      throw new ApiError('VALIDATION_ERROR', 'expectedVersion 必填');
    }
    const article = await getArticle(id);
    if (!article) throw new ApiError('NOT_FOUND', '文章不存在');
    if (!article.version || article.version !== parsed.data.expectedVersion) {
      throw new ApiError('CONFLICT', '文章已在其他页面更新，请刷新页面后重试');
    }
    if (!isDailyReport(article)) {
      throw new ApiError('VALIDATION_ERROR', '只有 AI 日报支持结构自动修复');
    }
    if (!article.content?.trim()) {
      throw new ApiError('VALIDATION_ERROR', '正文为空，无法在不编造内容的情况下自动修复');
    }

    const metadataDate =
      typeof article.metadata?.sourceDate === 'string' ? article.metadata.sourceDate : undefined;
    const dateLabel = resolveDailyReportDateLabel(
      metadataDate,
      article.title,
      article.content?.split('\n').find((line) => line.trim()),
      article.created_at,
    );
    const repair = repairDailyReportStructure(article.content ?? '', dateLabel);
    const title = `AI 快讯｜${repair.dateLabel}`;

    if (!repair.changed && article.title === title) {
      return ok({ article, changed: false, fixed: [] });
    }

    const updated = await updateArticleContentIfUnchanged(id, parsed.data.expectedVersion, {
      title,
      content: repair.content,
    });
    if (!updated) {
      throw new ApiError('CONFLICT', '文章已在其他页面更新，请刷新页面后重试');
    }

    return ok({
      article: updated,
      changed: true,
      fixed: repair.fixed,
    });
  });
}
