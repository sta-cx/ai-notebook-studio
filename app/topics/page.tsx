'use client';

import { useCallback, useEffect, useState } from 'react';
import type { TopicRow, ColumnRow, ArticleRow } from '@/lib/db/types';
import { apiGet, apiPost, ApiClientError } from '@/lib/client/api';
import { TopicCard, type ArticleType } from '@/components/topic-card';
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

const STATUS_OPTIONS = [
  { value: 'all', label: '全部状态' },
  { value: 'new', label: '待处理' },
  { value: 'used', label: '已使用' },
  { value: 'ignored', label: '已忽略' },
];

export default function TopicsPage() {
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [columns, setColumns] = useState<ColumnRow[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('');
  const [minScore, setMinScore] = useState('');
  const [loading, setLoading] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: '60' });
      if (status !== 'all') params.set('status', status);
      if (source.trim()) params.set('source', source.trim());
      if (minScore.trim()) params.set('minScore', minScore.trim());
      const data = await apiGet<TopicsResponse>(`/api/topics?${params.toString()}`);
      setTopics(data.items);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [status, source, minScore]);

  // 栏目只拉一次（供卡片生成对话框选项）
  useEffect(() => {
    apiGet<ColumnRow[]>('/api/columns')
      .then(setColumns)
      .catch(() => setColumns([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const collect = async () => {
    setCollecting(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<{ alreadyRunning?: true }>('/api/topics/collect', {});
      if (result.alreadyRunning) {
        setNotice('已有采集任务正在运行，本次请求已跳过。');
      }
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '采集失败');
    } finally {
      setCollecting(false);
    }
  };

  // 生成文章：成功后提示并刷新（used 状态回写）。详情页可在内容库进入。
  const generate = async (topicId: number, columnId: number, type: ArticleType) => {
    setError(null);
    setNotice(null);
    try {
      const article = await apiPost<ArticleRow>('/api/articles/generate', {
        topicId,
        columnId,
        type,
      });
      setNotice(`已生成草稿《${article.title}》，可在内容库查看。`);
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '生成失败');
      throw e; // 让卡片对话框保持打开
    }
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
        <Button onClick={collect} disabled={collecting}>
          {collecting ? '采集中…' : '立即采集'}
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
        <div className="flex flex-col gap-1.5">
          <Label>状态</Label>
          <Select value={status} onValueChange={(v) => setStatus((v as string | null) ?? 'all')}>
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
          <Label htmlFor="f-source">来源</Label>
          <Input
            id="f-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="aihot / OpenAI News"
            className="w-44"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-score">最低热度</Label>
          <Input
            id="f-score"
            value={minScore}
            onChange={(e) => setMinScore(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="0-100"
            inputMode="numeric"
            className="w-24"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>操作</Label>
          <Button variant="outline" onClick={load} disabled={loading}>
            {loading ? '加载中…' : '刷新'}
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {notice && (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">{notice}</p>
      )}

      {topics.length === 0 && !loading ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          暂无热点。点「立即采集」从 aihot / RSS 拉取。
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {topics.map((t) => (
            <TopicCard key={t.id} topic={t} columns={columns} onGenerate={generate} />
          ))}
        </div>
      )}
    </div>
  );
}
