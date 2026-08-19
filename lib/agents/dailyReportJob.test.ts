import { afterEach, describe, it, expect, vi } from 'vitest';
import { AiProviderError } from '../ai';
import { runDailyReportJob } from './dailyReportJob';
import type { DailyReportResult, DailyReportProgress } from './dailyReport';
import type { DailyReportRunRow } from '../db/types';

const VALID_CONTENT = [
  '# AI 快讯｜2099.01.02',
  ':::intro\n导读\n:::',
  '## 🔥 今日热点',
  '## 📊 行业风向',
  '## 🛠 工具速递',
  '## 📄 值得一读',
  ':::end[关注]',
].join('\n\n');

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushPromises() {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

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
  afterEach(() => {
    vi.restoreAllMocks();
  });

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
      content: VALID_CONTENT,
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

  it('does not save a draft when the final daily-report contract fails', async () => {
    const createRun = vi.fn().mockResolvedValue(runRow(48));
    const updateRunProgress = vi.fn().mockResolvedValue(runRow(48));
    const completeRun = vi.fn();
    const failRun = vi.fn().mockResolvedValue({ ...runRow(48), status: 'failed' });
    const saveDailyReport = vi.fn();
    const generate = vi.fn().mockResolvedValue({
      title: 'AI 快讯｜2099.01.02',
      content: '# AI 快讯｜2099.01.02\n\n缺少全部日报结构',
      metadata: { sourceDate: '2099-01-02', newsCount: 1, sources: ['aihot'] },
    });

    await expect(
      runDailyReportJob('2099-01-02', {
        createRun,
        updateRunProgress,
        completeRun,
        failRun,
        generate,
        saveDailyReport,
      }),
    ).rejects.toThrow('日报格式校验失败，草稿未保存');

    expect(saveDailyReport).not.toHaveBeenCalled();
    expect(completeRun).not.toHaveBeenCalled();
    expect(failRun).toHaveBeenCalledWith(
      48,
      expect.objectContaining({ errorMessage: expect.stringContaining('日报格式校验失败') }),
    );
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

  it('rethrows the original generation error when recording failure also fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const events: Array<{ event: string; message?: string; code?: string }> = [];
    const createRun = vi.fn().mockResolvedValue(runRow(44));
    const updateRunProgress = vi.fn().mockResolvedValue(runRow(44));
    const completeRun = vi.fn();
    const failRun = vi.fn().mockRejectedValue(new Error('failed to record run failure'));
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

    expect(failRun).toHaveBeenCalledWith(44, {
      errorCode: 'AI_PROVIDER_ERROR',
      errorMessage: '模型不可用',
      message: '生成失败：模型不可用',
    });
    expect(warn).toHaveBeenCalledWith('[dailyReportJob] fail persist failed', expect.any(Error));
    expect(events.at(-1)).toEqual({
      event: 'fail',
      code: 'AI_PROVIDER_ERROR',
      message: '模型不可用',
    });
  });

  it('fails the job instead of reporting success when the run cannot be completed after save', async () => {
    const events: Array<{ event: string; message?: string; code?: string }> = [];
    const result: DailyReportResult = {
      title: 'AI 快讯｜2099.01.02',
      content: VALID_CONTENT,
      metadata: {
        sourceDate: '2099-01-02',
        newsCount: 2,
        sources: ['aihot'],
      },
    };
    const createRun = vi.fn().mockResolvedValue(runRow(45));
    const updateRunProgress = vi.fn().mockResolvedValue(runRow(45));
    const completeRun = vi.fn().mockResolvedValue(null);
    const failRun = vi.fn().mockResolvedValue({ ...runRow(45), status: 'failed' });
    const saveDailyReport = vi.fn().mockResolvedValue(89);
    const generate = vi.fn().mockResolvedValue(result);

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
    ).rejects.toThrow('Daily report run 45 could not be completed');

    expect(saveDailyReport).toHaveBeenCalledWith(result);
    expect(events.map((event) => event.event)).not.toContain('complete');
    expect(failRun).toHaveBeenCalledWith(45, {
      errorCode: 'INTERNAL_ERROR',
      errorMessage: 'Daily report run 45 could not be completed',
      message: '生成失败：Daily report run 45 could not be completed',
    });
    expect(events.at(-1)).toEqual({
      event: 'fail',
      code: 'INTERNAL_ERROR',
      message: 'Daily report run 45 could not be completed',
    });
  });

  it('serializes progress persistence and continues after a progress write fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const firstProgressWrite = deferred<DailyReportRunRow | null>();
    const secondProgressWrite = deferred<DailyReportRunRow | null>();
    const thirdProgressWrite = deferred<DailyReportRunRow | null>();
    const generatedProgress = deferred<void>();
    const progress: DailyReportProgress = {
      step: 'researching',
      message: '正在深度验证 2 条候选资讯',
      current: 1,
      total: 2,
    };
    const result: DailyReportResult = {
      title: 'AI 快讯｜2099.01.02',
      content: VALID_CONTENT,
      metadata: {
        sourceDate: '2099-01-02',
        newsCount: 2,
        sources: ['aihot'],
      },
    };
    const createRun = vi.fn().mockResolvedValue(runRow(46));
    const updateRunProgress = vi
      .fn()
      .mockReturnValueOnce(firstProgressWrite.promise)
      .mockReturnValueOnce(secondProgressWrite.promise)
      .mockReturnValueOnce(thirdProgressWrite.promise);
    const completeRun = vi.fn().mockResolvedValue({ ...runRow(46), status: 'completed' });
    const failRun = vi.fn();
    const saveDailyReport = vi.fn().mockResolvedValue(90);
    const generate = vi.fn(async (_date: string, onProgress: (p: DailyReportProgress) => void) => {
      onProgress(progress);
      generatedProgress.resolve();
      return result;
    });

    const job = runDailyReportJob('2099-01-02', {
      createRun,
      updateRunProgress,
      completeRun,
      failRun,
      generate,
      saveDailyReport,
    });

    await generatedProgress.promise;
    expect(updateRunProgress).toHaveBeenCalledTimes(1);

    firstProgressWrite.resolve(runRow(46));
    await flushPromises();
    expect(updateRunProgress).toHaveBeenCalledTimes(2);

    secondProgressWrite.reject(new Error('transient progress failure'));
    await flushPromises();
    expect(updateRunProgress).toHaveBeenCalledTimes(3);

    thirdProgressWrite.resolve(runRow(46));
    await expect(job).resolves.toEqual({
      runId: 46,
      articleId: 90,
      title: 'AI 快讯｜2099.01.02',
      metadata: result.metadata,
    });
    expect(warn).toHaveBeenCalledWith('[dailyReportJob] progress persist failed', expect.any(Error));
    expect(failRun).not.toHaveBeenCalled();
  });

  it('does not fail the job when the event sink throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result: DailyReportResult = {
      title: 'AI 快讯｜2099.01.02',
      content: VALID_CONTENT,
      metadata: {
        sourceDate: '2099-01-02',
        newsCount: 2,
        sources: ['aihot'],
      },
    };
    const createRun = vi.fn().mockResolvedValue(runRow(47));
    const updateRunProgress = vi.fn().mockResolvedValue(runRow(47));
    const completeRun = vi.fn().mockResolvedValue({ ...runRow(47), status: 'completed' });
    const failRun = vi.fn();
    const saveDailyReport = vi.fn().mockResolvedValue(91);
    const generate = vi.fn().mockResolvedValue(result);
    const onEvent = vi.fn(() => {
      throw new Error('SSE stream closed');
    });

    await expect(
      runDailyReportJob('2099-01-02', {
        createRun,
        updateRunProgress,
        completeRun,
        failRun,
        generate,
        saveDailyReport,
        onEvent,
      }),
    ).resolves.toEqual({
      runId: 47,
      articleId: 91,
      title: 'AI 快讯｜2099.01.02',
      metadata: result.metadata,
    });

    expect(failRun).not.toHaveBeenCalled();
    expect(onEvent).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('[dailyReportJob] event sink failed', expect.any(Error));
  });

  it('拿不到锁时抛 DailyReportInProgressError 且不创建 run', async () => {
    const createRun = vi.fn();
    const acquireLock = vi.fn().mockResolvedValue(null); // 已有任务在跑
    const onEvent = vi.fn();

    await expect(
      runDailyReportJob('2099-01-02', {
        createRun,
        updateRunProgress: vi.fn(),
        completeRun: vi.fn(),
        failRun: vi.fn(),
        generate: vi.fn(),
        saveDailyReport: vi.fn(),
        acquireLock,
        onEvent,
      }),
    ).rejects.toMatchObject({ name: 'DailyReportInProgressError' });

    expect(acquireLock).toHaveBeenCalledWith('2099-01-02');
    expect(createRun).not.toHaveBeenCalled();
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'fail', data: expect.objectContaining({ code: 'CONFLICT' }) }),
    );
  });

  it('拿到锁则正常执行并在结束后释放锁', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const acquireLock = vi.fn().mockResolvedValue(release);
    const result: DailyReportResult = {
      title: 'AI 快讯｜2099.01.02',
      content: VALID_CONTENT,
      metadata: { sourceDate: '2099-01-02', newsCount: 1, sources: ['aihot'] },
    };

    await runDailyReportJob('2099-01-02', {
      createRun: vi.fn().mockResolvedValue(runRow(50)),
      updateRunProgress: vi.fn().mockResolvedValue(runRow(50)),
      completeRun: vi.fn().mockResolvedValue({ ...runRow(50), status: 'completed' }),
      failRun: vi.fn(),
      generate: vi.fn().mockResolvedValue(result),
      saveDailyReport: vi.fn().mockResolvedValue(88),
      acquireLock,
    });

    expect(acquireLock).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it('生成失败也释放锁', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const acquireLock = vi.fn().mockResolvedValue(release);

    await expect(
      runDailyReportJob('2099-01-02', {
        createRun: vi.fn().mockResolvedValue(runRow(51)),
        updateRunProgress: vi.fn().mockResolvedValue(runRow(51)),
        completeRun: vi.fn(),
        failRun: vi.fn().mockResolvedValue({ ...runRow(51), status: 'failed' }),
        generate: vi.fn().mockRejectedValue(new Error('boom')),
        saveDailyReport: vi.fn(),
        acquireLock,
      }),
    ).rejects.toThrow('boom');

    expect(release).toHaveBeenCalledOnce();
  });
});
