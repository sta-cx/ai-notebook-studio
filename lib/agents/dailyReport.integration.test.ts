import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DailyReportAgent } from './dailyReport';
import { getProvider } from '../ai';
import { getPool } from '../db/client';
import type { AiProvider } from '../ai/provider';

/**
 * 集成测试：DailyReportAgent 完整流程
 *
 * 测试范围：
 * - 多源采集（AIhot + RSS）
 * - 去重与过滤
 * - AI 生成文章
 * - 数据库落库
 *
 * 门控条件：需要 DATABASE_URL 和 ANTHROPIC_API_KEY
 */
const runIntegration = process.env.RUN_INTEGRATION_TESTS === '1';

describe.skipIf(!runIntegration || !process.env.DATABASE_URL || !process.env.ANTHROPIC_API_KEY)(
  'DailyReportAgent 集成测试',
  () => {
    let agent: DailyReportAgent;

    beforeAll(() => {
      const aiProvider = getProvider();
      agent = new DailyReportAgent(aiProvider);
    });

    afterAll(async () => {
      // 清理：删除测试生成的文章（可选）
      const pool = getPool();
      await pool.query(
        `DELETE FROM article WHERE title LIKE '%AI 快讯%' AND created_at > NOW() - INTERVAL '1 hour'`
      );
    });

    it(
      '完整流程：采集 → 生成 → 保存',
      async () => {
        // 使用昨日日期（避免未来日期）
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        const dateStr = yesterday.toISOString().split('T')[0];

        console.log(`\n[集成测试] 生成 ${dateStr} 的 AI 日报...`);

        // 执行完整流程
        const result = await agent.generate(dateStr);

        // 验证结果结构
        expect(result).toHaveProperty('title');
        expect(result).toHaveProperty('content');
        expect(result).toHaveProperty('metadata');

        // 验证标题
        expect(result.title).toContain('AI 快讯');
        expect(result.title).toContain(dateStr.slice(5).replace('-', '月') + '日');

        // 验证内容长度（至少 500 字）
        expect(result.content.length).toBeGreaterThan(500);

        // 验证元数据
        expect(result.metadata.newsCount).toBeGreaterThan(0);
        expect(result.metadata.sources).toContain('aihot');
        expect(result.metadata.sourceDate).toBe(dateStr);

        // 验证内容包含关键结构
        expect(result.content).toContain('##'); // 至少有二级标题
        expect(result.content).toMatch(/\d+\./); // 至少有一个编号列表

        console.log(`\n[集成测试] 生成成功！`);
        console.log(`  标题: ${result.title}`);
        console.log(`  新闻数: ${result.metadata.newsCount}`);
        console.log(`  内容长度: ${result.content.length} 字`);
        console.log(`  来源: ${result.metadata.sources.join(', ')}`);
      },
      90000 // 90 秒超时（AI 生成 + 网络请求）
    );

    it(
      '边界情况：未来日期应返回空结果',
      async () => {
        // 使用未来日期
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const dateStr = tomorrow.toISOString().split('T')[0];

        console.log(`\n[集成测试] 测试未来日期 ${dateStr}...`);

        const result = await agent.generate(dateStr);

        // 未来日期应该返回空结果或降级结果
        expect(result.metadata.newsCount).toBe(0);
        expect(result.content).toContain('暂无资讯');

        console.log(`\n[集成测试] 未来日期测试通过`);
      },
      60000
    );

    it(
      '健壮性：AI 不可用时应优雅降级',
      async () => {
        // 创建一个会失败的 AI Provider
        const failingProvider: AiProvider = {
          async generateText() {
            throw new Error('AI service unavailable');
          },
        };

        const failingAgent = new DailyReportAgent(failingProvider);

        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        const dateStr = yesterday.toISOString().split('T')[0];

        console.log(`\n[集成测试] 测试 AI 不可用降级...`);

        // 应该优雅降级，不抛异常
        const result = await failingAgent.generate(dateStr);

        // 验证降级结果结构完整性
        expect(result).toHaveProperty('title');
        expect(result).toHaveProperty('content');
        expect(result).toHaveProperty('metadata');
        expect(typeof result.title).toBe('string');
        expect(typeof result.content).toBe('string');
        expect(result.content.length).toBeGreaterThan(0);

        console.log(`\n[集成测试] 降级测试通过`);
      },
      60000
    );
  }
);

describe.skipIf(!runIntegration || !process.env.DATABASE_URL || !process.env.ANTHROPIC_API_KEY)(
  'DailyReportAgent V0.5 - Deep Research',
  () => {
    let agent: DailyReportAgent;

    beforeAll(() => {
      const aiProvider = getProvider();
      agent = new DailyReportAgent(aiProvider);
    });

    it(
      'Phase 2 深度调研生效',
      async () => {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        const dateStr = yesterday.toISOString().split('T')[0];

        const result = await agent.generate(dateStr);

        // 验证新闻数量合理（经过筛选）
        expect(result.metadata.newsCount).toBeGreaterThan(10);
        expect(result.metadata.newsCount).toBeLessThan(40);

        // 验证内容包含高质量新闻的特征（结构验证，而非脆弱的字符串包含）
        expect(result.content.length).toBeGreaterThan(5000);
        expect(result.content).toContain('##'); // 至少有二级标题
        expect(result.metadata.sources).toBeInstanceOf(Array);
        expect(result.metadata.sources.length).toBeGreaterThan(0);

        console.log(`\n[V0.5 深度调研] 测试通过`);
        console.log(`  新闻数: ${result.metadata.newsCount}`);
        console.log(`  内容长度: ${result.content.length} 字`);
      },
      90000 // 90 秒超时（因为包含真实爬取）
    );
  }
);
