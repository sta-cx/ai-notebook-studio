'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { ArticleRow, ColumnRow } from '@/lib/db/types';
import { apiGet, ApiClientError } from '@/lib/client/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface ArticlesResponse {
  items: ArticleRow[];
  total: number;
  page: number;
  pageSize: number;
}

const STATUS_OPTIONS = [
  { value: 'all', label: '全部状态' },
  { value: 'draft', label: '草稿' },
  { value: 'published', label: '已发布' },
  { value: 'archived', label: '已归档' },
];
const STATUS_LABEL: Record<string, string> = {
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
};

export default function ArticlesPage() {
  const [items, setItems] = useState<ArticleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [columns, setColumns] = useState<ColumnRow[]>([]);
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [status, setStatus] = useState('all');
  const [columnId, setColumnId] = useState('all');
  const [onlyFav, setOnlyFav] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: '60' });
      if (appliedQ.trim()) params.set('q', appliedQ.trim());
      if (status !== 'all') params.set('status', status);
      if (columnId !== 'all') params.set('columnId', columnId);
      if (onlyFav) params.set('isFavorite', 'true');
      const data = await apiGet<ArticlesResponse>(`/api/articles?${params.toString()}`);
      setItems(data.items);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [appliedQ, status, columnId, onlyFav]);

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

  const colName = (id: number | null) =>
    id == null ? '' : (columns.find((c) => c.id === id)?.name ?? `#${id}`);

  const onSearch = () => {
    setAppliedQ(q);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">内容库</h1>
        <p className="mt-1 text-sm text-muted-foreground">已生成文章的搜索、筛选与管理 · 共 {total} 篇</p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="a-q">搜索</Label>
          <div className="flex gap-2">
            <Input
              id="a-q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && onSearch()}
              placeholder="标题/正文关键词"
              className="w-48"
            />
            <Button type="button" size="icon" variant="default" title="搜索" onClick={onSearch}>
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </Button>
          </div>
        </div>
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
          <Label>栏目</Label>
          <Select value={columnId} onValueChange={(v) => setColumnId((v as string | null) ?? 'all')}>
            <SelectTrigger className="w-36">
              <SelectValue>
                {columnId === 'all'
                  ? '全部栏目'
                  : columns.find((c) => String(c.id) === columnId)?.name ?? `栏目 #${columnId}`}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部栏目</SelectItem>
              {columns.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>筛选</Label>
          <Button variant={onlyFav ? 'default' : 'outline'} onClick={() => setOnlyFav((v) => !v)}>
            {onlyFav ? '★ 仅收藏' : '☆ 仅收藏'}
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {items.length === 0 && !loading ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          没有匹配的文章。去「热点中心」选热点生成，或调整筛选。
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((a) => (
            <Link key={a.id} href={`/articles/${a.id}`} className="block min-w-0">
              <Card className="h-full min-w-0 transition-colors hover:bg-muted/40">
                <CardHeader>
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <CardTitle className="line-clamp-2 min-w-0 break-words [overflow-wrap:anywhere]">
                      {a.title}
                    </CardTitle>
                    {a.is_favorite && <span className="shrink-0 text-amber-500">★</span>}
                  </div>
                </CardHeader>
                <CardContent className="min-w-0 flex-1">
                  {a.summary ? (
                    <p className="line-clamp-3 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
                      {a.summary}
                    </p>
                  ) : (
                    a.content && (
                      <p className="line-clamp-3 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {a.content}
                      </p>
                    )
                  )}
                </CardContent>
                <CardFooter className="min-w-0 flex flex-wrap gap-1.5">
                  <Badge variant={a.status === 'published' ? 'default' : 'secondary'}>
                    {STATUS_LABEL[a.status] ?? a.status}
                  </Badge>
                  {a.type && <Badge variant="outline">{a.type}</Badge>}
                  {a.column_id != null && <Badge variant="outline">{colName(a.column_id)}</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {a.updated_at?.slice(0, 10)}
                  </span>
                </CardFooter>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
