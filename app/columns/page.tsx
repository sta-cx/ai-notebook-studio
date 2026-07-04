'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ColumnRow } from '@/lib/db/types';
import { apiGet, apiPost, apiPatch, apiDelete, ApiClientError } from '@/lib/client/api';
import { ColumnConfigForm, type ColumnFormValues } from '@/components/column-config-form';
import { StyleTrainerDialog } from '@/components/style-trainer-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

export default function ColumnsPage() {
  const [columns, setColumns] = useState<ColumnRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ColumnRow | null>(null);
  const [trainingCol, setTrainingCol] = useState<ColumnRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setColumns(await apiGet<ColumnRow[]>('/api/columns'));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
    } finally {
      setLoading(false);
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

  const save = async (values: ColumnFormValues) => {
    setSaving(true);
    setError(null);
    try {
      if (editing) await apiPatch(`/api/columns/${editing.id}`, values);
      else await apiPost('/api/columns', values);
      setEditing(null);
      setCreating(false);
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (col: ColumnRow) => {
    if (!window.confirm(`删除栏目「${col.name}」？此操作不可撤销。`)) return;
    setError(null);
    try {
      await apiDelete(`/api/columns/${col.id}`);
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '删除失败');
    }
  };

  const dialogOpen = creating || editing !== null;
  const onDialogChange = (open: boolean) => {
    if (!open) {
      setCreating(false);
      setEditing(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">栏目管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            配置风格、读者、字数与生成模板 · 共 {columns.length} 个
          </p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setCreating(true);
          }}
        >
          新建栏目
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {columns.length === 0 && !loading ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          还没有栏目。点「新建栏目」创建第一个。
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {columns.map((c) => (
            <Card key={c.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle>{c.name}</CardTitle>
                  {c.article_length != null && (
                    <Badge variant="outline" className="shrink-0">
                      {c.article_length} 字
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="min-h-24 space-y-1.5 text-sm text-muted-foreground">
                {c.audience && <p>读者：{c.audience}</p>}
                {c.description && <p className="line-clamp-2">{c.description}</p>}
                {c.style_prompt && <p className="line-clamp-2">风格：{c.style_prompt}</p>}
              </CardContent>
              <CardFooter className="gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCreating(false);
                    setEditing(c);
                  }}
                >
                  编辑
                </Button>
                <Button variant="outline" size="sm" onClick={() => setTrainingCol(c)}>
                  训练风格
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => remove(c)}
                >
                  删除
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={onDialogChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? '编辑栏目' : '新建栏目'}</DialogTitle>
            <DialogDescription>
              {editing ? `修改「${editing.name}」的配置` : '创建一个新的内容栏目'}
            </DialogDescription>
          </DialogHeader>
          {dialogOpen && (
            <ColumnConfigForm
              key={editing?.id ?? 'new'}
              column={editing ?? undefined}
              submitting={saving}
              onSubmit={save}
              onCancel={() => onDialogChange(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <StyleTrainerDialog
        column={trainingCol!}
        open={trainingCol !== null}
        onOpenChange={(o) => { if (!o) setTrainingCol(null); }}
        onSaved={load}
      />
    </div>
  );
}
