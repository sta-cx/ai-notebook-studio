import { query } from './client';
import type { ArticleRow } from './types';

export interface NewArticle {
  topic_id?: number | null;
  column_id?: number | null;
  title: string;
  summary?: string | null;
  content?: string | null;
  keywords?: string | null;
  cover_suggestion?: string | null;
  tags?: string[] | null;
  type?: string | null;
  status?: 'draft' | 'published' | 'archived';
}

export interface ArticleFilters {
  q?: string;
  tag?: string;
  columnId?: number;
  status?: string;
  isFavorite?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ArticlePatch {
  title?: string;
  summary?: string | null;
  content?: string | null;
  keywords?: string | null;
  cover_suggestion?: string | null;
  tags?: string[] | null;
  type?: string | null;
  status?: 'draft' | 'published' | 'archived';
  is_favorite?: boolean;
  publish_status?: 'unpublished' | 'draft' | 'published' | null;
  wechat_media_id?: string | null;
  wechat_draft_url?: string | null;
  published_at?: string | null;
  metadata?: Record<string, unknown> | null;
}

/** 插入一篇文章，返回完整行。 */
export async function insertArticle(a: NewArticle): Promise<ArticleRow> {
  const rows = await query<ArticleRow>(
    `INSERT INTO article
       (topic_id, column_id, title, summary, content, keywords, cover_suggestion, tags, type, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *, xmin::text AS version`,
    [
      a.topic_id ?? null,
      a.column_id ?? null,
      a.title,
      a.summary ?? null,
      a.content ?? null,
      a.keywords ?? null,
      a.cover_suggestion ?? null,
      a.tags ?? null,
      a.type ?? null,
      a.status ?? 'draft',
    ],
  );
  return rows[0];
}

/** 内容库查询：全文(title/content ILIKE) + tag + 栏目 + 状态 + 收藏 + 分页。 */
export async function listArticles(
  f: ArticleFilters = {},
): Promise<{ items: ArticleRow[]; total: number }> {
  const page = f.page ?? 1;
  const pageSize = f.pageSize ?? 20;
  const where: string[] = [];
  const p: unknown[] = [];
  if (f.q) {
    p.push(`%${f.q}%`);
    where.push(`(title ILIKE $${p.length} OR content ILIKE $${p.length})`);
  }
  if (f.tag) {
    p.push(f.tag);
    where.push(`$${p.length} = ANY(tags)`);
  }
  if (typeof f.columnId === 'number') {
    p.push(f.columnId);
    where.push(`column_id = $${p.length}`);
  }
  if (f.status) {
    p.push(f.status);
    where.push(`status = $${p.length}`);
  }
  if (typeof f.isFavorite === 'boolean') {
    p.push(f.isFavorite);
    where.push(`is_favorite = $${p.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const items = await query<ArticleRow>(
    `SELECT
       id, topic_id, column_id, title, summary,
       LEFT(content, 500) AS content,
       keywords, NULL::text AS cover_suggestion, tags, type, status, is_favorite,
       article_type, metadata, publish_status, wechat_media_id, wechat_draft_url,
       published_at, created_at, updated_at, xmin::text AS version
     FROM article ${whereSql}
     ORDER BY updated_at DESC, id DESC
     LIMIT $${p.length + 1} OFFSET $${p.length + 2}`,
    [...p, pageSize, (page - 1) * pageSize],
  );
  const countRows = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM article ${whereSql}`,
    p,
  );
  return { items, total: countRows[0]?.count ?? 0 };
}

export async function getArticle(id: number): Promise<ArticleRow | null> {
  const rows = await query<ArticleRow>(
    `SELECT *, xmin::text AS version FROM article WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function updateArticle(id: number, patch: ArticlePatch): Promise<ArticleRow | null> {
  const set: string[] = [];
  const p: unknown[] = [];
  const add = (col: string, val: unknown) => {
    p.push(val);
    set.push(`${col} = $${p.length}`);
  };
  if (patch.title !== undefined) add('title', patch.title);
  if (patch.summary !== undefined) add('summary', patch.summary);
  if (patch.content !== undefined) add('content', patch.content);
  if (patch.keywords !== undefined) add('keywords', patch.keywords);
  if (patch.cover_suggestion !== undefined) add('cover_suggestion', patch.cover_suggestion);
  if (patch.tags !== undefined) add('tags', patch.tags);
  if (patch.type !== undefined) add('type', patch.type);
  if (patch.status !== undefined) add('status', patch.status);
  if (patch.is_favorite !== undefined) add('is_favorite', patch.is_favorite);
  if (patch.publish_status !== undefined) add('publish_status', patch.publish_status);
  if (patch.wechat_media_id !== undefined) add('wechat_media_id', patch.wechat_media_id);
  if (patch.wechat_draft_url !== undefined) add('wechat_draft_url', patch.wechat_draft_url);
  if (patch.published_at !== undefined) add('published_at', patch.published_at);
  if (patch.metadata !== undefined) add('metadata', patch.metadata ? JSON.stringify(patch.metadata) : null);
  if (!set.length) return getArticle(id);

  set.push('updated_at = CURRENT_TIMESTAMP');
  p.push(id);
  const rows = await query<ArticleRow>(
    `UPDATE article
     SET ${set.join(', ')}
     WHERE id = $${p.length}
     RETURNING *, xmin::text AS version`,
    p,
  );
  return rows[0] ?? null;
}

/** 仅在文章未被其他页面更新时保存自动修复结果，避免静默覆盖并发编辑。 */
export async function updateArticleContentIfUnchanged(
  id: number,
  expectedVersion: string,
  patch: { title: string; content: string },
): Promise<ArticleRow | null> {
  const rows = await query<ArticleRow>(
    `UPDATE article
     SET title = $1, content = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $3 AND xmin = $4::xid
     RETURNING *, xmin::text AS version`,
    [patch.title, patch.content, id, expectedVersion],
  );
  return rows[0] ?? null;
}

/** 生图耗时较长，写回前检查文章版本，避免覆盖期间发生的编辑。 */
export async function updateArticleCoverIfUnchanged(
  id: number,
  expectedVersion: string,
  coverSuggestion: string,
): Promise<ArticleRow | null> {
  const rows = await query<ArticleRow>(
    `UPDATE article
     SET cover_suggestion = $1, updated_at = CURRENT_TIMESTAMP
     WHERE id = $2 AND xmin = $3::xid
     RETURNING *, xmin::text AS version`,
    [coverSuggestion, id, expectedVersion],
  );
  return rows[0] ?? null;
}

export async function deleteArticle(id: number): Promise<void> {
  await query(`DELETE FROM article WHERE id = $1`, [id]);
}

/**
 * 创建日报文章
 * @param params 日报参数
 * @returns 新文章的 ID
 */
export async function createDailyReport(params: {
  title: string;
  content: string;
  metadata: Record<string, unknown>;
  columnId?: number | null;
  coverSuggestion?: string | null;
}): Promise<number> {
  const { title, content, metadata, columnId = null, coverSuggestion = null } = params;

  const result = await query<{ id: number }>(
    `INSERT INTO article (title, content, article_type, metadata, column_id, cover_suggestion, status, created_at, updated_at)
     VALUES ($1, $2, 'daily-report', $3, $4, $5, 'draft', NOW(), NOW())
     RETURNING id`,
    [title, content, JSON.stringify(metadata), columnId, coverSuggestion]
  );

  return result[0].id;
}

/** 查最近 N 篇日报文章的 content（用于跨期去重）。 */
export async function listRecentDailyReportContents(limit = 3): Promise<string[]> {
  const rows = await query<{ content: string }>(
    `SELECT content FROM article
     WHERE article_type = 'daily-report'
       AND status IN ('published', 'draft')
       AND content IS NOT NULL
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit],
  );
  return rows.map((r) => r.content);
}
