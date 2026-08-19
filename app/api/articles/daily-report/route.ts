import { NextRequest, NextResponse } from 'next/server';
import { DailyReportAgent } from '@/lib/agents/dailyReport';
import { isValidDailyReportDate, resolveDailyReportDate } from '@/lib/agents/dailyReportDate';
import { runDailyReportJob, DailyReportInProgressError } from '@/lib/agents/dailyReportJob';
import { getProvider, AiProviderError } from '@/lib/ai';
import { saveDailyReportWithImages } from '@/lib/articles/generatedImages';
import {
  completeDailyReportRun,
  createDailyReportRun,
  failDailyReportRun,
  tryAcquireDailyReportLock,
  updateDailyReportRunProgress,
} from '@/lib/db/dailyReportRuns';
import { runArticleQualityReview } from '@/lib/quality/reviewService';

type DailyReportRequestBody = { date?: string };

type ReadRequestBodyResult =
  | { ok: true; body: DailyReportRequestBody }
  | { ok: false; message: string };

async function readRequestBody(req: NextRequest): Promise<ReadRequestBodyResult> {
  const text = await req.text();
  if (text.trim() === '') return { ok: true, body: {} };

  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, body: parsed as DailyReportRequestBody };
    }
  } catch {
    return { ok: false, message: 'Malformed JSON body.' };
  }

  return { ok: false, message: 'JSON body must be an object.' };
}

export async function POST(req: NextRequest) {
  try {
    const requestBody = await readRequestBody(req);
    if (!requestBody.ok) {
      return NextResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: requestBody.message,
          },
        },
        { status: 400 },
      );
    }

    const { date } = requestBody.body;
    const targetDate = resolveDailyReportDate(date);

    if (!isValidDailyReportDate(targetDate)) {
      return NextResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: `Invalid date format: ${targetDate}. Expected YYYY-MM-DD.`,
          },
        },
        { status: 400 },
      );
    }

    const aiProvider = getProvider();
    const agent = new DailyReportAgent(aiProvider);
    const complete = await runDailyReportJob(targetDate, {
      createRun: createDailyReportRun,
      updateRunProgress: updateDailyReportRunProgress,
      completeRun: completeDailyReportRun,
      failRun: failDailyReportRun,
      generate: (sourceDate, onProgress) =>
        agent.generate(sourceDate, {
          onProgress,
        }),
      saveDailyReport: saveDailyReportWithImages,
      reviewArticle: async (articleId, result) => {
        await runArticleQualityReview(articleId, aiProvider, { evidence: result.evidence });
      },
      acquireLock: tryAcquireDailyReportLock,
    });

    return NextResponse.json(
      {
        data: complete,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error('生成 AI 日报失败:', error);
    const message = error instanceof Error ? error.message : '生成失败';

    if (error instanceof DailyReportInProgressError) {
      return NextResponse.json(
        { error: { code: 'CONFLICT', message } },
        { status: 409 },
      );
    }

    if (error instanceof AiProviderError) {
      return NextResponse.json(
        {
          error: {
            code: 'AI_PROVIDER_ERROR',
            message: message || 'AI 服务调用失败',
          },
        },
        { status: 502 },
      );
    }

    return NextResponse.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message,
        },
      },
      { status: 500 },
    );
  }
}
