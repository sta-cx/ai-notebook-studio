import { query } from './client';
import type { TopicRow } from './types';
import { itemKey } from '@/lib/agents/dedupe';

export interface NewTopic {
  title: string;
  summary: string | null;
  raw_content: string | null;
  source: string | null;
  url: string | null;
  score: number;
  publish_time?: string | null;
  image_url?: string | null;
  recommended_columns?: { columnId: number; score: number }[] | null;
}

export interface TopicFilters {
  status?: string;
  source?: string;
  minScore?: number;
  page?: number;
  pageSize?: number;
}

export interface TopicSourceCount {
  source: string;
  count: number;
}

export async function listTopicSources(): Promise<TopicSourceCount[]> {
  return query<TopicSourceCount>(
    `SELECT source, count(*)::int AS count
     FROM topic
     WHERE source IS NOT NULL AND btrim(source) <> ''
     GROUP BY source
     ORDER BY count DESC, source ASC`,
  );
}

export async function listTopics(
  f: TopicFilters = {},
): Promise<{ items: TopicRow[]; total: number }> {
  const page = f.page ?? 1;
  const pageSize = f.pageSize ?? 20;
  const where: string[] = [];
  const whereParams: unknown[] = [];
  if (f.status) {
    whereParams.push(f.status);
    where.push(`status = $${whereParams.length}`);
  }
  if (f.source) {
    whereParams.push(f.source);
    where.push(`source = $${whereParams.length}`);
  }
  if (typeof f.minScore === 'number') {
    whereParams.push(f.minScore);
    where.push(`score >= $${whereParams.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const items = await query<TopicRow>(
    `SELECT * FROM topic ${whereSql}
     ORDER BY score DESC, publish_time DESC NULLS LAST, id DESC
     LIMIT $${whereParams.length + 1} OFFSET $${whereParams.length + 2}`,
    [...whereParams, pageSize, (page - 1) * pageSize],
  );
  const countRows = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM topic ${whereSql}`,
    whereParams,
  );
  return { items, total: countRows[0]?.count ?? 0 };
}

export async function getTopic(id: number): Promise<TopicRow | null> {
  const rows = await query<TopicRow>(`SELECT * FROM topic WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function listTopicsMissingImages(limit = 20): Promise<TopicRow[]> {
  return query<TopicRow>(
    `SELECT * FROM topic
     WHERE image_url IS NULL AND url IS NOT NULL AND url <> ''
     ORDER BY score DESC, publish_time DESC NULLS LAST
     LIMIT $1`,
    [limit],
  );
}

export async function insertTopic(t: NewTopic): Promise<TopicRow> {
  const rows = await query<TopicRow>(
    `INSERT INTO topic (title, summary, raw_content, source, url, image_url, score, publish_time, recommended_columns, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'new') RETURNING *`,
    [
      t.title,
      t.summary,
      t.raw_content,
      t.source,
      t.url,
      t.image_url ?? null,
      t.score,
      t.publish_time ?? null,
      t.recommended_columns ? JSON.stringify(t.recommended_columns) : null,
    ],
  );
  return rows[0];
}

export async function updateTopic(
  id: number,
  patch: {
    score?: number;
    status?: string;
    recommended_columns?: { columnId: number; score: number }[] | null;
    image_url?: string | null;
  },
): Promise<TopicRow | null> {
  const set: string[] = [];
  const params: unknown[] = [];
  if (typeof patch.score === 'number') {
    params.push(patch.score);
    set.push(`score = $${params.length}`);
  }
  if (patch.status) {
    params.push(patch.status);
    set.push(`status = $${params.length}`);
  }
  if (patch.recommended_columns !== undefined) {
    params.push(patch.recommended_columns ? JSON.stringify(patch.recommended_columns) : null);
    set.push(`recommended_columns = $${params.length}`);
  }
  if (patch.image_url !== undefined) {
    params.push(patch.image_url);
    set.push(`image_url = $${params.length}`);
  }
  if (!set.length) return getTopic(id);
  params.push(id);
  const rows = await query<TopicRow>(
    `UPDATE topic SET ${set.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params,
  );
  return rows[0] ?? null;
}

/** 近 30 天热点的去重键集合，供采集去重用（键算法与 dedupe.itemKey 一致）。 */
export async function existingTopicKeys(): Promise<Set<string>> {
  const rows = await query<{ url: string | null; title: string }>(
    `SELECT url, title FROM topic WHERE created_at > NOW() - INTERVAL '30 days'`,
  );
  return new Set(
    rows.map((r) => itemKey({ url: r.url ?? '', title: r.title, source: '', rawContent: '' })),
  );
}
