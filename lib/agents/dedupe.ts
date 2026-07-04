import type { NormalizedItem } from '@/lib/sources/types';

/** 计算去重键：有 url 用 origin+pathname（去 query、小写、去尾斜杠），否则用标题。 */
export function itemKey(item: NormalizedItem): string {
  if (item.url) {
    try {
      const u = new URL(item.url);
      return (u.origin + u.pathname).toLowerCase().replace(/\/$/, '');
    } catch {
      return item.url.toLowerCase();
    }
  }
  return 'title:' + item.title.trim().toLowerCase();
}

/** 去重：剔除批内重复 + 已存在（existingKeys）的条目。 */
export function dedupe(items: NormalizedItem[], existingKeys: Set<string>): NormalizedItem[] {
  const seen = new Set(existingKeys);
  const out: NormalizedItem[] = [];
  for (const it of items) {
    const k = itemKey(it);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}
