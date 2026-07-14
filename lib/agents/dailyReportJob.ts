import { AiProviderError } from '../ai';
import type { DailyReportProgress, DailyReportResult } from './dailyReport';
import type { DailyReportRunRow } from '../db/types';
import { checkDailyReport } from '../publish/checklist';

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
  /** 草稿保存后的质量审校；失败不删除草稿，也不把日报任务改为失败。 */
  reviewArticle?: (articleId: number, result: DailyReportResult) => Promise<void>;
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
  let progressWriteChain: Promise<unknown> = Promise.resolve();

  const emitEvent = (event: DailyReportJobEvent) => {
    try {
      deps.onEvent?.(event);
    } catch (error) {
      console.warn('[dailyReportJob] event sink failed', error);
    }
  };

  const emitProgress = (progress: DailyReportProgress) => {
    emitEvent({ event: 'progress', data: progress });
    if (run) {
      const runId = run.id;
      progressWriteChain = progressWriteChain
        .then(() => deps.updateRunProgress(runId, progress))
        .catch((error) => {
          console.warn('[dailyReportJob] progress persist failed', error);
        });
    }
  };

  try {
    run = await deps.createRun({
      sourceDate,
      message: initialProgress.message,
    });
    emitProgress(initialProgress);

    const result = await deps.generate(sourceDate, emitProgress);
    const validation = checkDailyReport(result.content);
    if (!validation.passed) {
      throw new Error(`日报格式校验失败，草稿未保存：${validation.hardFailures.join('；')}`);
    }

    const savingProgress: DailyReportProgress = {
      step: 'saving',
      message: '正在保存日报草稿并准备 AI 封面',
    };
    emitProgress(savingProgress);
    await progressWriteChain;

    const articleId = await deps.saveDailyReport(result);
    if (deps.reviewArticle) {
      try {
        await deps.reviewArticle(articleId, result);
      } catch (error) {
        console.warn('[dailyReportJob] 自动事实审校失败，日报草稿已保留', error);
      }
    }
    const completedRun = await deps.completeRun(run.id, {
      articleId,
      metadata: result.metadata,
      message: '日报草稿已保存',
    });
    if (!completedRun) {
      throw new Error(`Daily report run ${run.id} could not be completed`);
    }

    const complete: DailyReportJobComplete = {
      runId: run.id,
      articleId,
      title: result.title,
      metadata: result.metadata,
    };
    emitEvent({ event: 'complete', data: complete });
    return complete;
  } catch (error) {
    await progressWriteChain;

    const code = error instanceof AiProviderError ? 'AI_PROVIDER_ERROR' : 'INTERNAL_ERROR';
    const message = error instanceof Error ? error.message : '生成失败';
    if (run) {
      try {
        await deps.failRun(run.id, {
          errorCode: code,
          errorMessage: message,
          message: `生成失败：${message}`,
        });
      } catch (failError) {
        console.warn('[dailyReportJob] fail persist failed', failError);
      }
    }
    emitEvent({
      event: 'fail',
      data: { code, message },
    });
    throw error;
  }
}
