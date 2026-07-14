'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ImageIcon, LoaderCircle, Settings2, WandSparkles } from 'lucide-react';
import type { ArticleRow } from '@/lib/db/types';
import { apiGet, apiPost, ApiClientError } from '@/lib/client/api';
import { renderableImageUrl } from '@/lib/client/imageUi';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface SettingsImageView {
  image: { configured: boolean };
}

interface GenerateCoverResponse {
  article: ArticleRow;
  image: { kind: 'cover'; status: 'generated' };
}

export interface ArticleImagePanelProps {
  article: ArticleRow;
  dirty?: boolean;
  disabled?: boolean;
  onGenerated: (article: ArticleRow) => void;
  onBusyChange?: (busy: boolean) => void;
}

export function ArticleImagePanel({
  article,
  dirty = false,
  disabled = false,
  onGenerated,
  onBusyChange,
}: ArticleImagePanelProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const coverUrl = renderableImageUrl(article.cover_suggestion);

  useEffect(() => {
    let cancelled = false;
    apiGet<SettingsImageView>('/api/settings')
      .then((view) => {
        if (!cancelled) setConfigured(view.image.configured);
      })
      .catch(() => {
        if (!cancelled) setConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const generate = async () => {
    if (generating || dirty || disabled || configured !== true) return;
    if (!article.version) {
      setError('文章版本信息缺失，请刷新页面后重试');
      return;
    }
    setGenerating(true);
    onBusyChange?.(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiPost<GenerateCoverResponse>(
        `/api/articles/${article.id}/images/cover`,
        { expectedVersion: article.version },
      );
      onGenerated(result.article);
      setNotice('AI 封面已生成并保存');
    } catch (value) {
      setError(value instanceof ApiClientError ? value.message : '封面生成失败');
    } finally {
      setGenerating(false);
      onBusyChange?.(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="inline-flex items-center gap-2">
            <ImageIcon className="h-4 w-4" />
            文章配图
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            来源图片会加入正文；AI 生图用于文章封面。
          </p>
        </div>
        {configured === false ? (
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href="/settings#img-key" />}
          >
            <Settings2 />
            配置生图模型
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={generate}
            disabled={configured !== true || generating || dirty || disabled || !article.version}
          >
            {generating ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}
            {generating ? '生成中…' : coverUrl ? '重新生成封面' : '生成 AI 封面'}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        {coverUrl && coverUrl !== failedCoverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverUrl}
            alt={`${article.title}封面`}
            className="max-h-80 w-full rounded-lg border bg-muted object-contain"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailedCoverUrl(coverUrl)}
          />
        ) : (
          <div className="flex min-h-28 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
            {coverUrl ? '封面暂时无法加载，可重新生成' : '暂无可预览封面'}
          </div>
        )}
        {dirty ? <p className="text-xs text-amber-600">请先保存文章，再生成封面。</p> : null}
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {notice ? <p className="text-sm text-muted-foreground" role="status">{notice}</p> : null}
      </CardContent>
    </Card>
  );
}
