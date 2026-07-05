import type { NextRequest } from 'next/server';
import { DailyReportAgent } from '@/lib/agents/dailyReport';
import { isValidDailyReportDate, resolveDailyReportDate } from '@/lib/agents/dailyReportDate';
import { runDailyReportJob, type DailyReportJobEvent } from '@/lib/agents/dailyReportJob';
import { getProvider } from '@/lib/ai';
import { createDailyReport } from '@/lib/db/articles';
import {
  completeDailyReportRun,
  createDailyReportRun,
  failDailyReportRun,
  updateDailyReportRunProgress,
} from '@/lib/db/dailyReportRuns';

const encoder = new TextEncoder();

export async function GET(req: NextRequest): Promise<Response> {
  const targetDate = resolveDailyReportDate(req.nextUrl.searchParams.get('date'));

  if (!isValidDailyReportDate(targetDate)) {
    return Response.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: `Invalid date format: ${targetDate}. Expected YYYY-MM-DD.`,
        },
      },
      { status: 400 },
    );
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: DailyReportJobEvent) => {
        controller.enqueue(
          encoder.encode(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`),
        );
      };

      void (async () => {
        try {
          const aiProvider = getProvider();
          const agent = new DailyReportAgent(aiProvider);
          await runDailyReportJob(targetDate, {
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
            onEvent: send,
          });
        } catch (error) {
          console.error('生成 AI 日报失败:', error);
        } finally {
          controller.close();
        }
      })();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
