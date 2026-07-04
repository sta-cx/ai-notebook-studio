import type { NextRequest } from 'next/server';
import { DailyReportAgent, type DailyReportProgress } from '@/lib/agents/dailyReport';
import { isValidDailyReportDate, resolveDailyReportDate } from '@/lib/agents/dailyReportDate';
import { getProvider, AiProviderError } from '@/lib/ai';
import { createDailyReport } from '@/lib/db/articles';

type StreamEvent =
  | { event: 'progress'; data: DailyReportProgress }
  | { event: 'complete'; data: { articleId: number; title: string; metadata: Record<string, unknown> } }
  | { event: 'fail'; data: { code: string; message: string } };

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
      const send = (event: StreamEvent) => {
        controller.enqueue(
          encoder.encode(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`),
        );
      };

      void (async () => {
        try {
          send({
            event: 'progress',
            data: {
              step: 'collecting',
              message: `准备生成 ${targetDate} 的 AI 日报`,
            },
          });

          const aiProvider = getProvider();
          const agent = new DailyReportAgent(aiProvider);
          const result = await agent.generate(targetDate, {
            onProgress: (progress) => send({ event: 'progress', data: progress }),
          });

          send({
            event: 'progress',
            data: {
              step: 'saving',
              message: '正在保存日报草稿',
            },
          });

          const articleId = await createDailyReport({
            title: result.title,
            content: result.content,
            metadata: result.metadata,
          });

          send({
            event: 'complete',
            data: {
              articleId,
              title: result.title,
              metadata: result.metadata,
            },
          });
        } catch (error) {
          console.error('生成 AI 日报失败:', error);
          send({
            event: 'fail',
            data: {
              code: error instanceof AiProviderError ? 'AI_PROVIDER_ERROR' : 'INTERNAL_ERROR',
              message: error instanceof Error ? error.message : '生成失败',
            },
          });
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
