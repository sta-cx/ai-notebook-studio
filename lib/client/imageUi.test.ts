import { describe, expect, it } from 'vitest';
import {
  articleGenerationImageParts,
  dailyReportImageSummary,
  readDailyReportImageStats,
  renderableImageUrl,
} from './imageUi';

describe('renderableImageUrl', () => {
  it('accepts remote raster URLs and generated raster data URLs', () => {
    expect(renderableImageUrl(' https://cdn.example.com/cover.png ')).toBe(
      'https://cdn.example.com/cover.png',
    );
    expect(renderableImageUrl('data:image/png;base64,aGVsbG8=')).toBe(
      'data:image/png;base64,aGVsbG8=',
    );
  });

  it.each([
    '封面建议：画一台机器人',
    'javascript:alert(1)',
    'data:text/html;base64,PGgxPkJvb208L2gxPg==',
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'https://user:secret@example.com/cover.png',
    'https://',
  ])('rejects a non-renderable or unsafe value: %s', (value) => {
    expect(renderableImageUrl(value)).toBeNull();
  });
});

describe('articleGenerationImageParts', () => {
  it('describes source images and a generated cover', () => {
    expect(
      articleGenerationImageParts({
        sourceInserted: 2,
        cover: { status: 'generated' },
      }),
    ).toEqual(['来源图 2 张', 'AI 封面已生成']);
  });

  it('keeps an intentionally disabled cover quiet', () => {
    expect(
      articleGenerationImageParts({
        sourceInserted: 0,
        cover: { status: 'skipped_disabled' },
      }),
    ).toEqual([]);
  });

  it('turns optional cover failures into retry guidance', () => {
    expect(
      articleGenerationImageParts({
        sourceInserted: 1,
        cover: { status: 'failed', message: 'gateway down' },
      }),
    ).toEqual(['来源图 1 张', 'AI 封面生成失败，可在草稿页重试']);
  });
});

describe('daily report image metadata', () => {
  it('validates and normalizes persisted image stats', () => {
    expect(
      readDailyReportImageStats({ sourceInserted: 2.8, coverStatus: 'generated' }),
    ).toEqual({ sourceInserted: 2, coverStatus: 'generated' });
    expect(readDailyReportImageStats({ sourceInserted: -3 })).toEqual({ sourceInserted: 0 });
  });

  it('rejects malformed metadata instead of exposing it to React output', () => {
    expect(readDailyReportImageStats(null)).toBeNull();
    expect(readDailyReportImageStats({ sourceInserted: {}, coverStatus: 'unknown' })).toBeNull();
  });

  it.each([
    [{ sourceInserted: 3, coverStatus: 'generated' as const }, '已加入 3 张来源图 · AI 封面已生成'],
    [
      { sourceInserted: 0, coverStatus: 'skipped_unconfigured' as const },
      '已加入 0 张来源图 · AI 封面未配置，已跳过',
    ],
    [
      { sourceInserted: 1, coverStatus: 'failed' as const },
      '已加入 1 张来源图 · AI 封面生成失败，可在草稿页重试',
    ],
  ])('formats completion summary', (stats, expected) => {
    expect(dailyReportImageSummary(stats)).toBe(expected);
  });
});
