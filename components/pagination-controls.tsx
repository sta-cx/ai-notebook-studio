'use client';

import { Button } from '@/components/ui/button';

export type PaginationItem = number | 'ellipsis-start' | 'ellipsis-end';

export interface PaginationControlsProps {
  page: number;
  pageSize: number;
  total: number;
  disabled?: boolean;
  ariaLabel?: string;
  onPageChange: (page: number) => void;
}

export function getPaginationItems(page: number, totalPages: number): PaginationItem[] {
  const lastPage = Math.max(1, Math.trunc(totalPages));
  const current = Math.min(Math.max(1, Math.trunc(page)), lastPage);
  if (lastPage <= 7) {
    return Array.from({ length: lastPage }, (_, index) => index + 1);
  }

  let start = Math.max(2, current - 1);
  let end = Math.min(lastPage - 1, current + 1);
  if (current <= 4) end = 5;
  if (current >= lastPage - 3) start = lastPage - 4;

  const items: PaginationItem[] = [1];
  if (start > 2) items.push('ellipsis-start');
  for (let value = start; value <= end; value += 1) items.push(value);
  if (end < lastPage - 1) items.push('ellipsis-end');
  items.push(lastPage);
  return items;
}

export function getPaginationRange(
  page: number,
  pageSize: number,
  total: number,
): { start: number; end: number; totalPages: number } {
  const safeTotal = Math.max(0, Math.trunc(total));
  const safePageSize = Math.max(1, Math.trunc(pageSize));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const current = Math.min(Math.max(1, Math.trunc(page)), totalPages);
  return {
    start: safeTotal === 0 ? 0 : (current - 1) * safePageSize + 1,
    end: Math.min(current * safePageSize, safeTotal),
    totalPages,
  };
}

export function PaginationControls({
  page,
  pageSize,
  total,
  disabled = false,
  ariaLabel = '分页',
  onPageChange,
}: PaginationControlsProps) {
  if (total <= 0) return null;
  const { start, end, totalPages } = getPaginationRange(page, pageSize, total);
  const current = Math.min(Math.max(1, Math.trunc(page)), totalPages);
  const items = getPaginationItems(current, totalPages);

  return (
    <nav
      aria-label={ariaLabel}
      className="flex flex-col gap-3 rounded-lg border px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm text-muted-foreground" aria-live="polite">
        显示第 {start}–{end} 条，共 {total} 条
      </p>
      {totalPages > 1 ? (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPageChange(current - 1)}
            disabled={disabled || current <= 1}
            aria-label="上一页"
          >
            上一页
          </Button>
          {items.map((item) =>
            typeof item === 'number' ? (
              <Button
                key={item}
                type="button"
                variant={item === current ? 'default' : 'outline'}
                size="icon-sm"
                onClick={() => onPageChange(item)}
                disabled={disabled || item === current}
                aria-label={`第 ${item} 页`}
                aria-current={item === current ? 'page' : undefined}
              >
                {item}
              </Button>
            ) : (
              <span
                key={item}
                className="inline-flex size-8 items-center justify-center text-muted-foreground"
                aria-hidden="true"
              >
                …
              </span>
            ),
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPageChange(current + 1)}
            disabled={disabled || current >= totalPages}
            aria-label="下一页"
          >
            下一页
          </Button>
        </div>
      ) : null}
    </nav>
  );
}
