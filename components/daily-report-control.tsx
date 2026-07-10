'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, LoaderCircle, Newspaper, RotateCw } from 'lucide-react';
import type { DailyReportProgress } from '@/lib/agents/dailyReport';
import type { DailyReportRunRow } from '@/lib/db/types';
import { ApiClientError, apiGet } from '@/lib/client/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface LatestRunResponse {
  targetDate: string;
  run: DailyReportRunRow | null;
}

interface CompleteEventData {
  runId: number;
  articleId: number;
  title: string;
  metadata: Record<string, unknown>;
}

interface FailEventData {
  code: string;
  message: string;
}

interface LoadLatestOptions {
  preserveError?: boolean;
}

interface FinishStreamOptions {
  preserveErrorOnRefresh?: boolean;
}

const STEP_LABELS: Record<string, string> = {
  collecting: '采集资讯',
  deduping: '历史去重',
  researching: '深度调研',
  'extracting-images': '提取配图',
  writing: '生成正文',
  optimizing: '文案润色',
  saving: '保存草稿',
};

export function DailyReportControl() {
  const [targetDate, setTargetDate] = useState('');
  const [run, setRun] = useState<DailyReportRunRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<DailyReportProgress | null>(null);
  const [error, setError] = useState('');
  const [articleId, setArticleId] = useState<number | null>(null);
  const mountedRef = useRef(false);
  const sourceRef = useRef<AbortController | null>(null);

  const loadLatest = useCallback(async ({ preserveError = false }: LoadLatestOptions = {}) => {
    if (!mountedRef.current) return;
    setLoading(true);
    if (!preserveError) {
      setError('');
    }
    try {
      const data = await apiGet<LatestRunResponse>('/api/daily-report-runs/latest');
      if (!mountedRef.current) return;
      setTargetDate(data.targetDate);
      setRun(data.run);
      setArticleId(data.run?.article_id ?? null);
      setProgress(null);
      if (preserveError && data.run?.status === 'failed' && data.run.error_message) {
        setError((currentError) => (currentError === data.run?.error_message ? '' : currentError));
      }
    } catch (e) {
      if (!mountedRef.current || preserveError) return;
      setError(e instanceof ApiClientError ? e.message : '日报状态加载失败');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    queueMicrotask(() => {
      if (mountedRef.current) void loadLatest();
    });
    return () => {
      mountedRef.current = false;
      sourceRef.current?.abort();
      sourceRef.current = null;
    };
  }, [loadLatest]);

  const isCompleted = run?.status === 'completed';
  const isRunning = generating || run?.status === 'running';

  const status = useMemo(() => {
    if (isRunning) return { label: '生成中', variant: 'default' as const };
    if (!run) return { label: '未开始', variant: 'secondary' as const };
    if (run.status === 'completed') return { label: '草稿已生成', variant: 'default' as const };
    if (run.status === 'failed') return { label: '生成失败', variant: 'destructive' as const };
    return { label: '生成中', variant: 'default' as const };
  }, [isRunning, run]);

  const currentMessage = progress?.message ?? run?.message ?? '准备生成昨日 AI 日报';
  const currentStep = progress?.step ?? run?.current_step;
  const progressCurrent = progress?.current ?? run?.progress_current;
  const progressTotal = progress?.total ?? run?.progress_total;
  const progressSuffix =
    progressCurrent != null && progressTotal != null && progressTotal > 0
      ? ` (${progressCurrent}/${progressTotal})`
      : '';

  const startGeneration = async () => {
    if (loading || sourceRef.current || isRunning || isCompleted) return;

    setGenerating(true);
    setError('');
    setProgress({
      step: 'collecting',
      message: targetDate ? `准备生成 ${targetDate} 的 AI 日报` : '准备生成昨日 AI 日报',
    });

    const source = new AbortController();
    sourceRef.current = source;
    let settled = false;

    const closeSource = () => {
      if (sourceRef.current === source) {
        sourceRef.current = null;
      }
      source.abort();
    };

    const finishStream = (
      updateState: () => void,
      { preserveErrorOnRefresh = false }: FinishStreamOptions = {},
    ) => {
      if (settled) return;
      settled = true;
      closeSource();
      if (!mountedRef.current) return;
      setGenerating(false);
      updateState();
      void loadLatest({ preserveError: preserveErrorOnRefresh });
    };

    const handleEvent = (event: ServerSentEvent) => {
      if (settled || !mountedRef.current) return;
      if (event.event === 'progress') {
        const data = parseEventData<DailyReportProgress>(event.data);
        if (data) setProgress(data);
        return;
      }
      if (event.event === 'complete') {
        const data = parseEventData<CompleteEventData>(event.data);
        finishStream(() => {
          if (data) setArticleId(data.articleId);
        });
        return;
      }
      if (event.event === 'fail') {
        const data = parseEventData<FailEventData>(event.data);
        finishStream(
          () => {
            setError(data?.message ?? '生成失败');
          },
          { preserveErrorOnRefresh: true },
        );
      }
    };

    try {
      const response = await fetch('/api/articles/daily-report/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(targetDate ? { date: targetDate } : {}),
        signal: source.signal,
      });
      if (!response.ok) {
        throw new Error(await getGenerationError(response));
      }
      if (!response.body) {
        throw new Error('浏览器未提供生成响应流');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!settled) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const parsed = extractSseEvents(buffer);
        buffer = parsed.rest;
        parsed.events.forEach(handleEvent);
        if (done) break;
      }

      if (!settled) {
        finishStream(
          () => {
            setError('生成连接提前结束，请检查日报运行记录后重试');
          },
          { preserveErrorOnRefresh: true },
        );
      }
    } catch (e) {
      if (source.signal.aborted && !mountedRef.current) return;
      finishStream(
        () => {
          setError(e instanceof Error ? e.message : '生成连接中断，请检查日报运行记录后重试');
        },
        { preserveErrorOnRefresh: true },
      );
    }
  };

  return (
    <section className="overflow-hidden rounded-lg border p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold">AI 日报生产</h2>
            <Badge variant={status.variant}>{status.label}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {targetDate ? `${targetDate} 信息源` : '昨日信息源'} · 自动采集、调研、配图、去 AI 味
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadLatest()}
          disabled={loading || generating}
        >
          <RotateCw className="mr-2 h-4 w-4" />
          刷新状态
        </Button>
      </div>

      <div
        className="mt-4 rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground"
        role="status"
        aria-live="polite"
      >
        {loading ? (
          <span className="inline-flex items-center gap-2">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            正在读取日报状态
          </span>
        ) : (
          <span className="break-words">
            {currentStep ? `${STEP_LABELS[currentStep] ?? currentStep} · ` : ''}
            {currentMessage}
            {progressSuffix}
          </span>
        )}
      </div>

      {run?.status === 'failed' && run.error_message && (
        <p className="mt-3 flex items-start gap-2 text-sm text-destructive" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{run.error_message}</span>
        </p>
      )}

      {error && (
        <p className="mt-3 flex items-start gap-2 text-sm text-destructive" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </p>
      )}

      {articleId && (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <Link href={`/articles/${articleId}`} className="font-medium text-foreground underline-offset-4 hover:underline">
            打开日报草稿
          </Link>
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" onClick={() => void startGeneration()} disabled={loading || isRunning || isCompleted}>
          {isCompleted ? (
            <>
              <CheckCircle2 className="mr-2 h-4 w-4" />
              草稿已生成
            </>
          ) : isRunning ? (
            <>
              <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
              生成中...
            </>
          ) : (
            <>
              <Newspaper className="mr-2 h-4 w-4" />
              {run?.status === 'failed' ? '重新生成昨日 AI 日报' : '生成昨日 AI 日报'}
            </>
          )}
        </Button>
      </div>
    </section>
  );
}

interface ServerSentEvent {
  event: string;
  data: string;
}

export function extractSseEvents(buffer: string): {
  events: ServerSentEvent[];
  rest: string;
} {
  const events: ServerSentEvent[] = [];
  let rest = buffer;
  let separator = /\r?\n\r?\n/.exec(rest);

  while (separator?.index != null) {
    const frame = rest.slice(0, separator.index);
    rest = rest.slice(separator.index + separator[0].length);
    let event = 'message';
    const data: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trimStart();
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (data.length) events.push({ event, data: data.join('\n') });
    separator = /\r?\n\r?\n/.exec(rest);
  }

  return { events, rest };
}

function parseEventData<T>(data: string): T | null {
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
}

async function getGenerationError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: { message?: unknown } };
    if (typeof payload.error?.message === 'string') return payload.error.message;
  } catch {
    // Fall back to the HTTP status below.
  }
  return `生成请求失败（HTTP ${response.status}）`;
}
