export function getYesterdayInChina(): string {
  const now = new Date();
  const chinaTime = new Date(now.getTime() + now.getTimezoneOffset() * 60000 + 8 * 3600000);
  chinaTime.setDate(chinaTime.getDate() - 1);

  const year = chinaTime.getFullYear();
  const month = String(chinaTime.getMonth() + 1).padStart(2, '0');
  const day = String(chinaTime.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function resolveDailyReportDate(date: string | null | undefined): string {
  return date || getYesterdayInChina();
}

export function isValidDailyReportDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;

  const date = new Date(dateStr);
  return date instanceof Date && !Number.isNaN(date.getTime());
}
