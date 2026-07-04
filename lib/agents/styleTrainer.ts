import type { ColumnRow } from '@/lib/db/types';
import { type AiProvider } from '@/lib/ai';
import { loadPrompt, fillTemplate } from '@/lib/prompts';
import { withRetry } from './retry';

export interface TrainStyleInput {
  samples: string[];
  column: Pick<ColumnRow, 'name' | 'audience'>;
}

export interface TrainedStyle {
  stylePrompt: string;
}

/** 把样本数组格式化为带编号与分隔的文本（假定输入已 trim 且非空）。 */
export function formatSamples(samples: string[]): string {
  return samples.map((s, i) => `【代表作 ${i + 1}】\n${s}`).join('\n\n---\n\n');
}

/**
 * 学习代表作风格，产出 style_prompt。
 * 过滤空白样本（过滤后为空则抛错）；组装 prompt → withRetry(AI, 2) → trim 返回。
 */
export async function trainStyle(
  input: TrainStyleInput,
  provider: AiProvider,
): Promise<TrainedStyle> {
  const samples = input.samples.map((s) => s.trim()).filter((s) => s !== '');
  if (!samples.length) {
    throw new Error('至少需要 1 篇非空代表作');
  }
  const prompt = fillTemplate(loadPrompt('style-trainer'), {
    samples: formatSamples(samples),
    column_name: input.column.name,
    audience: input.column.audience ?? '',
  });
  const raw = await withRetry(() => provider.generateText({ prompt }), 2);
  return { stylePrompt: raw.trim() };
}
