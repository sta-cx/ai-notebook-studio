import type { NextRequest } from 'next/server';
import { fail, handleRoute, ok } from '@/lib/api/respond';
import { isValidDailyReportDate, resolveDailyReportDate } from '@/lib/agents/dailyReportDate';
import { getLatestDailyReportRun } from '@/lib/db/dailyReportRuns';

export async function GET(req: NextRequest): Promise<Response> {
  return handleRoute(async () => {
    const targetDate = resolveDailyReportDate(req.nextUrl.searchParams.get('date'));

    if (!isValidDailyReportDate(targetDate)) {
      return fail(
        'VALIDATION_ERROR',
        `Invalid date format: ${targetDate}. Expected YYYY-MM-DD.`,
        400,
      );
    }

    const run = await getLatestDailyReportRun(targetDate);
    return ok({
      targetDate,
      run,
    });
  });
}
