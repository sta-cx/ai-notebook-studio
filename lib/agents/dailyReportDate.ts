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

  const date = new Date(`${dateStr}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === dateStr;
}

export function getDailyReportDateRange(dateStr: string): { start: string; end: string } {
  const startDate = new Date(`${dateStr}T00:00:00+08:00`);
  const endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);
  return {
    start: startDate.toISOString(),
    end: endDate.toISOString(),
  };
}
