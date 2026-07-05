import { AiProviderError } from '../ai';
import type { DailyReportProgress, DailyReportResult } from './dailyReport';
import type { DailyReportRunRow } from '../db/types';

export type DailyReportJobEvent =
  | { event: 'progress'; data: DailyReportProgress }
  | {
      event: 'complete';
      data: {
        runId: number;
        articleId: number;
        title: string;
        metadata: Record<string, unknown>;
      };
    }
  | { event: 'fail'; data: { code: string; message: string } };

export interface DailyReportJobComplete {
  runId: number;
  articleId: number;
  title: string;
  metadata: Record<string, unknown>;
}

export interface DailyReportJobDeps {
  createRun: (input: { sourceDate: string; message: string }) => Promise<DailyReportRunRow>;
  updateRunProgress: (id: number, progress: DailyReportProgress) => Promise<DailyReportRunRow | null>;
  completeRun: (
    id: number,
    input: { articleId: number; metadata: Record<string, unknown>; message: string },
  ) => Promise<DailyReportRunRow | null>;
  failRun: (
    id: number,
    input: { errorCode: string; errorMessage: string; message: string },
  ) => Promise<DailyReportRunRow | null>;
  generate: (
    sourceDate: string,
    onProgress: (progress: DailyReportProgress) => void,
  ) => Promise<DailyReportResult>;
  saveDailyReport: (result: DailyReportResult) => Promise<number>;
  onEvent?: (event: DailyReportJobEvent) => void;
}

export async function runDailyReportJob(
  sourceDate: string,
  deps: DailyReportJobDeps,
): Promise<DailyReportJobComplete> {
  const initialProgress: DailyReportProgress = {
    step: 'collecting',
    message: `准备生成 ${sourceDate} 的 AI 日报`,
  };

  let run: DailyReportRunRow | null = null;
  const progressWrites: Promise<unknown>[] = [];

  const emitProgress = (progress: DailyReportProgress) => {
    deps.onEvent?.({ event: 'progress', data: progress });
    if (run) {
      progressWrites.push(
        deps.updateRunProgress(run.id, progress).catch((error) => {
          console.warn('[dailyReportJob] progress persist failed', error);
        }),
      );
    }
  };

  try {
    run = await deps.createRun({
      sourceDate,
      message: initialProgress.message,
    });
    emitProgress(initialProgress);

    const result = await deps.generate(sourceDate, emitProgress);

    const savingProgress: DailyReportProgress = {
      step: 'saving',
      message: '正在保存日报草稿',
    };
    emitProgress(savingProgress);
    await Promise.allSettled(progressWrites);

    const articleId = await deps.saveDailyReport(result);
    await deps.completeRun(run.id, {
      articleId,
      metadata: result.metadata,
      message: '日报草稿已保存',
    });

    const complete: DailyReportJobComplete = {
      runId: run.id,
      articleId,
      title: result.title,
      metadata: result.metadata,
    };
    deps.onEvent?.({ event: 'complete', data: complete });
    return complete;
  } catch (error) {
    await Promise.allSettled(progressWrites);

    const code = error instanceof AiProviderError ? 'AI_PROVIDER_ERROR' : 'INTERNAL_ERROR';
    const message = error instanceof Error ? error.message : '生成失败';
    if (run) {
      await deps.failRun(run.id, {
        errorCode: code,
        errorMessage: message,
        message: `生成失败：${message}`,
      });
    }
    deps.onEvent?.({
      event: 'fail',
      data: { code, message },
    });
    throw error;
  }
}
