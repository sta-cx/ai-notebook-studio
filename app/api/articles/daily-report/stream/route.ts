import { DailyReportAgent } from '@/lib/agents/dailyReport';
import { isValidDailyReportDate, resolveDailyReportDate } from '@/lib/agents/dailyReportDate';
import { runDailyReportJob, type DailyReportJobEvent } from '@/lib/agents/dailyReportJob';
import { getProvider } from '@/lib/ai';
import { saveDailyReportWithImages } from '@/lib/articles/generatedImages';
import {
  completeDailyReportRun,
  createDailyReportRun,
  failDailyReportRun,
  tryAcquireDailyReportLock,
  updateDailyReportRunProgress,
} from '@/lib/db/dailyReportRuns';
import { runArticleQualityReview } from '@/lib/quality/reviewService';

const encoder = new TextEncoder();

export async function POST(req: Request): Promise<Response> {
  let requestedDate: string | undefined;
  try {
    const rawBody = await req.text();
    if (rawBody.trim()) {
      const body = JSON.parse(rawBody) as unknown;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('Request body must be an object');
      }
      const date = (body as { date?: unknown }).date;
      if (date !== undefined && typeof date !== 'string') {
        throw new Error('date must be a string');
      }
      requestedDate = date;
    }
  } catch {
    return Response.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body. Expected JSON: { "date"?: "YYYY-MM-DD" }.',
        },
      },
      { status: 400 },
    );
  }

  const targetDate = resolveDailyReportDate(requestedDate);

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

  let isClosed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: DailyReportJobEvent) => {
        if (isClosed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`),
          );
        } catch {
          isClosed = true;
        }
      };

      const close = () => {
        if (isClosed) return;
        try {
          controller.close();
        } catch {
          // The client may have disconnected while the background job was running.
        } finally {
          isClosed = true;
        }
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
            saveDailyReport: saveDailyReportWithImages,
            reviewArticle: async (articleId, result) => {
              await runArticleQualityReview(articleId, aiProvider, { evidence: result.evidence });
            },
            acquireLock: tryAcquireDailyReportLock,
            onEvent: send,
          });
        } catch (error) {
          // DailyReportInProgressError 等失败已通过 onEvent 的 fail 事件下发给客户端。
          console.error('生成 AI 日报失败:', error);
        } finally {
          close();
        }
      })();
    },
    cancel() {
      isClosed = true;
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
