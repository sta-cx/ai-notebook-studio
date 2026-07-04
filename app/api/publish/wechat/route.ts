/**
 * POST /api/publish/wechat
 *
 * 将文章发布到微信公众号草稿箱
 *
 * Body:
 * {
 *   articleId: number;
 *   coverImageUrl?: string;  // 可选，未提供则尝试从 article.cover_suggestion 提取
 * }
 *
 * Response:
 * {
 *   data: {
 *     mediaId: string;
 *     imageStats: { replaced: number; failed: number; }
 *   } | null;
 *   error?: string;
 * }
 */

import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/respond';
import { getArticle, updateArticle } from '@/lib/db/articles';
import { createWechatPublisher } from '@/lib/publish/wechat';
import { markdownToWechatHtml, checkFormatterAvailable } from '@/lib/publish/format';
import { generateCoverDataUrl, buildDailyCoverPrompt, extractH3Titles } from '@/lib/publish/cover';
import { checkDailyReport } from '@/lib/publish/checklist';
import { query } from '@/lib/db/client';

/** 发布失败记录（历史写入失败不掩盖原错误）。 */
async function recordFailure(articleId: number, errorMessage: string): Promise<void> {
  await query(
    `INSERT INTO publish_history (article_id, platform, status, error_message)
     VALUES ($1, 'wechat', 'failed', $2)`,
    [articleId, errorMessage],
  ).catch(() => {});
}

export async function POST(req: NextRequest) {
  let articleId: number | undefined;
  try {
    const body = await req.json();
    articleId = body.articleId;
    const coverImageUrl: string | undefined = body.coverImageUrl;

    if (typeof articleId !== 'number') {
      return fail('VALIDATION_ERROR', 'articleId 必须为数字', 400);
    }

    // 1. 读取文章
    const article = await getArticle(articleId);
    if (!article) {
      return fail('NOT_FOUND', '文章不存在', 404);
    }

    // 2. 检查必填字段
    if (!article.title || !article.content) {
      return fail('VALIDATION_ERROR', '文章标题或内容为空，无法发布', 400);
    }

    // 2.5 发布前自检（日报规范：拦住板块缺失/标题错误/缺 intro-end 等塌方）
    const check = checkDailyReport(article.content);
    if (!check.passed) {
      return fail(
        'VALIDATION_ERROR',
        `发布前自检未通过：\n- ${check.hardFailures.join('\n- ')}`,
        400,
      );
    }

    // 3. 创建发布器（先校验微信配置，避免未配置时仍触发封面生成成本）
    const publisher = await createWechatPublisher();

    // 4. 提取或生成封面图
    let finalCoverUrl: string | null | undefined = coverImageUrl || article.cover_suggestion;
    if (!finalCoverUrl) {
      // 尝试从内容中提取第一张图片
      const imgMatch = article.content.match(/<img[^>]+src="([^"]+)"/);
      finalCoverUrl = imgMatch?.[1];
    }
    if (!finalCoverUrl) {
      // 自动生成封面（gpt-image-2，high quality 16:9，约 40-170s）
      const keywords = extractH3Titles(article.content).slice(0, 3);
      finalCoverUrl = await generateCoverDataUrl(buildDailyCoverPrompt(article.title, keywords));
    }

    // 5. Markdown → 微信公众号 HTML（warm-card 排版）
    //    WechatPublisher.publish 需要 HTML 富文本；纯 Markdown 直接发布会显示源码。
    //    content 已含 HTML 标签（如二次发布）则跳过转换。
    let html = article.content;
    if (!/<[a-z][^>]*>/i.test(article.content)) {
      // 排版器预检：脚本缺失/python3 不可用时给可操作错误，而非 spawn 原始报错
      const fmt = await checkFormatterAvailable();
      if (!fmt.ok) {
        await recordFailure(articleId, fmt.reason ?? '排版脚本不可用');
        return fail('VALIDATION_ERROR', `发布中止：${fmt.reason}`, 400);
      }
      html = await markdownToWechatHtml(article.content);
    }

    // 6. 发布到草稿箱
    const result = await publisher.publish({
      title: article.title,
      content: html,
      coverImageUrl: finalCoverUrl,
      sourceUrl: '' // 可选：原文链接
    });

    if (!result.success) {
      await recordFailure(articleId, result.error ?? '发布失败');
      return fail('INTERNAL_ERROR', result.error ?? '发布失败', 500);
    }

    // 6. 更新文章状态
    await updateArticle(articleId, {
      status: 'published',
      publish_status: 'draft',
      wechat_media_id: result.mediaId ?? null,
      wechat_draft_url: 'https://mp.weixin.qq.com',
      published_at: new Date().toISOString(),
    });

    // 7. 记录成功历史
    await query(
      `INSERT INTO publish_history (article_id, platform, status, media_id)
       VALUES ($1, 'wechat', 'success', $2)`,
      [articleId, result.mediaId]
    );

    return ok({
      mediaId: result.mediaId!,
      imageStats: result.imageStats!
    });

  } catch (err) {
    console.error('发布到微信失败:', err);
    const msg = err instanceof Error ? err.message : '发布失败';
    if (typeof articleId === 'number') {
      await recordFailure(articleId, msg);
    }
    return fail('INTERNAL_ERROR', msg, 500);
  }
}
