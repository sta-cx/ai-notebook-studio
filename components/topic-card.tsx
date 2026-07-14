'use client';

import { useState } from 'react';
import type { TopicRow, ColumnRow } from '@/lib/db/types';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export const ARTICLE_TYPES = ['日报', '深度', '教程', '观点', '测评', '周报'] as const;
export type ArticleType = (typeof ARTICLE_TYPES)[number];

export interface TopicCardProps {
  topic: TopicRow;
  columns: ColumnRow[];
  /** 生成文章回调（异步）。reject 时对话框保持打开，由上层展示错误。未提供则按钮禁用。 */
  onGenerate?: (
    topicId: number,
    columnId: number,
    type: ArticleType,
    generateImage: boolean,
  ) => Promise<void>;
}

function scoreVariant(score: number): 'default' | 'secondary' | 'outline' {
  if (score >= 80) return 'default';
  if (score >= 60) return 'secondary';
  return 'outline';
}

export function TopicCard({ topic, columns, onGenerate }: TopicCardProps) {
  const [open, setOpen] = useState(false);
  const [columnId, setColumnId] = useState<string | null>(null);
  const [type, setType] = useState<ArticleType>('日报');
  const [generating, setGenerating] = useState(false);
  const [generateImage, setGenerateImage] = useState(true);
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);

  const colName = (id: number) => columns.find((c) => c.id === id)?.name ?? `#${id}`;
  const recommended = topic.recommended_columns ?? [];

  const confirm = async () => {
    if (!onGenerate || !columnId) return;
    setGenerating(true);
    try {
      await onGenerate(topic.id, Number(columnId), type, generateImage);
      setOpen(false); // 成功才关闭；失败保持打开，错误由上层展示
    } catch {
      /* 上层已处理错误提示 */
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Card className="flex flex-col">
      {topic.image_url && topic.image_url !== failedImageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={topic.image_url}
          alt={topic.title}
          className="aspect-video w-full object-cover"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedImageUrl(topic.image_url ?? null)}
        />
      ) : null}
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="line-clamp-2">{topic.title}</CardTitle>
          <Badge variant={scoreVariant(topic.score)} className="shrink-0">
            热度 {topic.score}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-2">
        {topic.summary && (
          <p className="line-clamp-3 text-sm text-muted-foreground">{topic.summary}</p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {topic.source && <Badge variant="outline">{topic.source}</Badge>}
          {recommended.map((r) => (
            <Badge key={r.columnId} variant="secondary">
              {colName(r.columnId)} · {r.score}
            </Badge>
          ))}
        </div>
      </CardContent>

      <CardFooter className="gap-2">
        {topic.url && (
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<a href={topic.url} target="_blank" rel="noreferrer" />}
          >
            原文
          </Button>
        )}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger render={<Button size="sm" variant="outline" className="ml-auto" />}>
            生成文章
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>生成文章</DialogTitle>
              <DialogDescription className="line-clamp-2">{topic.title}</DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>栏目</Label>
                <Select value={columnId} onValueChange={(v) => setColumnId(v as string | null)}>
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {columnId
                        ? columns.find((c) => String(c.id) === columnId)?.name ?? `栏目 #${columnId}`
                        : '选择栏目'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {columns.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>类型</Label>
                <Select value={type} onValueChange={(v) => setType(v as ArticleType)}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{type}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ARTICLE_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                <div>
                  <Label htmlFor={`generate-cover-${topic.id}`}>生成 AI 封面</Label>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    未配置生图模型时自动跳过，可在草稿页手动生成。
                  </p>
                </div>
                <Switch
                  id={`generate-cover-${topic.id}`}
                  checked={generateImage}
                  onCheckedChange={setGenerateImage}
                  disabled={generating}
                />
              </div>
            </div>

            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
              <Button onClick={confirm} disabled={!onGenerate || !columnId || generating}>
                {generating ? '生成中…' : '生成'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardFooter>
    </Card>
  );
}
