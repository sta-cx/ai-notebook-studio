import { query } from './client';
import type { ColumnRow } from './types';

export interface ColumnInput {
  name: string;
  description?: string | null;
  audience?: string | null;
  article_length?: number | null;
  style_prompt?: string | null;
  prompt_template?: string | null;
}

export async function listColumns(): Promise<ColumnRow[]> {
  return query<ColumnRow>(`SELECT * FROM column_config ORDER BY id`);
}

export async function getColumn(id: number): Promise<ColumnRow | null> {
  const rows = await query<ColumnRow>(`SELECT * FROM column_config WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function createColumn(x: ColumnInput): Promise<ColumnRow> {
  const rows = await query<ColumnRow>(
    `INSERT INTO column_config (name, description, audience, article_length, style_prompt, prompt_template)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [
      x.name,
      x.description ?? null,
      x.audience ?? null,
      x.article_length ?? null,
      x.style_prompt ?? null,
      x.prompt_template ?? null,
    ],
  );
  return rows[0];
}

export async function updateColumn(
  id: number,
  patch: Partial<ColumnInput>,
): Promise<ColumnRow | null> {
  const set: string[] = [];
  const params: unknown[] = [];
  const add = (col: string, val: unknown) => {
    params.push(val);
    set.push(`${col} = $${params.length}`);
  };
  if (patch.name !== undefined) add('name', patch.name);
  if (patch.description !== undefined) add('description', patch.description);
  if (patch.audience !== undefined) add('audience', patch.audience);
  if (patch.article_length !== undefined) add('article_length', patch.article_length);
  if (patch.style_prompt !== undefined) add('style_prompt', patch.style_prompt);
  if (patch.prompt_template !== undefined) add('prompt_template', patch.prompt_template);
  if (!set.length) return getColumn(id);

  params.push(id);
  const rows = await query<ColumnRow>(
    `UPDATE column_config SET ${set.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params,
  );
  return rows[0] ?? null;
}

export async function deleteColumn(id: number): Promise<void> {
  await query(`DELETE FROM column_config WHERE id = $1`, [id]);
}
