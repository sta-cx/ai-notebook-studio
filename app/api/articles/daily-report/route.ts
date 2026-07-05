import { NextRequest, NextResponse } from 'next/server';
import { DailyReportAgent } from '@/lib/agents/dailyReport';
import { isValidDailyReportDate, resolveDailyReportDate } from '@/lib/agents/dailyReportDate';
import { runDailyReportJob } from '@/lib/agents/dailyReportJob';
import { getProvider, AiProviderError } from '@/lib/ai';
import { createDailyReport } from '@/lib/db/articles';
import {
  completeDailyReportRun,
  createDailyReportRun,
  failDailyReportRun,
  updateDailyReportRunProgress,
} from '@/lib/db/dailyReportRuns';

async function readRequestBody(req: NextRequest): Promise<{ date?: string } | null> {
  const text = await req.text();
  if (text.trim() === '') return {};

  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as { date?: string };
    }
    return {};
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await readRequestBody(req);
    if (!body) {
      return NextResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Malformed JSON body.',
          },
        },
        { status: 400 },
      );
    }

    const { date } = body as { date?: string };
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
      saveDailyReport: (result) =>
        createDailyReport({
          title: result.title,
          content: result.content,
          metadata: result.metadata,
        }),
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
