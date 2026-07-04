'use client';

import { useState } from 'react';
import type { ColumnRow } from '@/lib/db/types';
import { apiPost, apiPatch, ApiClientError } from '@/lib/client/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

const MAX_CHARS = 8000;

export interface StyleTrainerDialogProps {
  column: ColumnRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}

export function StyleTrainerDialog({ column, open, onOpenChange, onSaved }: StyleTrainerDialogProps) {
  const [samples, setSamples] = useState<string[]>(['']);
  const [training, setTraining] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setSample = (i: number, v: string) => setSamples((p) => p.map((s, idx) => (idx === i ? v : s)));
  const addSample = () => setSamples((p) => [...p, '']);
  const removeSample = (i: number) => setSamples((p) => p.filter((_, idx) => idx !== i));

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    setError(null);
    const read = await Promise.all(
      Array.from(files).map(async (f) => {
        if (!/\.(md|txt)$/i.test(f.name)) {
          setError(`仅支持 .md/.txt，已忽略：${f.name}`);
          return null;
        }
        const text = await f.text();
        if (text.length > MAX_CHARS) {
          setError(`「${f.name}」超过 ${MAX_CHARS} 字符，已忽略`);
          return null;
        }
        return text;
      }),
    );
    const valid = read.filter((t): t is string => t !== null && t.trim() !== '');
    if (valid.length) setSamples((p) => [...p, ...valid]);
  };

  const train = async () => {
    const valid = samples.map((s) => s.trim()).filter((s) => s !== '');
    if (!valid.length) {
      setError('至少粘贴或上传 1 篇代表作');
      return;
    }
    setTraining(true);
    setError(null);
    setPreview(null);
    try {
      const r = await apiPost<{ stylePrompt: string }>(`/api/columns/${column.id}/train-style`, {
        samples: valid,
      });
      setPreview(r.stylePrompt);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '训练失败');
    } finally {
      setTraining(false);
    }
  };

  const save = async () => {
    if (!preview || !preview.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await apiPatch(`/api/columns/${column.id}`, { style_prompt: preview.trim() });
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const close = (o: boolean) => {
    if (!o) {
      setSamples(['']);
      setPreview(null);
      setError(null);
    }
    onOpenChange(o);
  };

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>训练风格 · {column.name}</DialogTitle>
          <DialogDescription>
            粘贴或上传该栏目的代表作，AI 总结成风格要求；预览可编辑，确认后保存到栏目。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {error && <p className="text-sm text-destructive">{error}</p>}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>代表作（{samples.filter((s) => s.trim() !== '').length} 篇有效）</Label>
              <Button variant="outline" size="sm" onClick={addSample}>
                + 加一篇
              </Button>
            </div>
            {samples.map((s, i) => (
              <div key={i} className="flex gap-2">
                <Textarea
                  value={s}
                  onChange={(e) => setSample(i, e.target.value)}
                  placeholder={`代表作 ${i + 1} 正文…`}
                  className="min-h-20"
                />
                {samples.length > 1 && (
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => removeSample(i)}>
                    删
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="st-file">从文件添加（.md/.txt，可多选）</Label>
            <Input id="st-file" type="file" multiple accept=".md,.txt" onChange={async (e) => { await onFiles(e.target.files); e.target.value = ''; }} />
          </div>

          <div className="flex items-center gap-2">
            <Button onClick={train} disabled={training}>
              {training ? '训练中…' : '训练'}
            </Button>
          </div>

          {preview !== null && (
            <div className="space-y-1.5">
              <Label htmlFor="st-preview">风格要求（可编辑后保存）</Label>
              <Textarea id="st-preview" value={preview} onChange={(e) => setPreview(e.target.value)} className="min-h-32" />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPreview(null)}>
                  重新训练
                </Button>
                <Button onClick={save} disabled={saving || !preview.trim()}>
                  {saving ? '保存中…' : '保存到栏目'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
