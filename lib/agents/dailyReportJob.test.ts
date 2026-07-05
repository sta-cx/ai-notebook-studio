import { describe, it, expect, vi } from 'vitest';
import { AiProviderError } from '../ai';
import { runDailyReportJob } from './dailyReportJob';
import type { DailyReportResult, DailyReportProgress } from './dailyReport';
import type { DailyReportRunRow } from '../db/types';

function runRow(id: number): DailyReportRunRow {
  return {
    id,
    source_date: '2099-01-02',
    status: 'running',
    current_step: 'collecting',
    message: '准备生成 2099-01-02 的 AI 日报',
    progress_current: null,
    progress_total: null,
    article_id: null,
    error_code: null,
    error_message: null,
    metadata: {},
    started_at: '2099-01-03T00:00:00.000Z',
    finished_at: null,
    updated_at: '2099-01-03T00:00:00.000Z',
  };
}

describe('runDailyReportJob', () => {
  it('persists progress, saves the article, completes the run, and emits events', async () => {
    const events: string[] = [];
    const progress: DailyReportProgress = {
      step: 'researching',
      message: '正在深度验证 2 条候选资讯',
      current: 1,
      total: 2,
    };
    const result: DailyReportResult = {
      title: 'AI 快讯｜2099.01.02',
      content: '# AI 快讯｜2099.01.02',
      metadata: {
        sourceDate: '2099-01-02',
        newsCount: 2,
        sources: ['aihot'],
      },
    };

    const createRun = vi.fn().mockResolvedValue(runRow(42));
    const updateRunProgress = vi.fn().mockResolvedValue(runRow(42));
    const completeRun = vi.fn().mockResolvedValue({ ...runRow(42), status: 'completed' });
    const failRun = vi.fn();
    const saveDailyReport = vi.fn().mockResolvedValue(88);
    const generate = vi.fn(async (_date: string, onProgress: (p: DailyReportProgress) => void) => {
      onProgress(progress);
      return result;
    });

    const complete = await runDailyReportJob('2099-01-02', {
      createRun,
      updateRunProgress,
      completeRun,
      failRun,
      generate,
      saveDailyReport,
      onEvent: (event) => events.push(event.event),
    });

    expect(complete).toEqual({
      runId: 42,
      articleId: 88,
      title: 'AI 快讯｜2099.01.02',
      metadata: {
        sourceDate: '2099-01-02',
        newsCount: 2,
        sources: ['aihot'],
      },
    });
    expect(createRun).toHaveBeenCalledWith({
      sourceDate: '2099-01-02',
      message: '准备生成 2099-01-02 的 AI 日报',
    });
    expect(updateRunProgress).toHaveBeenCalledWith(42, progress);
    expect(saveDailyReport).toHaveBeenCalledWith(result);
    expect(completeRun).toHaveBeenCalledWith(42, {
      articleId: 88,
      metadata: result.metadata,
      message: '日报草稿已保存',
    });
    expect(failRun).not.toHaveBeenCalled();
    expect(events).toEqual(['progress', 'progress', 'progress', 'complete']);
  });

  it('marks the run failed and emits AI_PROVIDER_ERROR when the provider fails', async () => {
    const events: Array<{ event: string; message?: string; code?: string }> = [];
    const createRun = vi.fn().mockResolvedValue(runRow(43));
    const updateRunProgress = vi.fn().mockResolvedValue(runRow(43));
    const completeRun = vi.fn();
    const failRun = vi.fn().mockResolvedValue({ ...runRow(43), status: 'failed' });
    const saveDailyReport = vi.fn();
    const generate = vi.fn().mockRejectedValue(new AiProviderError('模型不可用'));

    await expect(
      runDailyReportJob('2099-01-02', {
        createRun,
        updateRunProgress,
        completeRun,
        failRun,
        generate,
        saveDailyReport,
        onEvent: (event) => {
          if (event.event === 'fail') {
            events.push({
              event: event.event,
              code: event.data.code,
              message: event.data.message,
            });
          } else {
            events.push({ event: event.event });
          }
        },
      }),
    ).rejects.toThrow('模型不可用');

    expect(completeRun).not.toHaveBeenCalled();
    expect(saveDailyReport).not.toHaveBeenCalled();
    expect(failRun).toHaveBeenCalledWith(43, {
      errorCode: 'AI_PROVIDER_ERROR',
      errorMessage: '模型不可用',
      message: '生成失败：模型不可用',
    });
    expect(events.at(-1)).toEqual({
      event: 'fail',
      code: 'AI_PROVIDER_ERROR',
      message: '模型不可用',
    });
  });
});
