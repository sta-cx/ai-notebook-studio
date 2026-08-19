import { query } from './client';
import type {
  ArticleQualityFinding,
  ArticleQualityResolutionDecision,
  ArticleQualityResolutionRow,
  ArticleQualityReviewRow,
  ArticleQualityReviewVerdict,
  ArticleQualitySource,
} from './types';

const REVIEW_SELECT_COLUMNS = `
  id,
  article_id,
  content_hash,
  prompt_version,
  status,
  verdict,
  summary,
  findings,
  sources,
  model,
  error,
  created_at,
  finished_at,
  updated_at
`;

interface ArticleQualityReviewDbRow
  extends Omit<ArticleQualityReviewRow, 'findings' | 'sources'> {
  findings: unknown;
  sources: unknown;
}

function parseJsonArray<T>(value: unknown): T[] {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return [];
    }
  }
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

function mapReviewRow(row: ArticleQualityReviewDbRow): ArticleQualityReviewRow {
  return {
    ...row,
    findings: parseJsonArray<ArticleQualityFinding>(row.findings),
    sources: parseJsonArray<ArticleQualitySource>(row.sources),
  };
}

export interface CreateArticleQualityReviewInput {
  articleId: number;
  contentHash: string;
  promptVersion: string;
  model?: string | null;
}

export interface CompleteArticleQualityReviewInput {
  verdict: ArticleQualityReviewVerdict;
  summary: string;
  findings: ArticleQualityFinding[];
  sources: ArticleQualitySource[];
  model?: string | null;
}

export interface FailArticleQualityReviewInput {
  error: string;
  model?: string | null;
}

export interface AddArticleQualityResolutionInput {
  reviewId: number;
  findingId: string;
  decision: ArticleQualityResolutionDecision;
  note: string;
}

export async function createArticleQualityReview(
  input: CreateArticleQualityReviewInput,
): Promise<ArticleQualityReviewRow> {
  const rows = await query<ArticleQualityReviewDbRow>(
    `INSERT INTO article_quality_review (
       article_id,
       content_hash,
       prompt_version,
       status,
       model
     )
     VALUES ($1, $2, $3, 'running', $4)
     RETURNING ${REVIEW_SELECT_COLUMNS}`,
    [input.articleId, input.contentHash, input.promptVersion, input.model ?? null],
  );
  return mapReviewRow(rows[0]);
}

export async function completeArticleQualityReview(
  id: number,
  input: CompleteArticleQualityReviewInput,
): Promise<ArticleQualityReviewRow | null> {
  const rows = await query<ArticleQualityReviewDbRow>(
    `UPDATE article_quality_review
     SET status = 'completed',
         verdict = $2,
         summary = $3,
         findings = $4::jsonb,
         sources = $5::jsonb,
         model = COALESCE($6, model),
         error = NULL,
         finished_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'running'
     RETURNING ${REVIEW_SELECT_COLUMNS}`,
    [
      id,
      input.verdict,
      input.summary,
      JSON.stringify(input.findings),
      JSON.stringify(input.sources),
      input.model ?? null,
    ],
  );
  return rows[0] ? mapReviewRow(rows[0]) : null;
}

export async function failArticleQualityReview(
  id: number,
  input: FailArticleQualityReviewInput,
): Promise<ArticleQualityReviewRow | null> {
  const rows = await query<ArticleQualityReviewDbRow>(
    `UPDATE article_quality_review
     SET status = 'failed',
         verdict = NULL,
         error = $2,
         model = COALESCE($3, model),
         finished_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'running'
     RETURNING ${REVIEW_SELECT_COLUMNS}`,
    [id, input.error, input.model ?? null],
  );
  return rows[0] ? mapReviewRow(rows[0]) : null;
}

/**
 * 在 SQL 侧判断某条审校是否已超过给定毫秒数（以 created_at 计）。
 * 必须在 DB 端比较：created_at 是 TIMESTAMP（无时区），node-pg 会按 Node 进程本地时区解析，
 * 与 Date.now()（UTC）相减会引入时区偏移，导致刚启动的审校被误判为超时。
 */
export async function isArticleQualityReviewStale(
  reviewId: number,
  timeoutMs: number,
): Promise<boolean> {
  const rows = await query<{ stale: boolean }>(
    `SELECT (created_at < CURRENT_TIMESTAMP - ($2::bigint * INTERVAL '1 millisecond')) AS stale
     FROM article_quality_review
     WHERE id = $1`,
    [reviewId, Math.max(0, Math.floor(timeoutMs))],
  );
  return rows[0]?.stale === true;
}

export async function getLatestArticleQualityReview(
  articleId: number,
): Promise<ArticleQualityReviewRow | null> {
  const rows = await query<ArticleQualityReviewDbRow>(
    `SELECT ${REVIEW_SELECT_COLUMNS}
     FROM article_quality_review
     WHERE article_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [articleId],
  );
  return rows[0] ? mapReviewRow(rows[0]) : null;
}

export async function getLatestValidArticleQualityReview(
  articleId: number,
  contentHash: string,
  promptVersion: string,
): Promise<ArticleQualityReviewRow | null> {
  const rows = await query<ArticleQualityReviewDbRow>(
    `SELECT ${REVIEW_SELECT_COLUMNS}
     FROM article_quality_review
     WHERE article_id = $1
       AND content_hash = $2
       AND prompt_version = $3
       AND status = 'completed'
       AND verdict IS NOT NULL
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [articleId, contentHash, promptVersion],
  );
  return rows[0] ? mapReviewRow(rows[0]) : null;
}

export async function addArticleQualityResolution(
  input: AddArticleQualityResolutionInput,
): Promise<ArticleQualityResolutionRow> {
  const rows = await query<ArticleQualityResolutionRow>(
    `INSERT INTO article_quality_resolution (
       review_id,
       finding_id,
       decision,
       note
     )
     VALUES ($1, $2, $3, $4)
     RETURNING id, review_id, finding_id, decision, note, created_at`,
    [input.reviewId, input.findingId, input.decision, input.note],
  );
  return rows[0];
}

export async function listArticleQualityResolutions(
  reviewId: number,
): Promise<ArticleQualityResolutionRow[]> {
  return query<ArticleQualityResolutionRow>(
    `SELECT id, review_id, finding_id, decision, note, created_at
     FROM article_quality_resolution
     WHERE review_id = $1
     ORDER BY created_at, id`,
    [reviewId],
  );
}
