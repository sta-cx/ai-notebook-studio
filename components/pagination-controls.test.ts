import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  getPaginationItems,
  getPaginationRange,
  PaginationControls,
} from './pagination-controls';

describe('pagination helpers', () => {
  it('builds compact page items near the start, middle, and end', () => {
    expect(getPaginationItems(1, 17)).toEqual([1, 2, 3, 4, 5, 'ellipsis-end', 17]);
    expect(getPaginationItems(9, 17)).toEqual([
      1,
      'ellipsis-start',
      8,
      9,
      10,
      'ellipsis-end',
      17,
    ]);
    expect(getPaginationItems(17, 17)).toEqual([1, 'ellipsis-start', 13, 14, 15, 16, 17]);
  });

  it('clamps page ranges and handles an empty result', () => {
    expect(getPaginationRange(2, 24, 50)).toEqual({ start: 25, end: 48, totalPages: 3 });
    expect(getPaginationRange(99, 24, 50)).toEqual({ start: 49, end: 50, totalPages: 3 });
    expect(getPaginationRange(1, 24, 0)).toEqual({ start: 0, end: 0, totalPages: 1 });
  });
});

describe('PaginationControls', () => {
  it('renders range, direct page buttons, and navigation state', () => {
    const html = renderToStaticMarkup(
      createElement(PaginationControls, {
        page: 2,
        pageSize: 24,
        total: 50,
        ariaLabel: '热点分页',
        onPageChange: () => {},
      }),
    );

    expect(html).toContain('aria-label="热点分页"');
    expect(html).toContain('显示第 25–48 条，共 50 条');
    expect(html).toContain('aria-label="上一页"');
    expect(html).toContain('aria-label="下一页"');
    expect(html).toContain('aria-current="page"');
  });

  it('shows only the range summary when all results fit on one page', () => {
    const html = renderToStaticMarkup(
      createElement(PaginationControls, {
        page: 1,
        pageSize: 24,
        total: 8,
        onPageChange: () => {},
      }),
    );

    expect(html).toContain('显示第 1–8 条，共 8 条');
    expect(html).not.toContain('上一页');
    expect(html).not.toContain('下一页');
  });
});
