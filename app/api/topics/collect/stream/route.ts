import { z } from 'zod';
import { runCollect, type CollectResult } from '@/lib/agents/runCollect';
import type { CollectProgress } from '@/lib/agents/hotTopic';

const Body = z.object({ sources: z.array(z.string()).optional() });
const encoder = new TextEncoder();

export type CollectStreamEvent =
  | { event: 'progress'; data: CollectProgress }
  | { event: 'complete'; data: CollectResult }
  | { event: 'fail'; data: { code: string; message: string } };

export async function POST(req: Request): Promise<Response> {
  let sources: string[] | undefined;
  try {
    const rawBody = await req.text();
    if (rawBody.trim()) {
      const body = JSON.parse(rawBody) as unknown;
      const parsed = Body.safeParse(body);
      if (!parsed.success) {
        return Response.json(
          { error: { code: 'VALIDATION_ERROR', message: '参数无效' } },
          { status: 400 },
        );
      }
      sources = parsed.data.sources;
    }
  } catch {
    return Response.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body. Expected JSON: { "sources"?: string[] }.',
        },
      },
      { status: 400 },
    );
  }

  let isClosed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: CollectStreamEvent) => {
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
          // Client may have disconnected while collection continued.
        } finally {
          isClosed = true;
        }
      };

      void (async () => {
        try {
          const result = await runCollect({
            sourceNames: sources,
            onProgress: (progress) => send({ event: 'progress', data: progress }),
          });
          send({ event: 'complete', data: result });
        } catch (error) {
          console.error('[topics/collect/stream] 采集失败:', error);
          send({
            event: 'fail',
            data: {
              code: 'INTERNAL_ERROR',
              message: error instanceof Error ? error.message : '采集失败',
            },
          });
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
