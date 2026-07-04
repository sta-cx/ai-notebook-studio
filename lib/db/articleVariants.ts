import { query } from './client';
import type { ArticleVariantRow } from './types';

export interface NewArticleVariant {
  article_id: number;
  platform: string;
  title: string;
  summary?: string | null;
  content?: string | null;
}

export interface ArticleVariantPatch {
  title?: string;
  summary?: string | null;
  content?: string | null;
}

/** 列出某文章的全部改写版本（按 id DESC，最新在前）。 */
export async function listVariantsByArticle(articleId: number): Promise<ArticleVariantRow[]> {
  return query<ArticleVariantRow>(
    `SELECT * FROM article_variant WHERE article_id = $1 ORDER BY id DESC`,
    [articleId],
  );
}

export async function insertVariant(v: NewArticleVariant): Promise<ArticleVariantRow> {
  const rows = await query<ArticleVariantRow>(
    `INSERT INTO article_variant (article_id, platform, title, summary, content)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [v.article_id, v.platform, v.title, v.summary ?? null, v.content ?? null],
  );
  return rows[0];
}

export async function getVariant(id: number): Promise<ArticleVariantRow | null> {
  const rows = await query<ArticleVariantRow>(`SELECT * FROM article_variant WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function updateVariant(
  id: number,
  patch: ArticleVariantPatch,
): Promise<ArticleVariantRow | null> {
  const set: string[] = [];
  const p: unknown[] = [];
  const add = (col: string, val: unknown) => {
    p.push(val);
    set.push(`${col} = $${p.length}`);
  };
  if (patch.title !== undefined) add('title', patch.title);
  if (patch.summary !== undefined) add('summary', patch.summary);
  if (patch.content !== undefined) add('content', patch.content);
  if (!set.length) return getVariant(id);

  set.push('updated_at = CURRENT_TIMESTAMP');
  p.push(id);
  const rows = await query<ArticleVariantRow>(
    `UPDATE article_variant SET ${set.join(', ')} WHERE id = $${p.length} RETURNING *`,
    p,
  );
  return rows[0] ?? null;
}

export async function deleteVariant(id: number): Promise<void> {
  await query(`DELETE FROM article_variant WHERE id = $1`, [id]);
}
