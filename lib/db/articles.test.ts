import { describe, it, expect } from 'vitest';
import {
  insertArticle,
  listArticles,
  getArticle,
  updateArticle,
  updateArticleContentIfUnchanged,
  updateArticleCoverIfUnchanged,
  deleteArticle,
} from './articles';

const hasDb = process.env.RUN_INTEGRATION_TESTS === '1' && !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)('db/articles (integration)', () => {
  it('insert → list(各筛选维度) → get → update → delete', async () => {
    const uniq = 'arttest-' + Date.now();
    const a1 = await insertArticle({
      column_id: 1,
      title: `标题A ${uniq}`,
      content: `正文含关键词 ${uniq} alpha`,
      tags: [uniq, 'shared'],
      type: '日报',
      status: 'draft',
    });
    const a2 = await insertArticle({
      column_id: 2,
      title: '标题B 其他',
      content: '另一篇 beta',
      tags: ['shared'],
      type: '深度',
      status: 'published',
    });
    try {
      expect(a1.version).toMatch(/^\d+$/);

      // q 全文：仅 a1 含 uniq
      const byQ = await listArticles({ q: uniq, pageSize: 10 });
      expect(byQ.total).toBe(1);
      expect(byQ.items[0].id).toBe(a1.id);

      // tag = uniq 仅 a1；columnId 进一步限定
      expect((await listArticles({ tag: uniq })).total).toBe(1);
      expect((await listArticles({ tag: uniq, columnId: 1 })).items.map((x) => x.id)).toEqual([
        a1.id,
      ]);
      expect((await listArticles({ tag: uniq, columnId: 2 })).total).toBe(0);

      // tag = shared 命中两篇
      const shared = await listArticles({ tag: 'shared', pageSize: 100 });
      const ids = shared.items.map((x) => x.id);
      expect(ids).toContain(a1.id);
      expect(ids).toContain(a2.id);

      // status 筛选
      const pub = await listArticles({ tag: 'shared', status: 'published', pageSize: 100 });
      expect(pub.items.map((x) => x.id)).toContain(a2.id);
      expect(pub.items.map((x) => x.id)).not.toContain(a1.id);

      // get
      expect((await getArticle(a1.id))?.title).toBe(`标题A ${uniq}`);

      // update：状态 + 收藏 + tags 替换 + updated_at 自动刷新
      const upd = await updateArticle(a1.id, {
        status: 'published',
        is_favorite: true,
        tags: ['x'],
      });
      expect(upd?.status).toBe('published');
      expect(upd?.is_favorite).toBe(true);
      expect(upd?.tags).toEqual(['x']);
      expect(upd?.version).toMatch(/^\d+$/);
      expect(upd?.version).not.toBe(a1.version);

      // xmin 行版本：旧 token 不能覆盖，新 token 写回后必须继续轮换。
      expect(
        await updateArticleCoverIfUnchanged(
          a1.id,
          a1.version!,
          'data:image/png;base64,c3RhbGU=',
        ),
      ).toBeNull();

      const contentUpdated = await updateArticleContentIfUnchanged(a1.id, upd!.version!, {
        title: `标题A 修复 ${uniq}`,
        content: `修复后的正文 ${uniq}`,
      });
      expect(contentUpdated?.title).toBe(`标题A 修复 ${uniq}`);
      expect(contentUpdated?.version).toMatch(/^\d+$/);
      expect(contentUpdated?.version).not.toBe(upd?.version);

      expect(
        await updateArticleCoverIfUnchanged(
          a1.id,
          upd!.version!,
          'data:image/png;base64,c3RhbGU=',
        ),
      ).toBeNull();

      const coverUpdated = await updateArticleCoverIfUnchanged(
        a1.id,
        contentUpdated!.version!,
        'data:image/png;base64,Y292ZXI=',
      );
      expect(coverUpdated?.cover_suggestion).toBe('data:image/png;base64,Y292ZXI=');
      expect(coverUpdated?.version).toMatch(/^\d+$/);
      expect(coverUpdated?.version).not.toBe(contentUpdated?.version);

      // isFavorite 筛选（用替换后的 tag 'x' 隔离）
      const favs = await listArticles({ tag: 'x', isFavorite: true });
      expect(favs.items.map((x) => x.id)).toContain(a1.id);
    } finally {
      await deleteArticle(a1.id);
      await deleteArticle(a2.id);
      // 删除后不可再查到
      expect(await getArticle(a1.id)).toBeNull();
    }
  });
});
