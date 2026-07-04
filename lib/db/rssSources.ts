import { query } from './client';
import type { RssSourceRow } from './types';

export async function listRssSources(onlyEnabled = false): Promise<RssSourceRow[]> {
  return query<RssSourceRow>(
    `SELECT * FROM rss_source ${onlyEnabled ? 'WHERE enabled = true' : ''} ORDER BY id`,
  );
}

export async function createRssSource(x: {
  name: string;
  url: string;
  enabled?: boolean;
}): Promise<RssSourceRow> {
  const rows = await query<RssSourceRow>(
    `INSERT INTO rss_source (name, url, enabled) VALUES ($1, $2, $3) RETURNING *`,
    [x.name, x.url, x.enabled ?? true],
  );
  return rows[0];
}

export async function updateRssSource(
  id: number,
  patch: { name?: string; url?: string; enabled?: boolean },
): Promise<RssSourceRow | null> {
  const set: string[] = [];
  const params: unknown[] = [];
  if (patch.name !== undefined) {
    params.push(patch.name);
    set.push(`name = $${params.length}`);
  }
  if (patch.url !== undefined) {
    params.push(patch.url);
    set.push(`url = $${params.length}`);
  }
  if (patch.enabled !== undefined) {
    params.push(patch.enabled);
    set.push(`enabled = $${params.length}`);
  }
  if (!set.length) {
    const rows = await query<RssSourceRow>(`SELECT * FROM rss_source WHERE id = $1`, [id]);
    return rows[0] ?? null;
  }
  params.push(id);
  const rows = await query<RssSourceRow>(
    `UPDATE rss_source SET ${set.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params,
  );
  return rows[0] ?? null;
}

export async function deleteRssSource(id: number): Promise<void> {
  await query(`DELETE FROM rss_source WHERE id = $1`, [id]);
}
