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
}

/** 插入一篇文章，返回完整行。 */
export async function insertArticle(a: NewArticle): Promise<ArticleRow> {
  const rows = await query<ArticleRow>(
    `INSERT INTO article
       (topic_id, column_id, title, summary, content, keywords, cover_suggestion, tags, type, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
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
    `SELECT * FROM article ${whereSql}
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
  const rows = await query<ArticleRow>(`SELECT * FROM article WHERE id = $1`, [id]);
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
  if (!set.length) return getArticle(id);

  set.push('updated_at = CURRENT_TIMESTAMP');
  p.push(id);
  const rows = await query<ArticleRow>(
    `UPDATE article SET ${set.join(', ')} WHERE id = $${p.length} RETURNING *`,
    p,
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
}): Promise<number> {
  const { title, content, metadata, columnId = null } = params;

  const result = await query<{ id: number }>(
    `INSERT INTO article (title, content, article_type, metadata, column_id, status, created_at, updated_at)
     VALUES ($1, $2, 'daily-report', $3, $4, 'draft', NOW(), NOW())
     RETURNING id`,
    [title, content, JSON.stringify(metadata), columnId]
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
