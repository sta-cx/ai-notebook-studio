'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, PencilLine } from 'lucide-react';
import type { ArticleRow } from '@/lib/db/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownPreview } from '@/components/markdown-preview';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type ArticleStatus = 'draft' | 'published' | 'archived';
type ContentMode = 'preview' | 'edit';

export interface ArticlePatchValues {
  title: string;
  content: string | null;
  tags: string[];
  status: ArticleStatus;
  is_favorite: boolean;
}

export interface ArticleEditorFocusRequest {
  id: number;
  field: 'title' | 'content';
}

export interface ArticleEditorProps {
  article: ArticleRow;
  saving?: boolean;
  onSave: (patch: ArticlePatchValues) => void;
  onExport: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  disabled?: boolean;
  focusRequest?: ArticleEditorFocusRequest | null;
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

export function ArticleEditor({
  article,
  saving,
  onSave,
  onExport,
  onDirtyChange,
  disabled = false,
  focusRequest,
}: ArticleEditorProps) {
  const [title, setTitle] = useState(article.title);
  const [content, setContent] = useState(article.content ?? '');
  const [tagsText, setTagsText] = useState((article.tags ?? []).join(', '));
  const [status, setStatus] = useState<ArticleStatus>(article.status);
  const [isFavorite, setIsFavorite] = useState(article.is_favorite);
  const [contentMode, setContentMode] = useState<ContentMode>(() =>
    article.content?.trim() ? 'preview' : 'edit',
  );
  const [handledFocusRequestId, setHandledFocusRequestId] = useState<number | null>(null);
  // 记录副作用已「聚焦」过的请求 id，使 contentMode 切换不会重复抢焦/滚动。
  const focusedRequestIdRef = useRef<number | null>(null);

  if (focusRequest && focusRequest.id !== handledFocusRequestId) {
    setHandledFocusRequestId(focusRequest.id);
    if (focusRequest.field === 'content') setContentMode('edit');
  }

  const dirty =
    title !== article.title ||
    content !== (article.content ?? '') ||
    tagsText !== (article.tags ?? []).join(', ') ||
    status !== article.status ||
    isFavorite !== article.is_favorite;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!focusRequest) return;
    // 只处理尚未聚焦过的新请求；已处理过的请求在 contentMode 切换时不再重复触发。
    if (focusRequest.id === focusedRequestIdRef.current) return;
    // content 需等切到 edit 模式、#e-content 挂载后才能聚焦；此时先跳过，待 contentMode 变更后再跑。
    if (focusRequest.field === 'content' && contentMode !== 'edit') return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(
        focusRequest.field === 'title' ? 'e-title' : 'e-content',
      );
      if (!target) return;
      focusedRequestIdRef.current = focusRequest.id;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [contentMode, focusRequest]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    onSave({
      title: title.trim() || article.title,
      content: content || null,
      tags: parseTags(tagsText),
      status,
      is_favorite: isFavorite,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={isFavorite ? 'default' : 'outline'}
          size="sm"
          onClick={() => setIsFavorite((v) => !v)}
          disabled={disabled}
        >
          {isFavorite ? '★ 已收藏' : '☆ 收藏'}
        </Button>
        <Select value={status} onValueChange={(v) => setStatus((v as ArticleStatus | null) ?? 'draft')} disabled={disabled}>
          <SelectTrigger className="w-28" size="sm" disabled={disabled}>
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
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="text-xs text-amber-600">● 未保存</span>}
          <Button type="submit" disabled={saving || disabled || !dirty}>
            {saving ? '保存中…' : disabled ? '发布处理中' : '保存'}
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="e-title">标题</Label>
        <Input id="e-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={disabled} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="e-tags">标签（逗号分隔）</Label>
        <Input
          id="e-tags"
          value={tagsText}
          onChange={(e) => setTagsText(e.target.value)}
          placeholder="如 AI, 日报"
          disabled={disabled}
        />
      </div>

      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Label htmlFor={contentMode === 'edit' ? 'e-content' : undefined}>正文</Label>
          <div className="inline-flex w-fit rounded-lg border bg-background p-1">
            <Button
              type="button"
              variant={contentMode === 'preview' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={contentMode === 'preview'}
              onClick={() => setContentMode('preview')}
              disabled={disabled}
            >
              <Eye />
              预览
            </Button>
            <Button
              type="button"
              variant={contentMode === 'edit' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={contentMode === 'edit'}
              onClick={() => setContentMode('edit')}
              disabled={disabled}
            >
              <PencilLine />
              编辑
            </Button>
          </div>
        </div>
        {contentMode === 'preview' ? (
          <MarkdownPreview
            markdown={content}
            className="min-h-[60vh]"
            emptyLabel="暂无正文，切换到编辑开始写作。"
          />
        ) : (
          <Textarea
            id="e-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="h-[60vh] resize-none font-mono text-sm"
            disabled={disabled}
          />
        )}
      </div>
    </form>
  );
}
