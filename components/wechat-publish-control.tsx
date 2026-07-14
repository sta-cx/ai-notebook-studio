'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileCode2,
  FlaskConical,
  LoaderCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  WandSparkles,
} from 'lucide-react';
import type { ArticleRow, PublishHistoryRow } from '@/lib/db/types';
import type {
  FormatterPreflightContext,
  PublishPreflightCheck,
  PublishPreflightResult,
  PublishPreflightSeverity,
} from '@/lib/publish/preflight';
import {
  formatterSourceLabel,
  getFormatterPreflightContext,
} from '@/lib/publish/preflightDisplay';
import { apiGet, apiPost, ApiClientError } from '@/lib/client/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface PublishHistoryResponse {
  items: PublishHistoryRow[];
}

interface DryRunResponse {
  dryRun: true;
  preflight: PublishPreflightResult;
}

interface PublishResponse {
  mediaId: string;
  imageStats: {
    replaced: number;
    failed: number;
  };
  preflight: PublishPreflightResult;
}

interface DailyReportRepairResponse {
  article: ArticleRow;
  changed: boolean;
  fixed: string[];
}

export interface WechatPublishControlProps {
  articleId: number;
  articleUpdatedAt: string;
  articleVersion?: string;
  preflightRefreshKey?: number;
  dirty?: boolean;
  disabled?: boolean;
  onPublished?: () => void | Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  onEditArticle?: (checkKey: 'article' | 'daily_report') => void;
  onReviewContent?: () => void;
  onArticleRepaired?: (article: ArticleRow) => void | Promise<void>;
}

const CHECK_LABELS: Record<PublishPreflightSeverity, string> = {
  ok: '通过',
  warning: '警告',
  blocking: '阻断',
};

const STAGE_LABELS: Record<string, string> = {
  preflight: '预检',
  publish_lock: '发布锁',
  wechat_publisher: '发布器',
  cover_generation: '封面',
  format: '排版',
  wechat_draft: '草稿箱',
  article_update: '状态更新',
};

function severityVariant(severity: PublishPreflightSeverity) {
  if (severity === 'blocking') return 'destructive' as const;
  if (severity === 'warning') return 'secondary' as const;
  return 'default' as const;
}

function statusVariant(status: PublishHistoryRow['status']) {
  return status === 'success' ? ('default' as const) : ('destructive' as const);
}

function modeLabel(mode: PublishHistoryRow['mode']) {
  return mode === 'dry_run' ? 'Dry-run' : '发布';
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function summarizeChecks(preflight: PublishPreflightResult | null): string {
  if (!preflight) return '未检查';
  if (preflight.blockers.length > 0) return `${preflight.blockers.length} 项阻断`;
  if (preflight.warnings.length > 0) return `${preflight.warnings.length} 项警告`;
  return '可发布';
}

function errorMessage(value: unknown, fallback: string): string {
  return value instanceof ApiClientError ? value.message : fallback;
}

export function WechatPublishControl({
  articleId,
  articleUpdatedAt,
  articleVersion,
  preflightRefreshKey = 0,
  dirty = false,
  disabled = false,
  onPublished,
  onBusyChange,
  onEditArticle,
  onReviewContent,
  onArticleRepaired,
}: WechatPublishControlProps) {
  const [preflight, setPreflight] = useState<PublishPreflightResult | null>(null);
  const [history, setHistory] = useState<PublishHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningDryRun, setRunningDryRun] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [repairingDailyReport, setRepairingDailyReport] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mountedRef = useRef(false);
  const preflightSeqRef = useRef(0);
  const historySeqRef = useRef(0);
  const revisionRef = useRef(articleUpdatedAt);

  const load = useCallback(async (
    { preserveError = false }: { preserveError?: boolean } = {},
  ) => {
    const requestSeq = ++preflightSeqRef.current;
    const historySeq = ++historySeqRef.current;
    const revision = articleUpdatedAt;
    setLoading(true);
    if (!preserveError) setError(null);
    const [preflightResult, historyResult] = await Promise.allSettled([
      apiGet<PublishPreflightResult>(`/api/articles/${articleId}/publish/wechat/preflight`),
      apiGet<PublishHistoryResponse>(`/api/articles/${articleId}/publish-history?limit=5`),
    ]);

    const preflightCurrent =
      mountedRef.current &&
      requestSeq === preflightSeqRef.current &&
      revision === revisionRef.current;
    const historyCurrent = mountedRef.current && historySeq === historySeqRef.current;

    if (preflightCurrent) {
      if (preflightResult.status === 'fulfilled') {
        setPreflight(preflightResult.value);
      } else {
        setPreflight(null);
        setError(errorMessage(preflightResult.reason, '发布状态加载失败'));
      }
      setLoading(false);
    }

    if (historyCurrent) {
      if (historyResult.status === 'fulfilled') {
        setHistory(historyResult.value.items);
      } else if (preflightResult.status === 'fulfilled' && !preserveError) {
        setError(errorMessage(historyResult.reason, '发布历史加载失败'));
      }
    }
  }, [articleId, articleUpdatedAt]);

  const loadHistory = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    const requestSeq = ++historySeqRef.current;
    try {
      const nextHistory = await apiGet<PublishHistoryResponse>(
        `/api/articles/${articleId}/publish-history?limit=5`,
      );
      if (!mountedRef.current || requestSeq !== historySeqRef.current) return;
      setHistory(nextHistory.items);
    } catch (e) {
      if (silent) return;
      if (!mountedRef.current || requestSeq !== historySeqRef.current) return;
      setError(errorMessage(e, '发布历史加载失败'));
    }
  }, [articleId]);

  useEffect(() => {
    mountedRef.current = true;
    revisionRef.current = articleUpdatedAt;
    preflightSeqRef.current += 1;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      mountedRef.current = false;
      preflightSeqRef.current += 1;
      historySeqRef.current += 1;
    };
  }, [articleUpdatedAt, load, preflightRefreshKey]);

  const canApplyOperationResult = (revision: string) =>
    mountedRef.current && revision === revisionRef.current;

  const busy = loading || runningDryRun || publishing || repairingDailyReport || disabled;
  const operationBusy = runningDryRun || publishing || repairingDailyReport;
  const canPublish = !!preflight?.canPublish && !dirty && !busy;

  useEffect(() => {
    onBusyChange?.(operationBusy);
    return () => {
      if (operationBusy) onBusyChange?.(false);
    };
  }, [onBusyChange, operationBusy]);

  const status = useMemo(() => {
    if (loading) return { label: '检查中', variant: 'secondary' as const };
    if (dirty) return { label: '待保存', variant: 'secondary' as const };
    if (!preflight) return { label: '未检查', variant: 'secondary' as const };
    if (preflight.blockers.length > 0) return { label: '不可发布', variant: 'destructive' as const };
    if (preflight.warnings.length > 0) return { label: '可发布，有警告', variant: 'secondary' as const };
    return { label: '可发布', variant: 'default' as const };
  }, [dirty, loading, preflight]);
  const formatterContext = useMemo(() => getFormatterPreflightContext(preflight), [preflight]);

  const runDryRun = async () => {
    if (dirty || runningDryRun || publishing) return;
    const operationRevision = revisionRef.current;
    setRunningDryRun(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<DryRunResponse>('/api/publish/wechat', {
        articleId,
        dryRun: true,
      });
      if (canApplyOperationResult(operationRevision)) {
        setPreflight(result.preflight);
        setNotice(result.preflight.canPublish ? 'Dry-run 通过' : result.preflight.summary);
      }
      await loadHistory({ silent: true });
    } catch (e) {
      if (canApplyOperationResult(operationRevision)) {
        setError(errorMessage(e, 'Dry-run 失败'));
      }
      await loadHistory({ silent: true });
    } finally {
      if (mountedRef.current) setRunningDryRun(false);
    }
  };

  const publish = async () => {
    if (!canPublish) return;
    const operationRevision = revisionRef.current;
    setPublishing(true);
    setDialogOpen(false);
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<PublishResponse>('/api/publish/wechat', { articleId });
      if (canApplyOperationResult(operationRevision)) {
        setPreflight(result.preflight);
        setNotice(`已推送到草稿箱，正文图片 ${result.imageStats.replaced} 成功 ${result.imageStats.failed} 失败`);
      }
      await loadHistory({ silent: true });
      await onPublished?.();
    } catch (e) {
      if (canApplyOperationResult(operationRevision)) {
        setError(errorMessage(e, '发布失败'));
      }
      await load({ preserveError: true });
    } finally {
      if (mountedRef.current) setPublishing(false);
    }
  };

  const repairDailyReport = async () => {
    if (dirty || busy) return;
    if (!articleVersion) {
      setError('文章版本信息缺失，请刷新页面后重试');
      return;
    }
    const operationRevision = revisionRef.current;
    setRepairingDailyReport(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<DailyReportRepairResponse>(
        `/api/articles/${articleId}/repair/daily-report`,
        { expectedVersion: articleVersion },
      );
      if (canApplyOperationResult(operationRevision)) {
        setNotice(
          result.changed
            ? `已自动修复日报结构${result.fixed.length ? `（${result.fixed.length} 项）` : ''}`
            : '日报结构已符合规范',
        );
      }
      if (onArticleRepaired) {
        await onArticleRepaired(result.article);
      } else {
        await load();
      }
    } catch (e) {
      if (canApplyOperationResult(operationRevision)) {
        setError(errorMessage(e, '日报自动修复失败'));
      }
    } finally {
      if (mountedRef.current) setRepairingDailyReport(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>微信公众号发布</CardTitle>
            <Badge variant={status.variant}>{status.label}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {dirty ? '保存后可重新预检' : preflight?.summary ?? '读取发布状态'}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end">
          <WechatDraftLink />
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={busy}>
            <RefreshCw className={loading ? 'animate-spin' : ''} />
            刷新
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={runDryRun} disabled={dirty || busy}>
            {runningDryRun ? <LoaderCircle className="animate-spin" /> : <FlaskConical />}
            Dry-run
          </Button>
          <Button type="button" size="sm" onClick={() => setDialogOpen(true)} disabled={!canPublish}>
            {publishing ? <LoaderCircle className="animate-spin" /> : <Send />}
            发布
          </Button>
        </div>
      </CardHeader>

      <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.7fr)]">
        <div className="space-y-3">
          {(error || notice) && (
            <div
              className={
                error
                  ? 'rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive'
                  : 'rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground'
              }
              role={error ? 'alert' : 'status'}
            >
              {error ?? notice}
            </div>
          )}

          <div className="space-y-2">
            {loading && !preflight ? (
              <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                正在读取预检结果
              </p>
            ) : preflight ? (
              preflight.checks.map((check) => (
                <PreflightCheckRow
                  key={check.key}
                  check={check}
                  onEditArticle={onEditArticle}
                  onReviewContent={onReviewContent}
                  onRepairDailyReport={repairDailyReport}
                  repairingDailyReport={repairingDailyReport}
                  repairDisabled={dirty || busy}
                />
              ))
            ) : (
              <p className="text-sm text-muted-foreground">暂无预检结果。</p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">最近记录</p>
            <Badge variant="outline">{history.length}</Badge>
          </div>
          {history.length === 0 ? (
            <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">暂无发布记录。</p>
          ) : (
            <div className="space-y-2">
              {history.map((item) => (
                <HistoryRow key={item.id} item={item} />
              ))}
            </div>
          )}
        </div>
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>发布到公众号草稿箱</DialogTitle>
            <DialogDescription>
              {preflight ? `${summarizeChecks(preflight)} · ${preflight.summary}` : '发布前将使用最近一次预检结果'}
            </DialogDescription>
          </DialogHeader>
          {preflight?.warnings.length ? (
            <div className="space-y-2 rounded-md border p-3 text-sm">
              {preflight.warnings.map((warning) => (
                <p key={warning} className="flex items-start gap-2 text-muted-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span className="min-w-0 break-words">{warning}</span>
                </p>
              ))}
            </div>
          ) : null}
          {formatterContext ? <FormatterContextPanel context={formatterContext} /> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button type="button" onClick={publish} disabled={!canPublish}>
              {publishing ? <LoaderCircle className="animate-spin" /> : <Send />}
              确认发布
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

const SETTINGS_ACTIONS: Partial<
  Record<PublishPreflightCheck['key'], { href: string; label: string }>
> = {
  wechat_config: { href: '/settings#wx-appid', label: '去配置公众号' },
  formatter: { href: '/settings#wx-format-script', label: '去配置排版器' },
  cover: { href: '/settings#img-key', label: '去配置封面生成' },
};

function PreflightCheckRow({
  check,
  onEditArticle,
  onReviewContent,
  onRepairDailyReport,
  repairingDailyReport,
  repairDisabled,
}: {
  check: PublishPreflightCheck;
  onEditArticle?: (checkKey: 'article' | 'daily_report') => void;
  onReviewContent?: () => void;
  onRepairDailyReport?: () => void;
  repairingDailyReport?: boolean;
  repairDisabled?: boolean;
}) {
  const settingsAction = SETTINGS_ACTIONS[check.key];
  const isArticleAction = check.key === 'article';
  const isDailyReportAction = check.key === 'daily_report';
  const isContentQualityAction = check.key === 'content_quality';

  return (
    <div className="flex min-w-0 items-start gap-3 rounded-md border px-3 py-2">
      <CheckIcon severity={check.severity} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">{check.label}</p>
          <Badge variant={severityVariant(check.severity)}>{CHECK_LABELS[check.severity]}</Badge>
        </div>
        <p className="mt-1 break-words text-sm text-muted-foreground">{check.message}</p>
        {check.action && <p className="mt-1 break-words text-xs text-muted-foreground">{check.action}</p>}
        {isContentQualityAction ? (
          <div className="mt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onReviewContent}
              disabled={!onReviewContent}
            >
              查看审校
              <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
        ) : null}
        {check.severity === 'blocking' && (isArticleAction || isDailyReportAction || settingsAction) ? (
          <div className="mt-2">
            {isDailyReportAction ? (
              <Button
                type="button"
                size="sm"
                onClick={onRepairDailyReport}
                disabled={!onRepairDailyReport || repairDisabled}
              >
                {repairingDailyReport ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <WandSparkles />
                )}
                {repairingDailyReport ? '自动修复中' : '自动修复并保存'}
              </Button>
            ) : isArticleAction ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onEditArticle?.(check.key as 'article' | 'daily_report')}
                disabled={!onEditArticle}
              >
                编辑文章
                <ArrowRight data-icon="inline-end" />
              </Button>
            ) : settingsAction ? (
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href={settingsAction.href} />}
              >
                {settingsAction.label}
                <ArrowRight data-icon="inline-end" />
              </Button>
            ) : null}
          </div>
        ) : null}
        {check.context?.formatter ? (
          <FormatterContextDetails context={check.context.formatter} />
        ) : null}
      </div>
    </div>
  );
}

function FormatterContextDetails({ context }: { context: FormatterPreflightContext }) {
  return (
    <div className="mt-2 grid gap-1 rounded-md bg-muted/50 px-2 py-2 text-xs text-muted-foreground sm:grid-cols-[auto_minmax(0,1fr)]">
      <span className="inline-flex items-center gap-1 font-medium text-foreground">
        <FileCode2 className="h-3.5 w-3.5" />
        {context.required ? '发布前将调用排版器' : '无需调用排版器'}
      </span>
      <span className="min-w-0 break-all">
        来源：{formatterSourceLabel(context.source)} · 路径：{context.scriptPath || '未解析'}
      </span>
    </div>
  );
}

function FormatterContextPanel({ context }: { context: FormatterPreflightContext }) {
  return (
    <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
      <p className="inline-flex items-center gap-2 font-medium">
        <FileCode2 className="h-4 w-4" />
        本地排版器
      </p>
      <p className="mt-1 break-all text-muted-foreground">
        {context.required ? '本次发布会先转换 Markdown。' : '本次发布无需转换。'}
        来源：{formatterSourceLabel(context.source)}；路径：{context.scriptPath || '未解析'}。
      </p>
    </div>
  );
}

function CheckIcon({ severity }: { severity: PublishPreflightSeverity }) {
  if (severity === 'blocking') {
    return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />;
  }
  if (severity === 'warning') {
    return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />;
  }
  return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />;
}

function HistoryRow({ item }: { item: PublishHistoryRow }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge variant={statusVariant(item.status)}>{item.status === 'success' ? '成功' : '失败'}</Badge>
        <Badge variant="outline">{modeLabel(item.mode)}</Badge>
        {item.stage && <span className="text-xs text-muted-foreground">{STAGE_LABELS[item.stage] ?? item.stage}</span>}
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Clock3 className="h-3 w-3" />
          {formatDate(item.created_at)}
        </span>
      </div>
      {item.error_message && (
        <p className="mt-1 break-words text-xs text-destructive">{item.error_message}</p>
      )}
      {item.media_id && (
        <p className="mt-1 truncate text-xs text-muted-foreground">media_id: {item.media_id}</p>
      )}
      {item.duration_ms != null && (
        <p className="mt-1 text-xs text-muted-foreground">{item.duration_ms} ms</p>
      )}
    </div>
  );
}

function WechatDraftLink() {
  return (
    <a
      href="https://mp.weixin.qq.com"
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      <ShieldCheck className="h-4 w-4" />
      公众号后台
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}
