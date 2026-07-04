'use client';

import { useState, type FormEvent } from 'react';
import type { ArticleRow } from '@/lib/db/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiPost, ApiClientError } from '@/lib/client/api';

type ArticleStatus = 'draft' | 'published' | 'archived';

export interface ArticlePatchValues {
  title: string;
  content: string | null;
  tags: string[];
  status: ArticleStatus;
  is_favorite: boolean;
}

export interface ArticleEditorProps {
  article: ArticleRow;
  saving?: boolean;
  onSave: (patch: ArticlePatchValues) => void;
  onExport: () => void;
}

const STATUS_OPTIONS: { value: ArticleStatus; label: string }[] = [
  { value: 'draft', label: '草稿' },
  { value: 'published', label: '已发布' },
  { value: 'archived', label: '已归档' },
];

const parseTags = (s: string): string[] =>
  s
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

export function ArticleEditor({ article, saving, onSave, onExport }: ArticleEditorProps) {
  const [title, setTitle] = useState(article.title);
  const [content, setContent] = useState(article.content ?? '');
  const [tagsText, setTagsText] = useState((article.tags ?? []).join(', '));
  const [status, setStatus] = useState<ArticleStatus>(article.status);
  const [isFavorite, setIsFavorite] = useState(article.is_favorite);
  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<string | null>(null);

  const dirty =
    title !== article.title ||
    content !== (article.content ?? '') ||
    tagsText !== (article.tags ?? []).join(', ') ||
    status !== article.status ||
    isFavorite !== article.is_favorite;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      title: title.trim() || article.title,
      content: content || null,
      tags: parseTags(tagsText),
      status,
      is_favorite: isFavorite,
    });
  };

  const handlePublishToWechat = async () => {
    if (dirty) {
      setPublishResult('⚠ 请先保存文章再发布');
      return;
    }

    setPublishing(true);
    setPublishResult('发布中…');
    try {
      const result = await apiPost<{
        mediaId: string;
        imageStats: { replaced: number; failed: number };
      }>('/api/publish/wechat', { articleId: article.id });

      setPublishResult(
        `✓ 已推送到草稿箱！(图片 ${result.imageStats.replaced} 成功 ${result.imageStats.failed} 失败)`
      );
      setTimeout(() => {
        window.open('https://mp.weixin.qq.com', '_blank');
      }, 1000);
    } catch (e) {
      setPublishResult(`✗ ${e instanceof ApiClientError ? e.message : '发布失败'}`);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={isFavorite ? 'default' : 'outline'}
          size="sm"
          onClick={() => setIsFavorite((v) => !v)}
        >
          {isFavorite ? '★ 已收藏' : '☆ 收藏'}
        </Button>
        <Select value={status} onValueChange={(v) => setStatus((v as ArticleStatus | null) ?? 'draft')}>
          <SelectTrigger className="w-28" size="sm">
            <SelectValue>
              {STATUS_OPTIONS.find((s) => s.value === status)?.label ?? '草稿'}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" onClick={onExport}>
          导出 Markdown
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handlePublishToWechat}
          disabled={publishing || dirty}
          className="gap-1"
        >
          {publishing ? '发布中…' : '📤 发布到公众号'}
        </Button>
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="text-xs text-amber-600">● 未保存</span>}
          {publishResult && (
            <span className="text-xs text-muted-foreground">{publishResult}</span>
          )}
          <Button type="submit" disabled={saving || !dirty}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="e-title">标题</Label>
        <Input id="e-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="e-tags">标签（逗号分隔）</Label>
        <Input
          id="e-tags"
          value={tagsText}
          onChange={(e) => setTagsText(e.target.value)}
          placeholder="如 AI, 日报"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="e-content">正文（Markdown）</Label>
        <Textarea
          id="e-content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="h-[60vh] font-mono text-sm resize-none"
        />
      </div>
    </form>
  );
}
