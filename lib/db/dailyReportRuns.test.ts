import { describe, it, expect } from 'vitest';
import { query } from './client';
import {
  completeDailyReportRun,
  createDailyReportRun,
  failDailyReportRun,
  getLatestDailyReportRun,
  updateDailyReportRunProgress,
} from './dailyReportRuns';

const hasDb = process.env.RUN_INTEGRATION_TESTS === '1' && !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)('db/dailyReportRuns (integration)', () => {
  it('creates, updates, completes, fails, and finds latest run', async () => {
    const sourceDate = '2099-01-02';
    await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    try {
      const first = await createDailyReportRun({
        sourceDate,
        message: '准备生成 2099-01-02 的 AI 日报',
      });
      const second = await createDailyReportRun({
        sourceDate,
        message: '准备重试 2099-01-02 的 AI 日报',
      });

      expect(first.status).toBe('running');
      expect(first.source_date).toBe(sourceDate);
      expect(first.message).toBe('准备生成 2099-01-02 的 AI 日报');

      const progressed = await updateDailyReportRunProgress(second.id, {
        step: 'researching',
        message: '正在深度验证 8 条候选资讯',
        current: 2,
        total: 8,
      });
      expect(progressed?.status).toBe('running');
      expect(progressed?.current_step).toBe('researching');
      expect(progressed?.progress_current).toBe(2);
      expect(progressed?.progress_total).toBe(8);

      const completed = await completeDailyReportRun(second.id, {
        articleId: null,
        metadata: { sourceDate, newsCount: 6, sources: ['aihot'] },
        message: '日报草稿已保存',
      });
      expect(completed?.status).toBe('completed');
      expect(completed?.finished_at).toBeTruthy();
      expect(completed?.metadata).toEqual({
        sourceDate,
        newsCount: 6,
        sources: ['aihot'],
      });

      const failed = await failDailyReportRun(first.id, {
        errorCode: 'AI_PROVIDER_ERROR',
        errorMessage: '模型不可用',
        message: '生成失败：模型不可用',
      });
      expect(failed?.status).toBe('failed');
      expect(failed?.error_code).toBe('AI_PROVIDER_ERROR');
      expect(failed?.error_message).toBe('模型不可用');

      const latest = await getLatestDailyReportRun(sourceDate);
      expect(latest?.id).toBe(second.id);
      expect(latest?.status).toBe('completed');
    } finally {
      await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    }
  });

  it('does not move a completed run back to running after late progress', async () => {
    const sourceDate = '2099-01-03';
    await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    try {
      const run = await createDailyReportRun({
        sourceDate,
        message: '准备生成 2099-01-03 的 AI 日报',
      });
      const completed = await completeDailyReportRun(run.id, {
        articleId: null,
        metadata: { sourceDate },
        message: '日报草稿已保存',
      });

      expect(completed?.status).toBe('completed');

      const lateProgress = await updateDailyReportRunProgress(run.id, {
        step: 'writing',
        message: '迟到的写作进度',
        current: 3,
        total: 8,
      });
      expect(lateProgress).toBeNull();

      const latest = await getLatestDailyReportRun(sourceDate);
      expect(latest?.status).toBe('completed');
      expect(latest?.current_step).toBe('saving');
      expect(latest?.message).toBe('日报草稿已保存');
      expect(latest?.finished_at).toBeTruthy();
    } finally {
      await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    }
  });

  it('does not move a failed run back to running after late progress', async () => {
    const sourceDate = '2099-01-04';
    await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    try {
      const run = await createDailyReportRun({
        sourceDate,
        message: '准备生成 2099-01-04 的 AI 日报',
      });
      const failed = await failDailyReportRun(run.id, {
        errorCode: 'AI_PROVIDER_ERROR',
        errorMessage: '模型不可用',
        message: '生成失败：模型不可用',
      });

      expect(failed?.status).toBe('failed');

      const lateProgress = await updateDailyReportRunProgress(run.id, {
        step: 'writing',
        message: '迟到的写作进度',
        current: 3,
        total: 8,
      });
      expect(lateProgress).toBeNull();

      const latest = await getLatestDailyReportRun(sourceDate);
      expect(latest?.status).toBe('failed');
      expect(latest?.message).toBe('生成失败：模型不可用');
      expect(latest?.error_code).toBe('AI_PROVIDER_ERROR');
      expect(latest?.finished_at).toBeTruthy();
    } finally {
      await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    }
  });

  it('rejects invalid status, step, and negative progress values', async () => {
    const sourceDate = '2099-01-05';
    await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    try {
      await expect(
        query(
          `INSERT INTO daily_report_run (source_date, status)
           VALUES ($1, 'paused')`,
          [sourceDate],
        ),
      ).rejects.toThrow(/daily_report_run_status_check|check constraint/i);

      await expect(
        query(
          `INSERT INTO daily_report_run (source_date, current_step)
           VALUES ($1, 'publishing')`,
          [sourceDate],
        ),
      ).rejects.toThrow(/daily_report_run_current_step_check|check constraint/i);

      await expect(
        query(
          `INSERT INTO daily_report_run (source_date, progress_current, progress_total)
           VALUES ($1, -1, -2)`,
          [sourceDate],
        ),
      ).rejects.toThrow(/daily_report_run_progress_current_check|check constraint/i);
    } finally {
      await query('DELETE FROM daily_report_run WHERE source_date = $1', [sourceDate]);
    }
  });
});
