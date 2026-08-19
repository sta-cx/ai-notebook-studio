'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type { ArticleRow } from '@/lib/db/types';
import { apiGet, apiPatch, ApiClientError } from '@/lib/client/api';
import {
  ArticleEditor,
  type ArticleEditorFocusRequest,
  type ArticlePatchValues,
} from '@/components/article-editor';
import { WechatPublishControl } from '@/components/wechat-publish-control';
import { VariantPanel } from '@/components/variant-panel';
import { Button } from '@/components/ui/button';
import { ArticleImagePanel } from '@/components/article-image-panel';
import { ArticleQualityPanel } from '@/components/article-quality-panel';

export default function ArticleDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const [article, setArticle] = useState<ArticleRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [qualityBusy, setQualityBusy] = useState(false);
  const [qualityRefreshKey, setQualityRefreshKey] = useState(0);
  const [editorFocusRequest, setEditorFocusRequest] = useState<ArticleEditorFocusRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async ({ showLoading = true }: { showLoading?: boolean } = {}) => {
    if (!id) return;
    if (showLoading) setLoading(true);
    setError(null);
    try {
      setArticle(await apiGet<ArticleRow>(`/api/articles/${id}`));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
      setArticle(null);
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const onSave = async (patch: ArticlePatchValues) => {
    if (!id) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiPatch<ArticleRow>(`/api/articles/${id}`, patch);
      setArticle(updated);
      setEditorDirty(false);
      setNotice('已保存');
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const onExport = () => {
    if (!id) return;
    const a = document.createElement('a');
    a.href = `/api/articles/${id}/export?format=md`;
    a.download = `article-${id}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => router.push('/articles')}>
          ← 内容库
        </Button>
        {notice && <span className="text-sm text-muted-foreground">{notice}</span>}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading ? (
        <p className="text-sm text-muted-foreground">加载中…</p>
      ) : article ? (
        <div className="space-y-4">
          <ArticleEditor
            key={`${article.id}:${article.updated_at}`}
            article={article}
            saving={saving}
            onSave={onSave}
            onExport={onExport}
            onDirtyChange={setEditorDirty}
            disabled={publishBusy || imageBusy || qualityBusy}
            focusRequest={editorFocusRequest}
          />
          <ArticleImagePanel
            article={article}
            dirty={editorDirty}
            disabled={publishBusy || qualityBusy}
            onBusyChange={setImageBusy}
            onGenerated={(updated) => {
              setArticle(updated);
              setEditorDirty(false);
            }}
          />
          <ArticleQualityPanel
            articleId={article.id}
            articleUpdatedAt={article.updated_at}
            articleVersion={article.version}
            dirty={editorDirty}
            disabled={publishBusy || imageBusy}
            onBusyChange={setQualityBusy}
            onReviewUpdated={() => setQualityRefreshKey((current) => current + 1)}
            onArticleUpdated={(updated) => {
              setArticle(updated);
              setEditorDirty(false);
              setQualityRefreshKey((current) => current + 1);
            }}
            onManualEdit={() => {
              setEditorFocusRequest((current) => ({
                id: (current?.id ?? 0) + 1,
                field: 'content',
              }));
            }}
          />
          <WechatPublishControl
            articleId={article.id}
            articleUpdatedAt={article.updated_at}
            articleVersion={article.version}
            preflightRefreshKey={qualityRefreshKey}
            dirty={editorDirty}
            disabled={imageBusy || qualityBusy}
            onPublished={() => load({ showLoading: false })}
            onArticleRepaired={(updated) => {
              setArticle(updated);
              setEditorDirty(false);
            }}
            onBusyChange={setPublishBusy}
            onEditArticle={(checkKey) => {
              setEditorFocusRequest((current) => ({
                id: (current?.id ?? 0) + 1,
                field:
                  checkKey === 'daily_report' || article.title.trim()
                    ? 'content'
                    : 'title',
              }));
            }}
            onReviewContent={() => {
              const panel = document.getElementById('article-quality-review');
              panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              panel?.focus({ preventScroll: true });
            }}
          />
          <VariantPanel articleId={article.id} />
        </div>
      ) : (
        !error && <p className="text-sm text-muted-foreground">文章不存在。</p>
      )}
    </div>
  );
}
