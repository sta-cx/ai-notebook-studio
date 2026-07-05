import { query } from './client';
import type {
  DailyReportRunProgressStep,
  DailyReportRunRow,
  DailyReportRunStatus,
} from './types';

const SELECT_COLUMNS = `
  id,
  source_date,
  status,
  current_step,
  message,
  progress_current,
  progress_total,
  article_id,
  error_code,
  error_message,
  COALESCE(metadata, '{}'::jsonb) AS metadata,
  started_at,
  finished_at,
  updated_at
`;

export interface CreateDailyReportRunInput {
  sourceDate: string;
  message?: string;
}

export interface RunProgressPatch {
  step: DailyReportRunProgressStep;
  message: string;
  current?: number;
  total?: number;
}

export interface CompleteDailyReportRunInput {
  articleId: number | null;
  metadata: Record<string, unknown>;
  message: string;
}

export interface FailDailyReportRunInput {
  errorCode: string;
  errorMessage: string;
  message: string;
}

export async function createDailyReportRun(
  input: CreateDailyReportRunInput,
): Promise<DailyReportRunRow> {
  await failStaleDailyReportRuns(input.sourceDate);

  const rows = await query<DailyReportRunRow>(
    `INSERT INTO daily_report_run (source_date, status, current_step, message)
     VALUES ($1, 'running', 'collecting', $2)
     RETURNING ${SELECT_COLUMNS}`,
    [input.sourceDate, input.message ?? null],
  );
  return rows[0];
}

export async function updateDailyReportRunProgress(
  id: number,
  patch: RunProgressPatch,
): Promise<DailyReportRunRow | null> {
  const rows = await query<DailyReportRunRow>(
    `UPDATE daily_report_run
     SET status = 'running',
         current_step = $2,
         message = $3,
         progress_current = $4,
         progress_total = $5,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'running'
     RETURNING ${SELECT_COLUMNS}`,
    [id, patch.step, patch.message, patch.current ?? null, patch.total ?? null],
  );
  return rows[0] ?? null;
}

export async function completeDailyReportRun(
  id: number,
  input: CompleteDailyReportRunInput,
): Promise<DailyReportRunRow | null> {
  const rows = await query<DailyReportRunRow>(
    `UPDATE daily_report_run
     SET status = 'completed',
         current_step = 'saving',
         message = $2,
         article_id = $3,
         error_code = NULL,
         error_message = NULL,
         metadata = $4,
         finished_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'running'
     RETURNING ${SELECT_COLUMNS}`,
    [id, input.message, input.articleId, JSON.stringify(input.metadata)],
  );
  return rows[0] ?? null;
}

export async function failDailyReportRun(
  id: number,
  input: FailDailyReportRunInput,
): Promise<DailyReportRunRow | null> {
  const rows = await query<DailyReportRunRow>(
    `UPDATE daily_report_run
     SET status = 'failed',
         message = $2,
         error_code = $3,
         error_message = $4,
         finished_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'running'
     RETURNING ${SELECT_COLUMNS}`,
    [id, input.message, input.errorCode, input.errorMessage],
  );
  return rows[0] ?? null;
}

export async function getLatestDailyReportRun(
  sourceDate: string,
): Promise<DailyReportRunRow | null> {
  await failStaleDailyReportRuns(sourceDate);

  const rows = await query<DailyReportRunRow>(
    `SELECT ${SELECT_COLUMNS}
     FROM daily_report_run
     WHERE source_date = $1
     ORDER BY started_at DESC, id DESC
     LIMIT 1`,
    [sourceDate],
  );
  return rows[0] ?? null;
}

export async function failStaleDailyReportRuns(
  sourceDate: string,
  staleAfterMinutes = 120,
): Promise<DailyReportRunRow[]> {
  return query<DailyReportRunRow>(
    `UPDATE daily_report_run
     SET status = 'failed',
         message = '生成失败：运行超时，请重新生成',
         error_code = 'STALE_RUN',
         error_message = '运行超时，可能已中断',
         finished_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE source_date = $1
       AND status = 'running'
       AND updated_at < CURRENT_TIMESTAMP - ($2::int * INTERVAL '1 minute')
     RETURNING ${SELECT_COLUMNS}`,
    [sourceDate, staleAfterMinutes],
  );
}

export function isTerminalDailyReportRunStatus(status: DailyReportRunStatus): boolean {
  return status === 'completed' || status === 'failed';
}
