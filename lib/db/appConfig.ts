import { query } from './client';
import type { AppConfigRow } from './types';

/** 读取全部配置为 map（value 为 NULL 的项被忽略）。 */
export async function getAllConfig(): Promise<Record<string, string>> {
  const rows = await query<AppConfigRow>('SELECT key, value FROM app_config');
  const map: Record<string, string> = {};
  for (const r of rows) {
    if (r.value != null) map[r.key] = r.value;
  }
  return map;
}

/** 写入/覆盖单个配置（ON CONFLICT 更新 + 刷新 updated_at）。 */
export async function upsertConfig(key: string, value: string): Promise<void> {
  await query(
    `INSERT INTO app_config (key, value, updated_at)
     VALUES ($1, $2, CURRENT_TIMESTAMP)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [key, value],
  );
}

/** 批量写入（串行，本地小量配置无需事务/多 VALUES 复杂度）。空对象直接返回。 */
export async function upsertMany(entries: Record<string, string>): Promise<void> {
  for (const [k, v] of Object.entries(entries)) {
    await upsertConfig(k, v);
  }
}

/** 删除配置项，使配置解析重新回落到环境变量或内置默认值。 */
export async function deleteMany(keys: string[]): Promise<void> {
  for (const key of keys) {
    await query('DELETE FROM app_config WHERE key = $1', [key]);
  }
}
