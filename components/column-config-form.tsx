'use client';

import { useState, type FormEvent } from 'react';
import type { ColumnRow } from '@/lib/db/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

export interface ColumnFormValues {
  name: string;
  description: string | null;
  audience: string | null;
  article_length: number | null;
  style_prompt: string | null;
  prompt_template: string | null;
}

export interface ColumnConfigFormProps {
  /** 传入则为编辑模式，预填字段；不传为新建。 */
  column?: ColumnRow;
  submitting?: boolean;
  onSubmit: (values: ColumnFormValues) => void;
  onCancel?: () => void;
}

export function ColumnConfigForm({ column, submitting, onSubmit, onCancel }: ColumnConfigFormProps) {
  const [name, setName] = useState(column?.name ?? '');
  const [description, setDescription] = useState(column?.description ?? '');
  const [audience, setAudience] = useState(column?.audience ?? '');
  const [articleLength, setArticleLength] = useState(
    column?.article_length != null ? String(column.article_length) : '',
  );
  const [stylePrompt, setStylePrompt] = useState(column?.style_prompt ?? '');
  const [promptTemplate, setPromptTemplate] = useState(column?.prompt_template ?? '');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSubmit({
      name: name.trim(),
      description: description.trim() || null,
      audience: audience.trim() || null,
      article_length: articleLength.trim() ? Number(articleLength) : null,
      style_prompt: stylePrompt.trim() || null,
      prompt_template: promptTemplate.trim() || null,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="c-name">栏目名称 *</Label>
        <Input
          id="c-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="如 AI日报"
          required
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="c-audience">目标读者</Label>
          <Input
            id="c-audience"
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            placeholder="如 AI 从业者"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c-length">目标字数</Label>
          <Input
            id="c-length"
            value={articleLength}
            onChange={(e) => setArticleLength(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="如 800"
            inputMode="numeric"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="c-desc">描述</Label>
        <Textarea
          id="c-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="栏目定位与内容方向"
          className="min-h-14 max-h-24 resize-none"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="c-style">风格 Prompt（注入 {`{{style_prompt}}`}）</Label>
        <Textarea
          id="c-style"
          value={stylePrompt}
          onChange={(e) => setStylePrompt(e.target.value)}
          placeholder="语气、结构、用词等风格要求"
          className="h-48 resize-none"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="c-tpl">生成模板 prompt_template（可选）</Label>
        <Textarea
          id="c-tpl"
          value={promptTemplate}
          onChange={(e) => setPromptTemplate(e.target.value)}
          placeholder="留空则按文章类型用默认模板"
          className="h-32 resize-none"
        />
      </div>

      <div className="flex justify-end gap-2 pt-1">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            取消
          </Button>
        )}
        <Button type="submit" disabled={submitting || !name.trim()}>
          {submitting ? '保存中…' : '保存'}
        </Button>
      </div>
    </form>
  );
}
