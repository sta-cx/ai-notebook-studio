import { readFileSync } from 'node:fs';
import path from 'node:path';

/** 读取 prompts/<name>.md 模板原文。 */
export function loadPrompt(name: string): string {
  return readFileSync(path.join(process.cwd(), 'prompts', `${name}.md`), 'utf8');
}

/** 用 vars 替换模板中的 {{key}}；缺失的 key 替换为空串，非 {{}} 文本不动。 */
export function fillTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in vars ? String(vars[k]) : ''));
}
