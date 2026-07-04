'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ArticleVariantRow } from '@/lib/db/types';
import { apiGet, apiPost, apiPatch, apiDelete, ApiClientError } from '@/lib/client/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

interface RewritePreview {
  title: string;
  content: string;
  summary: string;
}

export interface VariantPanelProps {
  articleId: number;
}

export function VariantPanel({ articleId }: VariantPanelProps) {
  const [variants, setVariants] = useState<ArticleVariantRow[]>([]);
  const [rewriting, setRewriting] = useState(false);
  const [preview, setPreview] = useState<RewritePreview | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<ArticleVariantRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setVariants(await apiGet<ArticleVariantRow[]>(`/api/articles/${articleId}/variants`));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载改写版本失败');
    }
  }, [articleId]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const rewrite = async () => {
    setRewriting(true);
    setError(null);
    setNotice(null);
    setPreview(null);
    try {
      const r = await apiPost<RewritePreview>(`/api/articles/${articleId}/rewrite`, {
        platform: 'wechat',
      });
      setPreview(r);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '改写失败');
    } finally {
      setRewriting(false);
    }
  };

  const savePreview = async () => {
    if (!preview || !preview.title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await apiPost(`/api/articles/${articleId}/variants`, {
        platform: 'wechat',
        title: preview.title,
        content: preview.content,
        summary: preview.summary,
      });
      setPreview(null);
      setNotice('已保存公众号改写版本。');
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (v: ArticleVariantRow, patch: { title: string; content: string; summary: string }) => {
    setError(null);
    try {
      await apiPatch(`/api/article-variants/${v.id}`, patch);
      setEditing(null);
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    }
  };

  const remove = async (v: ArticleVariantRow) => {
    if (!window.confirm(`删除「${v.title}」？`)) return;
    setError(null);
    try {
      await apiDelete(`/api/article-variants/${v.id}`);
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '删除失败');
    }
  };

  const exportMd = (v: ArticleVariantRow) => {
    const a = document.createElement('a');
    a.href = `/api/article-variants/${v.id}/export?format=md`;
    a.download = `variant-${v.id}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>平台改写版本（{variants.length}）</CardTitle>
        <Button size="sm" onClick={rewrite} disabled={rewriting}>
          {rewriting ? '改写中…' : '改写为公众号'}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {notice && (
          <p className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">{notice}</p>
        )}

        {preview && (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">改写预览（可编辑后保存）</p>
            <div className="space-y-1.5">
              <Label htmlFor="rw-title">标题</Label>
              <Input
                id="rw-title"
                value={preview.title}
                onChange={(e) => setPreview({ ...preview, title: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rw-summary">摘要</Label>
              <Input
                id="rw-summary"
                value={preview.summary}
                onChange={(e) => setPreview({ ...preview, summary: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rw-content">正文</Label>
              <Textarea
                id="rw-content"
                value={preview.content}
                onChange={(e) => setPreview({ ...preview, content: e.target.value })}
                className="min-h-40"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPreview(null)}>
                取消
              </Button>
              <Button onClick={savePreview} disabled={saving || !preview.title.trim()}>
                {saving ? '保存中…' : '保存'}
              </Button>
            </div>
          </div>
        )}

        {variants.length === 0 ? (
          <p className="text-sm text-muted-foreground">暂无改写版本。点「改写为公众号」生成。</p>
        ) : (
          variants.map((v) => (
            <div key={v.id} className="flex items-center gap-3 rounded-md border p-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{v.title}</p>
                <p className="text-xs text-muted-foreground">
                  {v.platform} · {v.updated_at?.slice(0, 10)}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setEditing(v)}>
                编辑
              </Button>
              <Button variant="outline" size="sm" onClick={() => exportMd(v)}>
                导出
              </Button>
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove(v)}>
                删除
              </Button>
            </div>
          ))
        )}
      </CardContent>

      <Dialog open={editing !== null} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>编辑改写版本</DialogTitle>
            <DialogDescription>修改标题/摘要/正文后保存</DialogDescription>
          </DialogHeader>
          {editing && <VariantEditForm key={editing.id} variant={editing} onSave={saveEdit} />}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function VariantEditForm({
  variant,
  onSave,
}: {
  variant: ArticleVariantRow;
  onSave: (v: ArticleVariantRow, patch: { title: string; content: string; summary: string }) => void;
}) {
  const [title, setTitle] = useState(variant.title);
  const [summary, setSummary] = useState(variant.summary ?? '');
  const [content, setContent] = useState(variant.content ?? '');
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="ve-title">标题</Label>
        <Input id="ve-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ve-summary">摘要</Label>
        <Input id="ve-summary" value={summary} onChange={(e) => setSummary(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ve-content">正文</Label>
        <Textarea
          id="ve-content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="min-h-40"
        />
      </div>
      <div className="flex justify-end">
        <Button onClick={() => onSave(variant, { title, content, summary })} disabled={!title.trim()}>
          保存
        </Button>
      </div>
    </div>
  );
}
