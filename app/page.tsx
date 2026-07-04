'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { TopicRow, ArticleRow, ColumnRow } from '@/lib/db/types';
import { apiGet, apiPost, ApiClientError } from '@/lib/client/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { DailyReportButton } from '@/components/daily-report-button';

interface ListResp<T> {
  items: T[];
  total: number;
}

const STATUS_LABEL: Record<string, string> = {
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
};

export default function DashboardPage() {
  const router = useRouter();
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [articles, setArticles] = useState<ArticleRow[]>([]);
  const [columns, setColumns] = useState<ColumnRow[]>([]);
  const [counts, setCounts] = useState({ topics: 0, articles: 0, columns: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [t, a, c] = await Promise.all([
        apiGet<ListResp<TopicRow>>('/api/topics?pageSize=6'),
        apiGet<ListResp<ArticleRow>>('/api/articles?pageSize=5'),
        apiGet<ColumnRow[]>('/api/columns'),
      ]);
      setTopics(t.items);
      setArticles(a.items);
      setColumns(c);
      setCounts({ topics: t.total, articles: a.total, columns: c.length });
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
    }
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

  // 一键生成日报：取最高分热点 + 「AI日报」栏目 → 生成 → 跳详情。无热点先采集。
  const oneClickDaily = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let top: TopicRow | undefined = topics[0];
      if (!top) {
        setNotice('暂无热点，正在采集…');
        await apiPost('/api/topics/collect', {});
        const fresh = await apiGet<ListResp<TopicRow>>('/api/topics?pageSize=1');
        top = fresh.items[0];
      }
      if (!top) throw new Error('没有可用热点');
      const dailyCol = columns.find((c) => c.name === 'AI日报');
      if (!dailyCol) throw new Error('未找到「AI日报」栏目，请先在栏目管理创建');

      setNotice('正在生成日报…');
      const article = await apiPost<ArticleRow>('/api/articles/generate', {
        topicId: top.id,
        columnId: dailyCol.id,
        type: '日报',
      });
      router.push(`/articles/${article.id}`);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : (e as Error).message);
      setNotice(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">今日概览</h1>
          <p className="mt-1 text-sm text-muted-foreground">热点发现 → 文章生成 → 内容库</p>
        </div>
        <Button onClick={oneClickDaily} disabled={busy}>
          {busy ? '生成中…' : '一键生成日报'}
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {notice && (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">{notice}</p>
      )}

      {/* 新增：AI 日报生成 */}
      <div className="rounded-lg border p-6">
        <h2 className="text-xl font-semibold mb-3">AI 日报</h2>
        <p className="text-sm text-muted-foreground mb-4">
          一键生成昨日 AI 资讯汇总（自动采集、调研、配图、去 AI 味）
        </p>
        <DailyReportButton />
      </div>

      <div className="grid grid-cols-3 gap-3">
        <StatCard label="热点" value={counts.topics} href="/topics" />
        <StatCard label="文章" value={counts.articles} href="/articles" />
        <StatCard label="栏目" value={counts.columns} href="/columns" />
      </div>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">今日热点 Top</h2>
          <Link href="/topics" className="text-sm text-muted-foreground hover:text-foreground">
            全部 →
          </Link>
        </div>
        {topics.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            暂无热点，去「热点中心」点立即采集。
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map((t) => (
              <Card key={t.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="line-clamp-2 text-sm">{t.title}</CardTitle>
                    <Badge variant={t.score >= 80 ? 'default' : 'secondary'} className="shrink-0">
                      {t.score}
                    </Badge>
                  </div>
                </CardHeader>
                {t.summary && (
                  <CardContent>
                    <p className="line-clamp-2 text-sm text-muted-foreground">{t.summary}</p>
                  </CardContent>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">最近文章</h2>
          <Link href="/articles" className="text-sm text-muted-foreground hover:text-foreground">
            全部 →
          </Link>
        </div>
        {articles.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            还没有文章，去热点中心选题生成。
          </p>
        ) : (
          <div className="divide-y rounded-lg border">
            {articles.map((a) => (
              <Link
                key={a.id}
                href={`/articles/${a.id}`}
                className="flex items-center gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-muted/40"
              >
                {a.is_favorite && <span className="text-amber-500">★</span>}
                <span className="line-clamp-1 flex-1">{a.title}</span>
                {a.type && <Badge variant="outline">{a.type}</Badge>}
                <Badge variant={a.status === 'published' ? 'default' : 'secondary'}>
                  {STATUS_LABEL[a.status] ?? a.status}
                </Badge>
                <span className="text-xs text-muted-foreground">{a.updated_at?.slice(0, 10)}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function StatCard({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href}>
      <Card className="transition-colors hover:bg-muted/40">
        <CardContent className="py-1">
          <div className="text-2xl font-semibold">{value}</div>
          <div className="text-sm text-muted-foreground">{label}</div>
        </CardContent>
      </Card>
    </Link>
  );
}
