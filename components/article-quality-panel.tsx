'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSearch2,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import { apiGet, apiPatch, apiPost, ApiClientError } from '@/lib/client/api';
import type { ArticleRow } from '@/lib/db/types';
import type { FactFixMode, FactFixSuggestion } from '@/lib/agents/factFixer';
import type {
  QualityFinding as ArticleQualityFinding,
  QualityReviewSnapshot as ArticleQualitySnapshot,
  QualityReviewState as ArticleQualityState,
  QualitySourceView as ArticleQualitySource,
} from '@/lib/quality/types';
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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type ArticleQualityResolution = ArticleQualitySnapshot['resolutions'][number];

export interface ArticleQualityPanelProps {
  articleId: number;
  articleUpdatedAt: string;
  articleVersion?: string;
  dirty?: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onReviewUpdated?: () => void | Promise<void>;
  /** 应用修正后回传更新过的文章，供父页刷新编辑器与版本。 */
  onArticleUpdated?: (article: ArticleRow) => void;
  /** 无法自动定位、需人工修改时触发，跳到正文编辑区。 */
  onManualEdit?: () => void;
}

const FIX_MODE_LABEL: Record<FactFixMode, string> = {
  correct: '按来源修正',
  drop: '删除此表述',
};

const STATE_META: Record<
  ArticleQualityState,
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  missing: { label: '未审校', variant: 'outline' },
  running: { label: '审校中', variant: 'secondary' },
  passed: { label: '已通过', variant: 'default' },
  warning: { label: '有警告', variant: 'secondary' },
  needs_review: { label: '待处理', variant: 'destructive' },
  approved: { label: '已人工放行', variant: 'secondary' },
  failed: { label: '审校失败', variant: 'destructive' },
  stale: { label: '结果已过期', variant: 'destructive' },
};

const FINDING_STATUS_LABELS: Record<string, string> = {
  supported: '有来源支持',
  unsupported: '缺少来源支持',
  contradicted: '与来源冲突',
  uncertain: '无法确认',
  opinion: '观点判断',
};

const SEVERITY_LABELS: Record<string, string> = {
  blocking: '阻断',
  warning: '警告',
};

function errorMessage(value: unknown, fallback: string): string {
  return value instanceof ApiClientError ? value.message : fallback;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function isSafeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function latestResolutions(
  resolutions: ArticleQualityResolution[],
): Map<string, ArticleQualityResolution> {
  const latest = new Map<string, ArticleQualityResolution>();
  for (const resolution of resolutions) {
    const current = latest.get(resolution.finding_id);
    if (!current) {
      latest.set(resolution.finding_id, resolution);
      continue;
    }
    const currentTime = Date.parse(current.created_at);
    const nextTime = Date.parse(resolution.created_at);
    const laterByTime =
      Number.isFinite(nextTime) && (!Number.isFinite(currentTime) || nextTime > currentTime);
    const sameTime =
      (Number.isFinite(nextTime) && nextTime === currentTime) ||
      (!Number.isFinite(nextTime) && !Number.isFinite(currentTime));
    if (laterByTime || (sameTime && resolution.id > current.id)) {
      latest.set(resolution.finding_id, resolution);
    }
  }
  return latest;
}

function sortFindings(
  findings: ArticleQualityFinding[],
  resolutions: Map<string, ArticleQualityResolution>,
): ArticleQualityFinding[] {
  return [...findings].sort((a, b) => {
    const severity = Number(b.severity === 'blocking') - Number(a.severity === 'blocking');
    if (severity !== 0) return severity;
    const aAccepted = resolutions.get(a.id)?.decision === 'accepted';
    const bAccepted = resolutions.get(b.id)?.decision === 'accepted';
    if (aAccepted !== bAccepted) return aAccepted ? 1 : -1;
    return a.id.localeCompare(b.id);
  });
}

function stateSummary(snapshot: ArticleQualitySnapshot | null): string {
  if (!snapshot) return '正在读取审校状态';
  if (snapshot.review?.summary) return snapshot.review.summary;
  switch (snapshot.state) {
    case 'missing':
      return '尚无可用审校结果';
    case 'running':
      return '正在核对文章中的事实主张';
    case 'passed':
      return '事实审校已通过';
    case 'warning':
      return '存在建议确认的事实主张';
    case 'needs_review':
      return '存在发布前必须处理的事实风险';
    case 'approved':
      return '阻断风险已由人工确认并放行';
    case 'failed':
      return '本次事实审校未能完成';
    case 'stale':
      return '文章内容已变化，需要重新审校';
  }
}

export function ArticleQualityPanel({
  articleId,
  articleUpdatedAt,
  articleVersion,
  dirty = false,
  disabled = false,
  onBusyChange,
  onReviewUpdated,
  onArticleUpdated,
  onManualEdit,
}: ArticleQualityPanelProps) {
  const [snapshot, setSnapshot] = useState<ArticleQualitySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionDialog, setResolutionDialog] = useState<{
    finding: ArticleQualityFinding;
    accepted: boolean;
  } | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [fixDialog, setFixDialog] = useState<{
    finding: ArticleQualityFinding;
    mode: FactFixMode;
    loading: boolean;
    applying: boolean;
    suggestion: FactFixSuggestion | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mountedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const revisionRef = useRef(articleUpdatedAt);

  const load = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}): Promise<ArticleQualitySnapshot | null> => {
      const requestSeq = ++requestSeqRef.current;
      const revision = articleUpdatedAt;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const result = await apiGet<ArticleQualitySnapshot>(
          `/api/articles/${articleId}/quality-review`,
        );
        if (
          !mountedRef.current ||
          requestSeq !== requestSeqRef.current ||
          revision !== revisionRef.current
        ) {
          return null;
        }
        setSnapshot(result);
        return result;
      } catch (e) {
        if (
          mountedRef.current &&
          requestSeq === requestSeqRef.current &&
          revision === revisionRef.current
        ) {
          setError(errorMessage(e, '审校状态加载失败'));
        }
        return null;
      } finally {
        if (!silent && mountedRef.current && requestSeq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [articleId, articleUpdatedAt],
  );

  useEffect(() => {
    mountedRef.current = true;
    revisionRef.current = articleUpdatedAt;
    requestSeqRef.current += 1;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setSnapshot(null);
        setNotice(null);
        void load();
      }
    });
    return () => {
      cancelled = true;
      mountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, [articleUpdatedAt, load]);

  useEffect(() => {
    if (snapshot?.state !== 'running' || running) return;
    let cancelled = false;
    let timer: number | undefined;
    const poll = async () => {
      const next = await load({ silent: true });
      if (cancelled) return;
      if (next?.state === 'running' || !next) {
        timer = window.setTimeout(poll, 2000);
      } else {
        void onReviewUpdated?.();
      }
    };
    timer = window.setTimeout(poll, 2000);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [load, onReviewUpdated, running, snapshot?.state]);

  const fixBusy = fixDialog?.loading === true || fixDialog?.applying === true;
  const operationBusy =
    running || resolvingId !== null || fixBusy || snapshot?.state === 'running';
  useEffect(() => {
    onBusyChange?.(operationBusy);
    return () => {
      if (operationBusy) onBusyChange?.(false);
    };
  }, [onBusyChange, operationBusy]);

  const resolutionByFinding = useMemo(
    () => latestResolutions(snapshot?.resolutions ?? []),
    [snapshot?.resolutions],
  );
  const findings = useMemo(
    () => sortFindings(snapshot?.review?.findings ?? [], resolutionByFinding),
    [resolutionByFinding, snapshot?.review?.findings],
  );
  const sourceById = useMemo(
    () => new Map((snapshot?.review?.sources ?? []).map((source) => [source.id, source])),
    [snapshot?.review?.sources],
  );
  const unresolvedBlockingCount = findings.filter(
    (finding) =>
      finding.severity === 'blocking' &&
      resolutionByFinding.get(finding.id)?.decision !== 'accepted',
  ).length;
  const acceptedCount = [...resolutionByFinding.values()].filter(
    (resolution) => resolution.decision === 'accepted',
  ).length;
  const displayState = snapshot?.state ?? 'missing';
  const status = dirty
    ? { label: '待保存', variant: 'secondary' as const }
    : STATE_META[displayState];
  const canRun = !dirty && !disabled && !operationBusy && !!articleVersion;

  const runReview = async () => {
    if (!canRun || !articleVersion) return;
    const operationRevision = revisionRef.current;
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<ArticleQualitySnapshot>(
        `/api/articles/${articleId}/quality-review`,
        { expectedVersion: articleVersion },
      );
      if (!mountedRef.current || operationRevision !== revisionRef.current) return;
      setSnapshot(result);
      setNotice(result.state === 'running' ? '审校任务已开始' : '审校已完成');
      if (result.state !== 'running') await onReviewUpdated?.();
    } catch (e) {
      if (mountedRef.current && operationRevision === revisionRef.current) {
        setError(errorMessage(e, '事实审校失败'));
        const next = await load({ silent: true });
        if (next && next.state !== 'running') await onReviewUpdated?.();
      }
    } finally {
      if (mountedRef.current) setRunning(false);
    }
  };

  const openResolution = (finding: ArticleQualityFinding, accepted: boolean) => {
    setResolutionDialog({ finding, accepted });
    setResolutionNote('');
    setError(null);
  };

  const resolveFinding = async () => {
    const review = snapshot?.review;
    const dialog = resolutionDialog;
    const note = resolutionNote.trim();
    if (!review || !dialog || !note || resolvingId) return;
    const operationRevision = revisionRef.current;
    setResolvingId(dialog.finding.id);
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<ArticleQualitySnapshot>(
        `/api/articles/${articleId}/quality-review/resolve`,
        {
          reviewId: review.id,
          findingId: dialog.finding.id,
          accepted: dialog.accepted,
          note,
          expectedContentHash: review.content_hash,
        },
      );
      if (!mountedRef.current || operationRevision !== revisionRef.current) return;
      setSnapshot(result);
      setResolutionDialog(null);
      setResolutionNote('');
      setNotice(dialog.accepted ? '已记录风险接受说明' : '问题已重新打开');
      await onReviewUpdated?.();
    } catch (e) {
      if (mountedRef.current && operationRevision === revisionRef.current) {
        setError(errorMessage(e, dialog.accepted ? '接受风险失败' : '重新打开失败'));
        const next = await load({ silent: true });
        if (next) await onReviewUpdated?.();
      }
    } finally {
      if (mountedRef.current) setResolvingId(null);
    }
  };

  const openFix = async (finding: ArticleQualityFinding, mode: FactFixMode) => {
    const currentReview = snapshot?.review;
    if (!currentReview || operationBusy) return;
    const operationRevision = revisionRef.current;
    setFixDialog({ finding, mode, loading: true, applying: false, suggestion: null });
    setError(null);
    setNotice(null);
    try {
      const suggestion = await apiPost<FactFixSuggestion>(
        `/api/articles/${articleId}/quality-review/fix`,
        {
          reviewId: currentReview.id,
          findingId: finding.id,
          mode,
          expectedContentHash: currentReview.content_hash,
        },
      );
      if (!mountedRef.current || operationRevision !== revisionRef.current) return;
      setFixDialog((prev) =>
        prev && prev.finding.id === finding.id ? { ...prev, loading: false, suggestion } : prev,
      );
    } catch (e) {
      if (mountedRef.current && operationRevision === revisionRef.current) {
        setFixDialog(null);
        setError(errorMessage(e, '生成修正建议失败'));
      }
    }
  };

  const applyFix = async () => {
    const dialog = fixDialog;
    const suggestion = dialog?.suggestion;
    if (!dialog || !suggestion?.found || suggestion.patchedContent == null || dialog.applying) return;
    const operationRevision = revisionRef.current;
    setFixDialog({ ...dialog, applying: true });
    setError(null);
    try {
      const updated = await apiPatch<ArticleRow>(`/api/articles/${articleId}`, {
        content: suggestion.patchedContent,
      });
      if (!mountedRef.current || operationRevision !== revisionRef.current) return;
      setFixDialog(null);
      setNotice('已按建议修改正文，请重新运行审校确认');
      onArticleUpdated?.(updated);
    } catch (e) {
      if (mountedRef.current && operationRevision === revisionRef.current) {
        setError(errorMessage(e, '应用修正失败'));
        setFixDialog((prev) => (prev ? { ...prev, applying: false } : prev));
      }
    }
  };

  const review = snapshot?.review;
  const resolvingCurrent =
    resolutionDialog != null && resolvingId === resolutionDialog.finding.id;
  const resolutionAllowed =
    !!review && !dirty && !disabled && !running && !['running', 'failed', 'stale'].includes(displayState);

  return (
    <Card id="article-quality-review" tabIndex={-1} className="scroll-mt-4 outline-none">
      <CardHeader className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>文章事实审校</CardTitle>
            <Badge variant={status.variant}>{status.label}</Badge>
            {review && findings.length > 0 ? (
              <span className="text-xs text-muted-foreground">
                {unresolvedBlockingCount} 项阻断 · {acceptedCount} 项人工放行
              </span>
            ) : null}
          </div>
          <p className="break-words text-sm text-muted-foreground">
            {dirty ? '正文有未保存修改' : stateSummary(snapshot)}
          </p>
          {review ? (
            <p className="text-xs text-muted-foreground">
              {formatDate(review.completed_at ?? review.started_at)}
              {review.sources.length > 0 ? ` · ${review.sources.length} 个来源` : ''}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading || operationBusy || disabled}
          >
            <RefreshCw className={loading ? 'animate-spin' : ''} />
            刷新
          </Button>
          <Button type="button" size="sm" onClick={runReview} disabled={!canRun}>
            {running || displayState === 'running' ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <FileSearch2 />
            )}
            {running || displayState === 'running'
              ? '审校中'
              : review
                ? '重新审校'
                : '运行审校'}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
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

        {dirty ? (
          <p className="inline-flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            保存文章后才能运行审校。
          </p>
        ) : !articleVersion ? (
          <p className="text-sm text-destructive">文章版本信息缺失，请刷新页面后重试。</p>
        ) : null}

        {loading && !snapshot ? (
          <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            正在读取审校结果
          </p>
        ) : findings.length > 0 ? (
          <div className="space-y-2">
            {findings.map((finding) => {
              const resolution = resolutionByFinding.get(finding.id);
              const accepted = resolution?.decision === 'accepted';
              const sources = finding.sourceIds.map((id) => ({ id, source: sourceById.get(id) }));
              return (
                <FindingRow
                  key={finding.id}
                  finding={finding}
                  sources={sources}
                  resolution={resolution}
                  accepted={accepted}
                  disabled={!resolutionAllowed || operationBusy}
                  resolving={resolvingId === finding.id}
                  onResolve={() => openResolution(finding, !accepted)}
                  onFix={(mode) => void openFix(finding, mode)}
                />
              );
            })}
          </div>
        ) : review && displayState !== 'running' && displayState !== 'failed' ? (
          <div className="flex items-start gap-2 rounded-md border px-3 py-3 text-sm">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>本次审校未发现需要逐项处理的问题。</span>
          </div>
        ) : displayState === 'running' ? (
          <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            正在核对事实主张，结果会自动刷新
          </p>
        ) : displayState === 'failed' ? (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 px-3 py-3 text-sm text-destructive">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{review?.error_message ?? review?.summary ?? '审校未完成，请重新运行。'}</span>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">运行审校后将在此显示事实主张与证据。</p>
        )}
      </CardContent>

      <Dialog
        open={resolutionDialog !== null}
        onOpenChange={(open) => {
          if (!open && !resolvingCurrent) {
            setResolutionDialog(null);
            setResolutionNote('');
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{resolutionDialog?.accepted ? '接受此项风险' : '重新打开此项问题'}</DialogTitle>
            <DialogDescription className="break-words">
              {resolutionDialog?.finding.claim}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="quality-resolution-note">处理备注</Label>
            <Textarea
              id="quality-resolution-note"
              value={resolutionNote}
              onChange={(event) => setResolutionNote(event.target.value)}
              placeholder={
                resolutionDialog?.accepted
                  ? '说明接受风险的判断依据和发布考虑'
                  : '说明重新核查的原因'
              }
              className="min-h-24"
              aria-invalid={resolutionNote.length > 0 && resolutionNote.trim().length < 3}
              disabled={resolvingCurrent}
              autoFocus
            />
            <p className="text-xs text-muted-foreground">至少 3 个字符，将保留在审校记录中。</p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setResolutionDialog(null)}
              disabled={resolvingCurrent}
            >
              取消
            </Button>
            <Button
              type="button"
              variant={resolutionDialog?.accepted ? 'destructive' : 'default'}
              onClick={resolveFinding}
              disabled={resolutionNote.trim().length < 3 || resolvingCurrent}
            >
              {resolvingCurrent ? <LoaderCircle className="animate-spin" /> : null}
              {resolutionDialog?.accepted ? '确认接受风险' : '确认重新打开'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={fixDialog !== null}
        onOpenChange={(open) => {
          if (!open && !fixBusy) setFixDialog(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {fixDialog ? FIX_MODE_LABEL[fixDialog.mode] : '修正'}
            </DialogTitle>
            <DialogDescription className="break-words">
              {fixDialog?.finding.claim}
            </DialogDescription>
          </DialogHeader>
          {fixDialog?.loading ? (
            <p className="inline-flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              正在生成修正建议
            </p>
          ) : fixDialog?.suggestion?.found ? (
            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">原文</p>
                <p className="break-words rounded-md border border-destructive/30 bg-destructive/[0.04] px-3 py-2 line-through decoration-destructive/50">
                  {fixDialog.suggestion.originalText}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">
                  {fixDialog.suggestion.revisedText.trim() ? '改为' : '删除后'}
                </p>
                <p className="break-words rounded-md border border-emerald-500/30 bg-emerald-500/[0.06] px-3 py-2">
                  {fixDialog.suggestion.revisedText.trim() || '（整段删除）'}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">{fixDialog.suggestion.explanation}</p>
            </div>
          ) : fixDialog?.suggestion ? (
            <div className="space-y-2 text-sm">
              <p className="inline-flex items-center gap-2 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                无法在正文中自动定位这处表述，请手动修改。
              </p>
              {fixDialog.suggestion.revisedText.trim() ? (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">建议改为</p>
                  <p className="break-words rounded-md border px-3 py-2">
                    {fixDialog.suggestion.revisedText}
                  </p>
                </div>
              ) : null}
              <p className="text-xs text-muted-foreground">{fixDialog.suggestion.explanation}</p>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setFixDialog(null)}
              disabled={fixBusy}
            >
              取消
            </Button>
            {fixDialog?.suggestion?.found ? (
              <Button type="button" onClick={applyFix} disabled={fixBusy}>
                {fixDialog.applying ? <LoaderCircle className="animate-spin" /> : null}
                应用并修改正文
              </Button>
            ) : fixDialog?.suggestion ? (
              <Button
                type="button"
                onClick={() => {
                  setFixDialog(null);
                  onManualEdit?.();
                }}
              >
                去正文手动修改
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function FindingRow({
  finding,
  sources,
  resolution,
  accepted,
  disabled,
  resolving,
  onResolve,
  onFix,
}: {
  finding: ArticleQualityFinding;
  sources: { id: string; source?: ArticleQualitySource }[];
  resolution?: ArticleQualityResolution;
  accepted: boolean;
  disabled: boolean;
  resolving: boolean;
  onResolve: () => void;
  onFix: (mode: FactFixMode) => void;
}) {
  const blocking = finding.severity === 'blocking';
  // contradicted 有正确值可依来源改；unsupported/uncertain 通常应删除或软化。
  const canCorrect = finding.status === 'contradicted' || finding.status === 'supported';
  const showFix = blocking && !accepted;
  return (
    <div
      className={`min-w-0 rounded-md border px-3 py-3 ${
        blocking && !accepted ? 'border-destructive/40 bg-destructive/[0.025]' : ''
      }`}
    >
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={blocking && !accepted ? 'destructive' : 'secondary'}>
              {SEVERITY_LABELS[finding.severity] ?? finding.severity}
            </Badge>
            <Badge variant="outline">
              {FINDING_STATUS_LABELS[finding.status] ?? finding.status}
            </Badge>
            {accepted ? <Badge variant="outline">已接受风险</Badge> : null}
          </div>
          <p className="break-words text-sm font-medium">{finding.claim}</p>
          <p className="break-words text-sm text-muted-foreground">{finding.explanation}</p>
        </div>
        {blocking ? (
          <div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-col sm:items-end">
            {showFix ? (
              <div className="flex flex-wrap gap-2">
                {canCorrect ? (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => onFix('correct')}
                    disabled={disabled}
                  >
                    <Wrench />
                    {FIX_MODE_LABEL.correct}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onFix('drop')}
                  disabled={disabled}
                >
                  <Trash2 />
                  {FIX_MODE_LABEL.drop}
                </Button>
              </div>
            ) : null}
            <Button
              type="button"
              variant={accepted ? 'outline' : 'ghost'}
              size="sm"
              onClick={onResolve}
              disabled={disabled}
            >
              {resolving ? (
                <LoaderCircle className="animate-spin" />
              ) : accepted ? (
                <RotateCcw />
              ) : (
                <ShieldAlert />
              )}
              {accepted ? '重新打开' : '接受风险'}
            </Button>
          </div>
        ) : null}
      </div>

      {resolution ? (
        <div className="mt-3 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">
            {accepted ? '人工放行备注' : '重新打开备注'} · {formatDate(resolution.created_at)}
          </p>
          <p className="mt-1 break-words whitespace-pre-wrap">{resolution.note}</p>
        </div>
      ) : null}

      <details className="mt-3 rounded-md bg-muted/40 px-3 py-2 text-sm">
        <summary className="cursor-pointer select-none font-medium">
          证据与来源（{sources.length}）
        </summary>
        <div className="mt-3 space-y-3">
          {finding.evidenceQuote ? (
            <blockquote className="break-words border-l-2 pl-3 text-sm text-muted-foreground">
              {finding.evidenceQuote}
            </blockquote>
          ) : (
            <p className="text-sm text-muted-foreground">未提供直接证据摘录。</p>
          )}
          {sources.length > 0 ? (
            <div className="space-y-2">
              {sources.map(({ id, source }) =>
                source ? (
                  <SourceRow key={id} source={source} />
                ) : (
                  <p key={id} className="break-all text-xs text-muted-foreground">
                    来源 {id} 未包含在当前证据包中
                  </p>
                ),
              )}
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}

function SourceRow({ source }: { source: ArticleQualitySource }) {
  const fetchLabel =
    source.fetchStatus === 'fetched'
      ? '已抓取'
      : source.fetchStatus === 'fallback'
        ? '摘要来源'
        : '抓取失败';
  return (
    <div className="border-t pt-2 first:border-t-0 first:pt-0">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 break-words text-sm font-medium">{source.title || source.url}</p>
        <Badge variant={source.fetchStatus === 'failed' ? 'destructive' : 'outline'}>
          {fetchLabel}
        </Badge>
        {isSafeHttpUrl(source.url) ? (
          <a
            href={source.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            查看来源
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>
      {source.publisher || source.fetchedAt ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {[source.publisher, formatDate(source.fetchedAt)].filter(Boolean).join(' · ')}
        </p>
      ) : null}
      {source.excerpt ? (
        <p className="mt-1 break-words text-xs text-muted-foreground">{source.excerpt}</p>
      ) : null}
    </div>
  );
}
