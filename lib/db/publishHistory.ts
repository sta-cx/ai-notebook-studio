import { query } from './client';
import type {
  PublishHistoryMode,
  PublishHistoryRow,
  PublishHistoryStatus,
  PublishPlatform,
} from './types';

export interface InsertPublishHistoryInput {
  article_id: number;
  platform: PublishPlatform;
  mode: PublishHistoryMode;
  status: PublishHistoryStatus;
  stage?: string | null;
  media_id?: string | null;
  error_message?: string | null;
  duration_ms?: number | null;
  metadata?: Record<string, unknown>;
}

interface PublishHistoryDbRow extends Omit<PublishHistoryRow, 'metadata'> {
  metadata: Record<string, unknown> | string | null;
}

function parseMetadata(value: PublishHistoryDbRow['metadata']): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value;
}

function mapRow(row: PublishHistoryDbRow): PublishHistoryRow {
  return {
    ...row,
    metadata: parseMetadata(row.metadata),
  };
}

export async function insertPublishHistory(input: InsertPublishHistoryInput): Promise<void> {
  await query(
    `INSERT INTO publish_history
       (article_id, platform, mode, status, stage, media_id, error_message, duration_ms, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      input.article_id,
      input.platform,
      input.mode,
      input.status,
      input.stage ?? null,
      input.media_id ?? null,
      input.error_message ?? null,
      input.duration_ms ?? null,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
}

export async function listPublishHistory(
  articleId: number,
  limit: number = 20,
): Promise<PublishHistoryRow[]> {
  const rows = await query<PublishHistoryDbRow>(
    `SELECT id, article_id, platform, mode, status, stage, media_id,
            error_message, duration_ms, metadata, created_at
       FROM publish_history
      WHERE article_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT $2`,
    [articleId, limit],
  );
  return rows.map(mapRow);
}
