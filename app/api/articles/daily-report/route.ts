import { NextRequest, NextResponse } from 'next/server';
import { DailyReportAgent } from '@/lib/agents/dailyReport';
import { isValidDailyReportDate, resolveDailyReportDate } from '@/lib/agents/dailyReportDate';
import { getProvider, AiProviderError } from '@/lib/ai';
import { createDailyReport } from '@/lib/db/articles';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { date } = body as { date?: string };
    const targetDate = resolveDailyReportDate(date);

    // 校验日期格式
    if (!isValidDailyReportDate(targetDate)) {
      return NextResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: `Invalid date format: ${targetDate}. Expected YYYY-MM-DD.`,
          },
        },
        { status: 400 }
      );
    }

    // 生成日报
    const aiProvider = getProvider();
    const agent = new DailyReportAgent(aiProvider);
    const result = await agent.generate(targetDate);

    // 保存到数据库
    const articleId = await createDailyReport({
      title: result.title,
      content: result.content,
      metadata: result.metadata,
    });

    return NextResponse.json(
      {
        data: {
          articleId,
          title: result.title,
          content: result.content,
          metadata: result.metadata,
        },
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error('生成 AI 日报失败:', error);
    const message = error instanceof Error ? error.message : '生成失败';

    // AI Provider 错误映射
    if (error instanceof AiProviderError) {
      return NextResponse.json(
        {
          error: {
            code: 'AI_PROVIDER_ERROR',
            message: message || 'AI 服务调用失败',
          },
        },
        { status: 502 }
      );
    }

    return NextResponse.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message,
        },
      },
      { status: 500 }
    );
  }
}
