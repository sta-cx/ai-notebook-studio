import { describe, it, expect } from 'vitest';
import {
  listVariantsByArticle,
  insertVariant,
  getVariant,
  updateVariant,
  deleteVariant,
} from './articleVariants';
import { insertArticle, deleteArticle } from './articles';

const hasDb = process.env.RUN_INTEGRATION_TESTS === '1' && !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)('db/articleVariants (integration)', () => {
  it('insert → list → get → update → delete works; cascade on source article delete', async () => {
    // 造一篇源文章
    const art = await insertArticle({ title: '源文-' + Date.now(), content: '原文正文' });
    try {
      const v = await insertVariant({
        article_id: art.id,
        platform: 'wechat',
        title: '公众号版',
        summary: '摘要',
        content: '# 公众号正文',
      });
      expect(v.platform).toBe('wechat');
      expect(v.title).toBe('公众号版');

      const list = await listVariantsByArticle(art.id);
      expect(list.find((x) => x.id === v.id)).toBeTruthy();

      const got = await getVariant(v.id);
      expect(got?.content).toBe('# 公众号正文');

      const upd = await updateVariant(v.id, { title: '公众号版2' });
      expect(upd?.title).toBe('公众号版2');

      await deleteVariant(v.id);
      expect(await getVariant(v.id)).toBeNull();
    } finally {
      await deleteArticle(art.id);
    }

    // 级联删：再造一对，删源文章 → variant 应消失
    const art2 = await insertArticle({ title: '源文2-' + Date.now(), content: 'c' });
    const v2 = await insertVariant({ article_id: art2.id, platform: 'wechat', title: 't', content: 'c' });
    expect(v2.id).toBeGreaterThan(0);
    await deleteArticle(art2.id);
    expect(await listVariantsByArticle(art2.id)).toEqual([]);
    expect(await getVariant(v2.id)).toBeNull();
  });
});
