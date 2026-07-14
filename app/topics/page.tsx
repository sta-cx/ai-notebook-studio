'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { LoaderCircle } from 'lucide-react';
import type { TopicRow, ColumnRow } from '@/lib/db/types';
import type { CollectProgress } from '@/lib/agents/hotTopic';
import type { CollectResult } from '@/lib/agents/runCollect';
import { apiGet, apiPost, ApiClientError } from '@/lib/client/api';
import { extractSseEvents, parseEventData } from '@/lib/client/sse';
import {
  articleGenerationImageParts,
  type ArticleGenerationImages,
} from '@/lib/client/imageUi';
import { TopicCard, type ArticleType } from '@/components/topic-card';
import { PaginationControls } from '@/components/pagination-controls';
import { SourceFilter, type SourceOption } from '@/components/source-filter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface TopicsResponse {
  items: TopicRow[];
  total: number;
  page: number;
  pageSize: number;
}

interface GenerateArticleResponse {
  article: { id: number; title: string; updatedAt: string };
  images: ArticleGenerationImages;
}

const STATUS_OPTIONS = [
  { value: 'all', label: '全部状态' },
  { value: 'new', label: '待处理' },
  { value: 'used', label: '已使用' },
  { value: 'ignored', label: '已忽略' },
];

const STEP_LABELS: Record<CollectProgress['step'], string> = {
  fetching: '抓取信息源',
  images: '提取来源配图',
  scoring: '摘要评分入库',
  classifying: '栏目推荐',
  done: '完成',
};

const TOPICS_PAGE_SIZE = 24;

export default function TopicsPage() {
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [columns, setColumns] = useState<ColumnRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [refreshToken, setRefreshToken] = useState(0);
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('');
  const [sourceOptions, setSourceOptions] = useState<SourceOption[]>([]);
  const [minScore, setMinScore] = useState('');
  const [loading, setLoading] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [progress, setProgress] = useState<CollectProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [generatedArticle, setGeneratedArticle] = useState<{ id: number; title: string } | null>(null);
  const collectAbortRef = useRef<AbortController | null>(null);
  const loadSequenceRef = useRef(0);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);

  const refresh = useCallback(() => {
    loadSequenceRef.current += 1;
    setRefreshToken((value) => value + 1);
  }, []);

  const resetToFirstPage = () => {
    loadSequenceRef.current += 1;
    setPage(1);
  };

  // 栏目只拉一次（供卡片生成对话框选项）
  useEffect(() => {
    void Promise.all([
      apiGet<ColumnRow[]>('/api/columns').then(setColumns).catch(() => setColumns([])),
      apiGet<{ items: SourceOption[] }>('/api/topics/sources')
        .then((data) => setSourceOptions(data.items))
        .catch(() => setSourceOptions([])),
    ]);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSequenceRef.current += 1;
      collectAbortRef.current?.abort();
      collectAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const fetchTopics = async () => {
      const sequence = ++loadSequenceRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(TOPICS_PAGE_SIZE),
        });
        if (status !== 'all') params.set('status', status);
        if (source.trim()) params.set('source', source.trim());
        if (minScore.trim()) params.set('minScore', minScore.trim());
        const data = await apiGet<TopicsResponse>(`/api/topics?${params.toString()}`);
        if (cancelled || !mountedRef.current || sequence !== loadSequenceRef.current) return;
        const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
        setTotal(data.total);
        if (page > totalPages) {
          setPage(totalPages);
          return;
        }
        setTopics(data.items);
      } catch (e) {
        if (cancelled || !mountedRef.current || sequence !== loadSequenceRef.current) return;
        setError(e instanceof ApiClientError ? e.message : '加载失败');
      } finally {
        if (!cancelled && mountedRef.current && sequence === loadSequenceRef.current) {
          setLoading(false);
        }
      }
    };
    queueMicrotask(() => {
      if (!cancelled) void fetchTopics();
    });
    return () => {
      cancelled = true;
    };
  }, [page, status, source, minScore, refreshToken]);

  const collect = async () => {
    if (collecting || collectAbortRef.current) return;

    setCollecting(true);
    setError(null);
    setNotice(null);
    setGeneratedArticle(null);
    setProgress({ step: 'fetching', message: '正在启动采集…' });

    const controller = new AbortController();
    collectAbortRef.current = controller;
    let settled = false;

    const finish = (update: () => void) => {
      if (settled) return;
      settled = true;
      if (collectAbortRef.current === controller) {
        collectAbortRef.current = null;
      }
      controller.abort();
      if (!mountedRef.current) return;
      setCollecting(false);
      update();
    };

    const handleEvent = (event: { event: string; data: string }) => {
      if (settled || !mountedRef.current) return;
      if (event.event === 'progress') {
        const data = parseEventData<CollectProgress>(event.data);
        if (data) setProgress(data);
        return;
      }
      if (event.event === 'complete') {
        const data = parseEventData<CollectResult>(event.data);
        finish(() => {
          if (data?.alreadyRunning) {
            setNotice('已有采集任务正在运行，本次请求已跳过。');
          } else if (data) {
            const parts = [`新增 ${data.inserted} 条`, `跳过重复 ${data.skipped} 条`];
            if (data.classified != null) parts.push(`栏目推荐 ${data.classified} 条`);
            if (data.imagesCollected != null) parts.push(`来源图 ${data.imagesCollected} 张`);
            if (data.classifySkipped) {
              parts.push(
                data.classifySkipReason === 'rate_limit'
                  ? '部分栏目推荐因 AI 限流跳过（可稍后重采补齐）'
                  : '部分栏目推荐因 AI 不可用跳过',
              );
            }
            setNotice(parts.join(' · '));
          } else {
            setNotice('采集完成');
          }
          setProgress(null);
          setPage(1);
          refresh();
        });
        return;
      }
      if (event.event === 'fail') {
        const data = parseEventData<{ message?: string }>(event.data);
        finish(() => {
          setError(data?.message ?? '采集失败');
          setProgress(null);
        });
      }
    };

    try {
      const response = await fetch('/api/topics/collect/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(await getCollectError(response));
      }
      if (!response.body) {
        throw new Error('浏览器未提供采集响应流');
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
        finish(() => {
          setError('采集连接提前结束，请重试');
          setProgress(null);
        });
      }
    } catch (e) {
      if (controller.signal.aborted && !mountedRef.current) return;
      finish(() => {
        setError(e instanceof Error ? e.message : '采集连接中断，请重试');
        setProgress(null);
      });
    }
  };

  // 生成文章：成功后提示并刷新（used 状态回写）。详情页可在内容库进入。
  const generate = async (
    topicId: number,
    columnId: number,
    type: ArticleType,
    generateImage: boolean,
  ) => {
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<GenerateArticleResponse>('/api/articles/generate', {
        topicId,
        columnId,
        type,
        generateImage,
      });
      const imageParts = articleGenerationImageParts(result.images);
      setGeneratedArticle(result.article);
      setNotice(`已生成草稿《${result.article.title}》${imageParts.length ? ` · ${imageParts.join(' · ')}` : ''}`);
      refresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '生成失败');
      throw e; // 让卡片对话框保持打开
    }
  };

  const progressSuffix =
    progress?.current != null && progress.total != null && progress.total > 0
      ? ` (${progress.current}/${progress.total})`
      : '';
  const hasFilters = status !== 'all' || !!source.trim() || !!minScore.trim();

  const changePage = (nextPage: number) => {
    if (loading || collecting || nextPage === page) return;
    loadSequenceRef.current += 1;
    setPage(nextPage);
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">热点中心</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            RSS + aihot 采集、去重、评分与栏目推荐 · 共 {total} 条
          </p>
        </div>
        <Button onClick={() => void collect()} disabled={collecting}>
          {collecting ? (
            <>
              <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
              采集中…
            </>
          ) : (
            '立即采集'
          )}
        </Button>
      </div>

      {(collecting || progress) && (
        <div
          className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground"
          role="status"
          aria-live="polite"
        >
          <span className="inline-flex items-start gap-2">
            {collecting && <LoaderCircle className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />}
            <span className="break-words">
              {progress
                ? `${STEP_LABELS[progress.step] ?? progress.step} · ${progress.message}${progressSuffix}`
                : '正在启动采集…'}
            </span>
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
        <div className="flex flex-col gap-1.5">
          <Label>状态</Label>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus((v as string | null) ?? 'all');
              resetToFirstPage();
            }}
          >
            <SelectTrigger className="w-32">
              <SelectValue>
                {STATUS_OPTIONS.find((o) => o.value === status)?.label ?? '全部状态'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>来源</Label>
          <SourceFilter
            value={source}
            options={sourceOptions}
            disabled={loading || collecting}
            onChange={(nextSource) => {
              setSource(nextSource);
              resetToFirstPage();
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-score">最低热度</Label>
          <Input
            id="f-score"
            value={minScore}
            onChange={(e) => {
              setMinScore(e.target.value.replace(/[^0-9]/g, ''));
              resetToFirstPage();
            }}
            placeholder="0-100"
            inputMode="numeric"
            className="w-24"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>操作</Label>
          <Button variant="outline" onClick={refresh} disabled={loading || collecting}>
            {loading ? '加载中…' : '刷新'}
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {notice && (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">
          {notice}
          {generatedArticle ? (
            <Link
              href={`/articles/${generatedArticle.id}`}
              className="ml-2 font-medium underline underline-offset-4"
            >
              打开草稿
            </Link>
          ) : null}
        </p>
      )}

      <div ref={resultsRef} aria-busy={loading}>
        {topics.length === 0 && !loading ? (
          <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            {hasFilters
              ? '没有匹配的热点，请调整筛选条件。'
              : '暂无热点。点「立即采集」从 aihot / RSS 拉取。'}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map((t) => (
              <TopicCard key={t.id} topic={t} columns={columns} onGenerate={generate} />
            ))}
          </div>
        )}
      </div>

      <PaginationControls
        page={page}
        pageSize={TOPICS_PAGE_SIZE}
        total={total}
        disabled={loading || collecting}
        ariaLabel="热点分页"
        onPageChange={changePage}
      />
    </div>
  );
}

async function getCollectError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: { message?: unknown } };
    if (typeof payload.error?.message === 'string') return payload.error.message;
  } catch {
    // Fall back to the HTTP status below.
  }
  return `采集请求失败（HTTP ${response.status}）`;
}
