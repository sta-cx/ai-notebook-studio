const DEFAULT_SCHEDULE = '0 8 * * *';

/** 选取 cron 计划：DB 优先 > env > 默认每日 08:00。校验交给调用方（node-cron validate）。 */
export function resolveSchedule(
  dbValue: string | undefined,
  envValue: string | undefined,
): string {
  if (dbValue && dbValue !== '') return dbValue;
  if (envValue && envValue !== '') return envValue;
  return DEFAULT_SCHEDULE;
}
